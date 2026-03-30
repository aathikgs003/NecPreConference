const { paymentModel } = require('../model/paymentModel');
const User = require('../model/User');
const Registration = require('../model/Registration');
const { sendFailedPaymentEmail } = require('../config/email');
const {
  createOrder: razorpayCreateOrder,
  fetchPaymentFromRazorpay,
  verifyPaymentSignature,
  verifyWebhookSignature,
} = require('../service/razorpayService');
const { invalidateDashboardSnapshotCache } = require('../service/adminDashboardService');
const { sendPaidRegistrationConfirmation } = require('../service/paidRegistrationConfirmationService');
const { runInBackground } = require('../service/backgroundTaskService');

const toCanonicalStatus = (status) => {
  const normalized = String(status || '').toLowerCase();
  if (normalized === 'captured' || normalized === 'paid') return 'Paid';
  if (normalized === 'failed') return 'Failed';
  if (normalized === 'refunded') return 'Refunded';
  return 'Pending';
};

const parseEvents = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed :[];
    } catch {
      return[];
    }
  }
  return[];
};

const normalizeEvents = (events) =>
  parseEvents(events)
    .map((ev) => (typeof ev === 'string' ? ev : (ev?.name || ev?.title || ev?.id || '')))
    .map((name) => String(name).trim())
    .filter(Boolean);

const toRupees = (value) => {
  const numericValue = Number(value || 0);
  return Number.isFinite(numericValue) ? numericValue / 100 : 0;
};

const getPaymentByOrderIdAsync = (razorpayOrderId) =>
  new Promise((resolve, reject) => {
    paymentModel.getPaymentByOrderId(razorpayOrderId, (err, payment) => {
      if (err) return reject(err);
      return resolve(payment || null);
    });
  });

const createPaymentAsync = (paymentData) =>
  new Promise((resolve, reject) => {
    paymentModel.createPayment(paymentData, (err, result) => {
      if (err) return reject(err);
      return resolve(result);
    });
  });

const updatePaymentStatusIfCurrentInAsync = (
  razorpayOrderId,
  nextStatus,
  currentStatuses,
  razorpayPaymentId,
  transactionId
) =>
  new Promise((resolve, reject) => {
    paymentModel.updatePaymentStatusIfCurrentIn(
      razorpayOrderId,
      nextStatus,
      currentStatuses,
      razorpayPaymentId,
      transactionId,
      (err, result) => {
        if (err) return reject(err);
        return resolve(result);
      }
    );
  });

const ensurePaymentRecord = async ({
  razorpayOrderId,
  razorpayPaymentId,
  userEmail,
  events,
  amount,
  currency,
  status,
  transactionId,
}) => {
  if (!razorpayOrderId) return null;

  const existingPayment = await getPaymentByOrderIdAsync(razorpayOrderId);
  if (existingPayment || !userEmail) return existingPayment;

  await createPaymentAsync({
    userId: userEmail,
    events,
    amount,
    currency,
    razorpayOrderId,
    razorpayPaymentId,
    status,
    transactionId,
  });

  return getPaymentByOrderIdAsync(razorpayOrderId);
};

const queuePaidRegistrationConfirmation = ({
  paymentRow,
  razorpayOrderId,
  razorpayPaymentId,
  upiId,
  paymentDate,
}) => {
  if (!paymentRow?.userId) return;

  const userEmail = paymentRow.userId;
  const registeredEvents = normalizeEvents(paymentRow.events);

  runInBackground('paid-registration-confirmation', async () => {
    const user = await User.findOne({ where: { email: userEmail } });
    const reg = await Registration.findOne({
      where: { contactEmail: userEmail },
      order: [['updatedAt', 'DESC']]
    });

    const effectiveEvents = registeredEvents.length
      ? registeredEvents
      : (Array.isArray(reg?.selectedEvents) ? reg.selectedEvents : []);

    const emailResult = await sendPaidRegistrationConfirmation({
      registration: reg,
      user,
      email: userEmail,
      userData: {
        name: user?.name || 'Participant',
        email: userEmail,
        participantId: user?.participantId || user?.id || '-',
        phone: user?.phone || '-',
        department: user?.department || '-',
        year: user?.year || '-',
        college: user?.college || '-',
        role: user?.role || 'Participant',
        events: effectiveEvents
      },
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      transactionId: razorpayPaymentId,
      amount: paymentRow.amount,
      currency: paymentRow.currency || 'INR',
      paymentDate: paymentDate || paymentRow.updatedAt || reg?.payment?.date || new Date(),
      upiId: upiId || null,
      events: effectiveEvents
    });

    if (!emailResult?.sent && !emailResult?.skipped) {
      console.warn(
        'Event confirmation email warning:',
        emailResult?.reason || 'unknown_send_failure'
      );
    }
  });
};

