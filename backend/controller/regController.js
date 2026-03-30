const Registration = require('../model/Registration');
const User = require('../model/User');
const { paymentModel } = require('../model/paymentModel');
const { Op } = require('sequelize');
const { invalidateDashboardSnapshotCache } = require('../service/adminDashboardService');
const { sendPaidRegistrationConfirmation } = require('../service/paidRegistrationConfirmationService');

const normalizeEvents = (events) => {
  if (!Array.isArray(events)) return [];
  return events
    .map((ev) => (typeof ev === "string" ? ev : (ev?.name || ev?.title || ev?.id || "")))
    .map((name) => (typeof name === "string" ? name.trim() : ""))
    .filter(Boolean);
};

const normalizePaymentStatus = (value) => {
  if (value === true) return "Paid";
  if (value === false) return "Pending";
  const normalized = String(value || "").toLowerCase();
  if (normalized === "paid" || normalized === "captured" || normalized === "success" || normalized === "successful") {
    return "Paid";
  }
  if (normalized === "failed" || normalized === "cancelled" || normalized === "canceled") {
    return "Failed";
  }
  return "Pending";
};

const toPaidFlag = (paymentStatus) => {
  if (paymentStatus === true) return true;
  const normalized = String(paymentStatus || '').toLowerCase();
  return normalized === 'paid' || normalized === 'captured' || normalized === 'success' || normalized === 'successful';
};