const syncRegistrationFromPayment = async ({
  userEmail,
  events,
  amount,
  status,
  transactionId,
  orderId,
  paymentId,
  currency,
  paymentDate,
  upiId,
}) => {
  if (!userEmail) return;

  const selectedEvents = normalizeEvents(events);
  const now = new Date();
  const canonicalStatus = toCanonicalStatus(status);

  let reg = await Registration.findOne({
    where: { contactEmail: userEmail },
    order: [['updatedAt', 'DESC']]
  });

  if (reg) {
    const existingEvents = Array.isArray(reg.selectedEvents) ? reg.selectedEvents :[];
    const mergedEvents = Array.from(new Set([...existingEvents, ...selectedEvents]));
    const paymentJson = reg.payment || {};
    await reg.update({
      status: canonicalStatus,
      selectedEvents: mergedEvents,
      payment: {
        ...paymentJson,
        paymentStatus: canonicalStatus,
        amount: amount ?? paymentJson.amount ?? 0,
        currency: currency || paymentJson.currency || 'INR',
        orderId: orderId || paymentJson.orderId || null,
        paymentId: paymentId || paymentJson.paymentId || transactionId || null,
        transactionId: transactionId || paymentJson.transactionId || paymentId || null,
        upiId: upiId || paymentJson.upiId || null,
        date: paymentDate || now
      },
      activityLog:[
        ...(reg.activityLog || []),
        {
          action: canonicalStatus === 'Paid' ? 'Payment Paid' : canonicalStatus === 'Failed' ? 'Payment Failed' : 'Payment Pending',
          timestamp: now
        }
      ]
    });
    invalidateDashboardSnapshotCache();
    return;
  }

  const user = await User.findOne({ where: { email: userEmail } });
  await Registration.create({
    userId: user?.id || null,
    contactEmail: userEmail,
    selectedEvents,
    status: canonicalStatus,
    payment: {
      amount: amount || 0,
      paymentStatus: canonicalStatus,
      currency: currency || 'INR',
      orderId: orderId || null,
      paymentId: paymentId || transactionId || null,
      transactionId: transactionId || paymentId || null,
      upiId: upiId || null,
      date: paymentDate || now
    },
    activityLog:[
      {
        action: canonicalStatus === 'Paid' ? 'Payment Paid' : canonicalStatus === 'Failed' ? 'Payment Failed' : 'Payment Pending',
        timestamp: now
      }
    ],
    attendance: {}
  });
  invalidateDashboardSnapshotCache();
};

const finalizePaidPayment = async ({
  razorpayOrderId,
  razorpayPaymentId,
  upiId,
  amount,
  currency,
  events,
  paymentDate,
  userEmailHint,
}) => {
  let paymentRow = await ensurePaymentRecord({
    razorpayOrderId,
    razorpayPaymentId,
    userEmail: userEmailHint,
    events,
    amount,
    currency,
    status: 'Paid',
    transactionId: razorpayPaymentId,
  });

  if (!paymentRow) {
    return { success: false, error: 'Payment record not found for order reconciliation.' };
  }

  const currentStatus = toCanonicalStatus(paymentRow.status);
  let statusChanged = false;

  if (currentStatus !== 'Paid') {
    const updateResult = await updatePaymentStatusIfCurrentInAsync(
      razorpayOrderId,
      'Paid',
      ['Pending', 'Failed'],
      razorpayPaymentId,
      razorpayPaymentId
    );
    statusChanged = Number(updateResult?.affectedRows || 0) > 0;
    paymentRow = await getPaymentByOrderIdAsync(razorpayOrderId);
  }

  if (!paymentRow || toCanonicalStatus(paymentRow.status) !== 'Paid') {
    return {
      success: false,
      error: 'Unable to finalize payment as paid.',
      paymentRow,
    };
  }

  await syncRegistrationFromPayment({
    userEmail: paymentRow.userId,
    events: paymentRow.events,
    amount: paymentRow.amount ?? amount ?? 0,
    status: 'Paid',
    transactionId: razorpayPaymentId,
    orderId: razorpayOrderId,
    paymentId: razorpayPaymentId,
    currency: paymentRow.currency || currency || 'INR',
    paymentDate: paymentDate || paymentRow.updatedAt || new Date(),
    upiId: upiId || null
  });

  if (statusChanged) {
    queuePaidRegistrationConfirmation({
      paymentRow,
      razorpayOrderId,
      razorpayPaymentId,
      upiId,
      paymentDate,
    });
  }

  return {
    success: true,
    statusChanged,
    paymentRow,
    status: 'Paid',
  };
};

const finalizeFailedPayment = async ({
  razorpayOrderId,
  razorpayPaymentId,
  error,
  amount,
  currency,
  events,
  paymentDate,
  userEmailHint,
}) => {
  let paymentRow = await ensurePaymentRecord({
    razorpayOrderId,
    razorpayPaymentId,
    userEmail: userEmailHint,
    events,
    amount,
    currency,
    status: 'Failed',
    transactionId: razorpayPaymentId,
  });

  if (!paymentRow) {
    return { success: false, error: 'Payment record not found for failed payment handling.' };
  }

  const currentStatus = toCanonicalStatus(paymentRow.status);
  if (currentStatus === 'Paid') {
    return {
      success: true,
      statusChanged: false,
      paymentRow,
      status: 'Paid',
    };
  }

  let statusChanged = false;

  if (currentStatus !== 'Failed') {
    const updateResult = await updatePaymentStatusIfCurrentInAsync(
      razorpayOrderId,
      'Failed',
      ['Pending'],
      razorpayPaymentId || null,
      null
    );
    statusChanged = Number(updateResult?.affectedRows || 0) > 0;
    paymentRow = await getPaymentByOrderIdAsync(razorpayOrderId);
  }

  if (!paymentRow || toCanonicalStatus(paymentRow.status) !== 'Failed') {
    return {
      success: false,
      error: 'Unable to finalize payment as failed.',
      paymentRow,
    };
  }

  if (statusChanged) {
    const userEmail = paymentRow.userId;
    const user = await User.findOne({ where: { email: userEmail } });
    const reg = await Registration.findOne({
      where: { contactEmail: userEmail },
      order: [['updatedAt', 'DESC']]
    });
    const normalizedPaymentEvents = normalizeEvents(paymentRow.events);

    if (reg) {
      const paymentJson = reg.payment || {};
      await reg.update({
        status: 'Failed',
        selectedEvents: normalizedPaymentEvents.length
          ? Array.from(new Set([...(Array.isArray(reg.selectedEvents) ? reg.selectedEvents : []), ...normalizedPaymentEvents]))
          : (Array.isArray(reg.selectedEvents) ? reg.selectedEvents : []),
        payment: {
          ...paymentJson,
          paymentStatus: 'Failed',
          currency: paymentRow.currency || paymentJson.currency || currency || 'INR',
          orderId: razorpayOrderId || paymentJson.orderId || null,
          paymentId: razorpayPaymentId || paymentJson.paymentId || null,
          transactionId: razorpayPaymentId || paymentJson.transactionId || null,
          amount: paymentRow.amount || paymentJson.amount || amount || 0,
          upiId: paymentJson.upiId || null,
          date: paymentDate || new Date()
        },
        activityLog: [
          ...(reg.activityLog || []),
          { action: 'Payment Failed', timestamp: new Date() }
        ]
      });
      invalidateDashboardSnapshotCache();
    } else {
      await syncRegistrationFromPayment({
        userEmail,
        events: paymentRow.events,
        amount: paymentRow.amount || amount || 0,
        status: 'Failed',
        transactionId: razorpayPaymentId || null,
        orderId: razorpayOrderId,
        paymentId: razorpayPaymentId || null,
        currency: paymentRow.currency || currency || 'INR',
        paymentDate: paymentDate || new Date()
      });
    }

    await sendFailedPaymentEmail(
      { name: user?.name || 'Participant', email: userEmail },
      {
        razorpayOrderId,
        razorpayPaymentId: razorpayPaymentId || paymentRow.razorpayPaymentId || null,
        reason: error || 'payment_failed_or_cancelled',
        amount: paymentRow.amount || amount || 0,
        events: paymentRow.events || events || [],
      }
    );
  }

  return {
    success: true,
    statusChanged,
    paymentRow,
    status: toCanonicalStatus(paymentRow.status),
  };
};