exports.registerUser = async (req, res) => {
  try {
    console.log("[Registration] Register request received with data:", req.body);
    
    const {
      userId,
      id,
      email,
      name,
      transactionId,
      amount,
      paymentStatus,
      paperId,
      paymentDate,
      events,
      razorpayOrderId,
      razorpayPaymentId,
      currency,
      upiId,
    } = req.body;
    const selectedEventNames = normalizeEvents(events);
    const isPaid = toPaidFlag(paymentStatus);
    const normalizedPaymentStatus = normalizePaymentStatus(paymentStatus);
    let resolvedUserId = userId || id || null;

    // Accept either userId or email for lookup
    const lookupId = userId || email;
    if (!lookupId) {
      return res.status(400).json({ error: "userId or email required" });
    }

    if (!resolvedUserId && email) {
      const existingUser = await User.findOne({ where: { email } });
      if (existingUser?.id) resolvedUserId = existingUser.id;
    }

    try {
      // Fetch related registrations for this user/email.
      const registrations = await Registration.findAll({
        where: {
          [Op.or]: [
            resolvedUserId ? { userId: resolvedUserId } : null,
            email ? { contactEmail: email } : null
          ].filter(Boolean)
        },
        order: [['updatedAt', 'DESC']]
      });

      const pendingRegistration = registrations.find((reg) => {
        const status = String(reg?.payment?.paymentStatus || '').toLowerCase();
        const hasEvents = Array.isArray(reg?.selectedEvents) && reg.selectedEvents.length > 0;
        return status === 'pending' && hasEvents;
      });

      let registration = null;

      let resolvedTransactionId = transactionId || null;
      if (!resolvedTransactionId) {
        const paymentLookupKey = email || resolvedUserId;
        if (paymentLookupKey) {
          const recentPaidPayment = await new Promise((resolve) => {
            paymentModel.getLatestPaidPaymentByUser(paymentLookupKey, (err, row) => {
              if (err) {
                console.warn("[Registration] Paid payment lookup failed:", err.message);
                return resolve(null);
              }
              resolve(row || null);
            });
          });
          resolvedTransactionId = recentPaidPayment?.transactionId || recentPaidPayment?.razorpayPaymentId || null;
        }
      }

      if (isPaid) {
        // If there is a pending cart registration for this user, convert it to paid.
        // Otherwise create a new paid registration row (keeps each payment cycle separate).
        if (pendingRegistration) {
          registration = pendingRegistration;
          registration.userId = resolvedUserId || registration.userId || null;
          if (email) registration.contactEmail = email;
          if (selectedEventNames.length) registration.selectedEvents = selectedEventNames;
          registration.status = "Paid";
          registration.payment = {
            ...registration.payment,
            paymentStatus: "Paid",
            currency: currency || registration.payment?.currency || "INR",
            orderId: razorpayOrderId || registration.payment?.orderId || null,
            paymentId:
              razorpayPaymentId ||
              registration.payment?.paymentId ||
              resolvedTransactionId ||
              null,
            transactionId:
              resolvedTransactionId ||
              registration.payment?.transactionId ||
              razorpayPaymentId ||
              null,
            amount: amount || registration.payment?.amount || 0,
            upiId: upiId || registration.payment?.upiId || null,
            date: paymentDate || new Date(),
          };
          registration.activityLog = [
            ...(registration.activityLog || []),
            { action: "Payment Successful", timestamp: new Date() }
          ];
          await registration.save();
          invalidateDashboardSnapshotCache();
        } else {
          registration = await Registration.create({
            userId: resolvedUserId || null,
            contactEmail: email,
            selectedEvents: selectedEventNames,
            status: "Paid",
            payment: {
              paymentStatus: "Paid",
              currency: currency || "INR",
              orderId: razorpayOrderId || null,
              paymentId: razorpayPaymentId || resolvedTransactionId || null,
              transactionId: resolvedTransactionId || razorpayPaymentId || null,
              amount: amount || 0,
              upiId: upiId || null,
              date: paymentDate || new Date(),
            },
            activityLog: [
              { action: "Registration Created", timestamp: new Date() },
              { action: "Payment Successful", timestamp: new Date() }
            ],
          });
          invalidateDashboardSnapshotCache();
        }
      } else if (!pendingRegistration) {
        console.log("[Registration] Creating new pending registration for:", lookupId);
        registration = await Registration.create({
          userId: resolvedUserId || null,
          contactEmail: email,
          selectedEvents: selectedEventNames,
          status: normalizedPaymentStatus,
          payment: {
            paymentStatus: normalizedPaymentStatus,
            currency: currency || "INR",
            orderId: razorpayOrderId || null,
            paymentId: razorpayPaymentId || resolvedTransactionId || null,
            transactionId: resolvedTransactionId || razorpayPaymentId || null,
            amount: amount || 0,
            upiId: upiId || null,
            date: paymentDate || new Date(),
          },
          activityLog: [
            {
              action: "Registration Created",
              timestamp: new Date(),
            },
            {
              action: normalizedPaymentStatus === "Failed" ? "Payment Failed" : "Payment Pending",
              timestamp: new Date(),
            },
          ],
        });
        invalidateDashboardSnapshotCache();
      } else {
        registration = pendingRegistration;
        console.log("[Registration] Updating existing pending registration for:", lookupId);
        if (selectedEventNames.length) {
          registration.selectedEvents = selectedEventNames;
        }
        if (email) registration.contactEmail = email;
        registration.status = normalizedPaymentStatus;
        registration.payment = {
          ...registration.payment,
          paymentStatus: normalizedPaymentStatus,
          currency: currency || registration.payment?.currency || "INR",
          orderId: razorpayOrderId || registration.payment?.orderId || null,
          paymentId:
            razorpayPaymentId ||
            registration.payment?.paymentId ||
            resolvedTransactionId ||
            null,
          transactionId:
            resolvedTransactionId ||
            registration.payment?.transactionId ||
            razorpayPaymentId ||
            null,
          amount: amount || registration.payment?.amount || 0,
          upiId: upiId || registration.payment?.upiId || null,
          date: paymentDate || new Date(),
        };
        registration.activityLog = [
          ...(registration.activityLog || []),
          {
            action:
              normalizedPaymentStatus === "Failed"
                ? "Payment Failed"
                : normalizedPaymentStatus === "Paid"
                ? "Payment Successful"
                : "Payment Updated",
            timestamp: new Date(),
          },
        ];
        await registration.save();
        invalidateDashboardSnapshotCache();
      }

      // Sync selected event names into users.registeredEvents
      const targetUser = await User.findOne({
        where: resolvedUserId ? { id: resolvedUserId } : { email }
      });
      if (targetUser && selectedEventNames.length) {
        const existing = Array.isArray(targetUser.registeredEvents) ? targetUser.registeredEvents : [];
        const merged = Array.from(new Set([...existing, ...selectedEventNames]));
        await targetUser.update({ registeredEvents: merged });
      }

      let confirmationEmailSent = false;
      if (isPaid) {
        try {
          const emailResult = await sendPaidRegistrationConfirmation({
            registration,
            user: targetUser,
            email,
            userData: {
              ...req.body,
              name: name || targetUser?.name || "Participant",
              email,
              participantId: targetUser?.participantId || resolvedUserId || "-",
              phone: targetUser?.phone || req.body?.phone || "-",
              department: targetUser?.department || req.body?.department || "-",
              year: targetUser?.year || req.body?.year || "-",
              college: targetUser?.college || req.body?.college || "-",
              role: targetUser?.role || req.body?.role || "Participant",
              events: selectedEventNames,
            },
            orderId: razorpayOrderId || registration?.payment?.orderId || null,
            paymentId:
              razorpayPaymentId ||
              registration?.payment?.paymentId ||
              resolvedTransactionId ||
              null,
            transactionId:
              resolvedTransactionId ||
              registration?.payment?.transactionId ||
              razorpayPaymentId ||
              null,
            amount: amount || registration?.payment?.amount || 0,
            currency: currency || registration?.payment?.currency || "INR",
            paymentDate: paymentDate || registration?.payment?.date || new Date(),
            upiId: upiId || registration?.payment?.upiId || null,
            events: selectedEventNames,
          });
          confirmationEmailSent = !!emailResult?.sent;
        } catch (emailError) {
          console.warn(
            "[Registration] Non-fatal warning: failed to send paid confirmation email:",
            emailError?.message || emailError
          );
        }
      }

      console.log("[Registration] Registration saved successfully:", registration.id);

      res.status(200).json({ 
        success: true,
        message: "Registration confirmed", 
        registrationId: registration.id,
        confirmationEmailSent
      });

  } catch (innerError) {
      console.error("[Registration] Error processing registration:", innerError);
      res.status(500).json({ error: "Failed to process registration" });
    }

  } catch (error) {
    console.error("[Registration] Register Error:", error);
    res.status(500).json({ error: "Server Error" });
  }
};