const reconcilePaymentWithGateway = async ({
  razorpayOrderId,
  razorpayPaymentId,
}) => {
  const paymentRow = razorpayOrderId
    ? await getPaymentByOrderIdAsync(razorpayOrderId)
    : null;
  const effectiveOrderId = razorpayOrderId || paymentRow?.razorpayOrderId || null;
  const effectivePaymentId = razorpayPaymentId || paymentRow?.razorpayPaymentId || null;

  if (!effectiveOrderId) {
    return { success: false, error: 'razorpayOrderId required for reconciliation.' };
  }

  if (!effectivePaymentId) {
    return {
      success: true,
      reconciled: false,
      status: paymentRow ? toCanonicalStatus(paymentRow.status) : 'Pending',
      paymentRow,
    };
  }

  const gatewayResult = await fetchPaymentFromRazorpay(effectivePaymentId);
  if (!gatewayResult?.success || !gatewayResult?.payment) {
    return {
      success: false,
      error: gatewayResult?.error || 'Unable to fetch payment status from Razorpay.',
      paymentRow,
    };
  }

  const gatewayPayment = gatewayResult.payment;
  const gatewayStatus = toCanonicalStatus(gatewayPayment.status);

  if (gatewayStatus === 'Paid') {
    const finalized = await finalizePaidPayment({
      razorpayOrderId: effectiveOrderId,
      razorpayPaymentId: effectivePaymentId,
      amount: paymentRow?.amount ?? toRupees(gatewayPayment.amount),
      currency: paymentRow?.currency || gatewayPayment.currency || 'INR',
      events: paymentRow?.events || [],
      paymentDate: gatewayPayment.captured_at
        ? new Date(Number(gatewayPayment.captured_at) * 1000)
        : new Date(),
      userEmailHint: paymentRow?.userId || gatewayPayment.email || gatewayPayment.notes?.userId || null,
    });
    return {
      ...finalized,
      reconciled: finalized.success,
      gatewayStatus,
    };
  }

  if (gatewayStatus === 'Failed') {
    const finalized = await finalizeFailedPayment({
      razorpayOrderId: effectiveOrderId,
      razorpayPaymentId: effectivePaymentId,
      error: gatewayPayment.error_description || 'payment_failed',
      amount: paymentRow?.amount ?? toRupees(gatewayPayment.amount),
      currency: paymentRow?.currency || gatewayPayment.currency || 'INR',
      events: paymentRow?.events || [],
      paymentDate: new Date(),
      userEmailHint: paymentRow?.userId || gatewayPayment.email || gatewayPayment.notes?.userId || null,
    });
    return {
      ...finalized,
      reconciled: finalized.success,
      gatewayStatus,
    };
  }

  return {
    success: true,
    reconciled: false,
    status: gatewayStatus,
    gatewayStatus,
    paymentRow,
  };
};

// helper to respond with standardized error
const handleError = (res, err) => {
  console.error("Payment API Error: ", err);
  return res.status(500).json({ error: err.message || 'Server error' });
};

// GET /payment/user-payments
const getUserPayments = (req, res) => {
  const userId = req.query.userId || req.body.userId || null;
  if (!userId) return res.status(400).json({ error: 'userId required' });

  paymentModel.getPaymentsByUserId(userId, (err, payments) => {
    if (err) return handleError(res, err);
    const mapped = (payments ||[]).map((p) => ({ ...p, status: toCanonicalStatus(p.status) }));
    res.json({ payments: mapped });
  });
};

// GET /payment/all-payments
const getAllPayments = (req, res) => {
  paymentModel.getAllPayments((err, payments) => {
    if (err) return handleError(res, err);
    const mapped = (payments ||[]).map((p) => ({ ...p, status: toCanonicalStatus(p.status) }));
    res.json({ payments: mapped });
  });
};

// GET /payment/status/:orderId
const getStatus = (req, res) => {
  const { orderId } = req.params;
  if (!orderId) return res.status(400).json({ error: 'orderId required' });

  paymentModel.getPaymentByOrderId(orderId, (err, payment) => {
    if (err) return handleError(res, err);
    if (!payment) return res.status(404).json({ error: 'Payment not found' });
    res.json({
      orderId,
      status: toCanonicalStatus(payment.status),
      amount: payment.amount, 
      currency: payment.currency,
      events: payment.events
    });
  });
};

// POST /payment/create-order
const createOrder = async (req, res) => {
  try {
    const { userId, amount: bodyAmount, events, upiId } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId required' });

    paymentModel.getPendingPayment(userId, async (err, pending) => {
      if (err) return handleError(res, err);

      try {
        if (pending) {
          await syncRegistrationFromPayment({
            userEmail: userId,
            events: pending.events,
            amount: pending.amount,
            status: 'Pending',
            transactionId: pending.transactionId || pending.razorpayPaymentId || null,
            orderId: pending.razorpayOrderId || null,
            paymentId: pending.razorpayPaymentId || null,
            currency: pending.currency || 'INR',
            paymentDate: pending.updatedAt || pending.createdAt || new Date()
          });
          return res.json({
            keyId: process.env.RAZORPAY_KEY_ID,
            orderId: pending.razorpayOrderId,
            amount: Math.round(Number(pending.amount || 0) * 100),
            currency: pending.currency
          });
        }

        const ALLOWED_AMOUNTS =[300, 1500];
        
        if (bodyAmount === undefined || bodyAmount === null || bodyAmount === '') {
          return res.status(400).json({ error: 'Amount is required.' });
        }
        
        let rupees = parseFloat(bodyAmount);
        
        if (!Number.isFinite(rupees) || rupees <= 0) {
          return res.status(400).json({ error: 'Invalid amount.' });
        }
        if (!ALLOWED_AMOUNTS.includes(rupees)) {
          return res.status(400).json({ error: 'Amount must be exactly 300 or 1500 based on the selected pass.' });
        }

        const paise = Math.round(rupees * 100);
        const currency = 'INR';
        
        // --- CRITICAL FIX ---
        // Generates a receipt ID that is guaranteed to be under 40 characters
        // Example output: "rcpt_10500000_1234" (~18 characters max)
        const shortReceipt = `rcpt_${Date.now().toString().slice(-8)}_${Math.floor(Math.random() * 10000)}`;
        
        const notes = { userId: String(userId).substring(0, 40) }; // notes values also have limits in Razorpay
        if (upiId) notes.upiId = upiId;

        // Call Razorpay
        const result = await razorpayCreateOrder({ amount: paise, currency, receipt: shortReceipt, notes });
        
        if (!result || !result.success || !result.order) {
           console.error("Razorpay API Failed:", result?.error);
           throw new Error(result?.error || "Failed to connect to Razorpay. Check API Keys.");
        }
        
        const order = result.order; 

        // Save to Database
        await new Promise((resolve, reject) => {
          paymentModel.createPayment(
            {
              userId,
              events,
              amount: rupees,
              currency,
              razorpayOrderId: order.id,
              status: 'Pending'
            },
            (createErr) => {
              if (createErr) return reject(createErr);
              return resolve();
            }
          );
        });

        await syncRegistrationFromPayment({
          userEmail: userId,
          events,
          amount: rupees,
          status: 'Pending',
          transactionId: null,
          orderId: order.id,
          paymentId: null,
          currency,
          paymentDate: new Date(),
          upiId: upiId || null
        });

        // Send order back to frontend successfully
        return res.json({ 
          keyId: process.env.RAZORPAY_KEY_ID, 
          orderId: order.id, 
          amount: order.amount, 
          currency: order.currency 
        });

      } catch (asyncErr) {
        console.error('Error during Razorpay API call or DB save:', asyncErr);
        return handleError(res, asyncErr); 
      }
    });
  } catch (e) {
    console.error('Error in createOrder outer block:', e);
    handleError(res, e);
  }
};

// POST /payment/verify
const verify = async (req, res) => {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature, upiId } = req.body;

  if (upiId) {
    console.log(`Payment verify called with upiId=${upiId}`);
  }

  const check = verifyPaymentSignature({ razorpayOrderId, razorpayPaymentId, razorpaySignature });
  if (!check.valid) {
    return res.status(400).json({ verified: false, error: check.error });
  }

  try {
    const finalized = await finalizePaidPayment({
      razorpayOrderId,
      razorpayPaymentId,
      upiId: upiId || null,
      paymentDate: new Date(),
    });

    if (!finalized.success) {
      console.warn('Payment verification finalized unsuccessfully:', finalized.error);
      return res.status(409).json({
        verified: false,
        error: finalized.error || 'Unable to confirm payment at this time.',
        status: finalized.paymentRow ? toCanonicalStatus(finalized.paymentRow.status) : 'Pending',
      });
    }

    return res.json({
      verified: true,
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      transactionId: razorpayPaymentId,
      status: finalized.status,
      reconciled: finalized.statusChanged,
      upiId: upiId || null
    });
  } catch (err) {
    console.error('Error updating status after verification:', err);
    return handleError(res, err);
  }
};

// POST /payment/failure
const failure = async (req, res) => {
  const { razorpayOrderId, razorpayPaymentId, error } = req.body;
  if (!razorpayOrderId) return res.status(400).json({ success: false, error: 'razorpayOrderId required' });

  try {
    const finalized = await finalizeFailedPayment({
      razorpayOrderId,
      razorpayPaymentId: razorpayPaymentId || null,
      error,
      paymentDate: new Date(),
    });

    return res.json({
      success: finalized.success,
      updated: finalized.statusChanged ? 1 : 0,
      status: finalized.status || 'Pending',
    });
  } catch (err) {
    console.error('Error marking payment failed:', err);
    return handleError(res, err);
  }
};

// POST /payment/reconcile
const reconcile = async (req, res) => {
  const { razorpayOrderId, razorpayPaymentId } = req.body || {};
  if (!razorpayOrderId) {
    return res.status(400).json({ reconciled: false, error: 'razorpayOrderId required' });
  }

  try {
    const reconciliation = await reconcilePaymentWithGateway({
      razorpayOrderId,
      razorpayPaymentId: razorpayPaymentId || null,
    });

    if (!reconciliation.success) {
      return res.status(502).json({
        reconciled: false,
        error: reconciliation.error || 'Unable to reconcile payment right now.',
        status: reconciliation.paymentRow
          ? toCanonicalStatus(reconciliation.paymentRow.status)
          : 'Pending',
      });
    }

    return res.json({
      reconciled: Boolean(reconciliation.reconciled),
      orderId: razorpayOrderId,
      paymentId:
        razorpayPaymentId ||
        reconciliation.paymentRow?.razorpayPaymentId ||
        null,
      status: reconciliation.status || reconciliation.gatewayStatus || 'Pending',
    });
  } catch (err) {
    console.error('Payment reconciliation error:', err);
    return handleError(res, err);
  }
};

// POST /payment/webhook
const webhook = async (req, res) => {
  const signature = req.headers['x-razorpay-signature'];
  const rawBody = req.rawBody || '';

  if (!verifyWebhookSignature(rawBody, signature)) {
    return res.status(400).json({ received: false, error: 'Invalid webhook signature' });
  }

  const eventType = req.body?.event;
  const paymentEntity = req.body?.payload?.payment?.entity;

  try {
    if (eventType === 'payment.captured' && paymentEntity?.order_id && paymentEntity?.id) {
      const finalized = await finalizePaidPayment({
        razorpayOrderId: paymentEntity.order_id,
        razorpayPaymentId: paymentEntity.id,
        amount: toRupees(paymentEntity.amount),
        currency: paymentEntity.currency || 'INR',
        events: paymentEntity.notes?.events || [],
        paymentDate: paymentEntity.captured_at
          ? new Date(Number(paymentEntity.captured_at) * 1000)
          : new Date(),
        userEmailHint: paymentEntity.email || paymentEntity.notes?.userId || null,
      });

      return res.status(finalized.success ? 200 : 202).json({
        received: true,
        processed: finalized.success,
        status: finalized.success ? 'Paid' : 'Pending',
      });
    }

    if (eventType === 'payment.failed' && paymentEntity?.order_id) {
      const finalized = await finalizeFailedPayment({
        razorpayOrderId: paymentEntity.order_id,
        razorpayPaymentId: paymentEntity.id || null,
        error: paymentEntity.error_description || 'payment_failed',
        amount: toRupees(paymentEntity.amount),
        currency: paymentEntity.currency || 'INR',
        events: paymentEntity.notes?.events || [],
        paymentDate: new Date(),
        userEmailHint: paymentEntity.email || paymentEntity.notes?.userId || null,
      });

      return res.status(finalized.success ? 200 : 202).json({
        received: true,
        processed: finalized.success,
        status: finalized.status || 'Pending',
      });
    }

    return res.json({ received: true, ignored: true });
  } catch (err) {
    console.error('Payment webhook processing error:', err);
    return handleError(res, err);
  }
};

module.exports = {
  getUserPayments,
  getAllPayments,
  getStatus,
  createOrder,
  verify,
  failure,
  reconcile,
  webhook
};
