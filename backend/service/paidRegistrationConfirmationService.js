const User = require("../model/User");
const { paymentModel } = require("../model/paymentModel");
const { sendEventBookConfirmationEmail } = require("../config/email");

const normalizeEvents = (events) => {
  if (Array.isArray(events)) {
    return events
      .map((eventItem) =>
        typeof eventItem === "string"
          ? eventItem
          : eventItem?.name || eventItem?.title || eventItem?.id || ""
      )
      .map((eventName) => String(eventName || "").trim())
      .filter(Boolean);
  }

  if (typeof events === "string") {
    try {
      const parsed = JSON.parse(events);
      return normalizeEvents(parsed);
    } catch {
      return [];
    }
  }

  return [];
};

const normalizePaymentJson = (payment) =>
  payment && typeof payment === "object" ? payment : {};

const normalizeLookupValue = (value) => {
  if (value === undefined || value === null) return "";
  return String(value).trim();
};

const firstNonEmpty = (...values) => {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    if (typeof value === "string" && !value.trim()) continue;
    return value;
  }
  return null;
};

const firstFiniteNumber = (...values) => {
  for (const value of values) {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return 0;
};

const getPaymentByOrderId = async (orderId) => {
  if (!orderId || typeof paymentModel.getPaymentByOrderId !== "function") {
    return null;
  }

  return new Promise((resolve) => {
    paymentModel.getPaymentByOrderId(orderId, (err, row) => {
      if (err) {
        console.warn(
          "[PaidConfirmationEmail] Payment lookup by order id failed:",
          err?.message || err
        );
        return resolve(null);
      }
      return resolve(row || null);
    });
  });
};

const getLatestPaidPaymentByUser = async (email) => {
  if (!email || typeof paymentModel.getLatestPaidPaymentByUser !== "function") {
    return null;
  }

  return new Promise((resolve) => {
    paymentModel.getLatestPaidPaymentByUser(email, (err, row) => {
      if (err) {
        console.warn(
          "[PaidConfirmationEmail] Latest paid payment lookup failed:",
          err?.message || err
        );
        return resolve(null);
      }
      return resolve(row || null);
    });
  });
};

const findUserForConfirmation = async ({ user, email, registration }) => {
  if (user) return user;

  if (registration?.userId) {
    const byId = await User.findOne({ where: { id: registration.userId } });
    if (byId) return byId;
  }

  if (email) {
    return User.findOne({ where: { email } });
  }

  return null;
};

const hasAlreadySentConfirmation = (registration, { transactionId, paymentId, orderId }) => {
  const payment = normalizePaymentJson(registration?.payment);
  const sentAt = payment.confirmationEmailSentAt;
  if (!sentAt) return false;

  const sentKeys = [
    normalizeLookupValue(payment.confirmationEmailTransactionId),
    normalizeLookupValue(payment.confirmationEmailPaymentId),
    normalizeLookupValue(payment.confirmationEmailOrderId),
  ].filter(Boolean);

  const currentKeys = [
    normalizeLookupValue(transactionId),
    normalizeLookupValue(paymentId),
    normalizeLookupValue(orderId),
  ].filter(Boolean);

  if (currentKeys.length === 0) {
    return true;
  }

  return currentKeys.some((currentKey) => sentKeys.includes(currentKey));
};

const persistConfirmationMetadata = async (registration, paymentDetails) => {
  if (!registration) return;

  const currentPayment = normalizePaymentJson(registration.payment);
  const nextPayment = {
    ...currentPayment,
    paymentStatus: "Paid",
    amount: firstFiniteNumber(paymentDetails.amount, currentPayment.amount),
    currency: firstNonEmpty(paymentDetails.currency, currentPayment.currency, "INR"),
    orderId: firstNonEmpty(paymentDetails.orderId, currentPayment.orderId),
    paymentId: firstNonEmpty(paymentDetails.paymentId, currentPayment.paymentId),
    transactionId: firstNonEmpty(
      paymentDetails.transactionId,
      currentPayment.transactionId,
      paymentDetails.paymentId
    ),
    upiId: firstNonEmpty(paymentDetails.upiId, currentPayment.upiId),
    date: firstNonEmpty(paymentDetails.paymentDate, currentPayment.date, new Date()),
    confirmationEmailSentAt: new Date().toISOString(),
    confirmationEmailTransactionId: firstNonEmpty(
      paymentDetails.transactionId,
      currentPayment.transactionId,
      paymentDetails.paymentId
    ),
    confirmationEmailPaymentId: firstNonEmpty(paymentDetails.paymentId, currentPayment.paymentId),
    confirmationEmailOrderId: firstNonEmpty(paymentDetails.orderId, currentPayment.orderId),
    confirmationEmailLastError: null,
  };

  if (typeof registration.update === "function") {
    await registration.update({ payment: nextPayment });
    return;
  }

  registration.payment = nextPayment;
  if (typeof registration.save === "function") {
    await registration.save();
  }
};

const sendPaidRegistrationConfirmation = async ({
  registration = null,
  user = null,
  email = null,
  userData = {},
  orderId = null,
  paymentId = null,
  transactionId = null,
  amount = null,
  currency = null,
  paymentDate = null,
  upiId = null,
  events = [],
} = {}) => {
  const registrationPayment = normalizePaymentJson(registration?.payment);
  const resolvedEmail = normalizeLookupValue(
    firstNonEmpty(email, userData?.email, user?.email, registration?.contactEmail)
  );

  if (!resolvedEmail) {
    return { sent: false, skipped: true, reason: "missing_email" };
  }

  let paymentRow = await getPaymentByOrderId(orderId);
  if (!paymentRow) {
    paymentRow = await getLatestPaidPaymentByUser(resolvedEmail);
  }

  const resolvedOrderId = firstNonEmpty(
    orderId,
    paymentRow?.razorpayOrderId,
    registrationPayment.orderId
  );
  const resolvedPaymentId = firstNonEmpty(
    paymentId,
    paymentRow?.razorpayPaymentId,
    registrationPayment.paymentId,
    transactionId
  );
  const resolvedTransactionId = firstNonEmpty(
    transactionId,
    paymentRow?.transactionId,
    registrationPayment.transactionId,
    resolvedPaymentId
  );

  if (
    hasAlreadySentConfirmation(registration, {
      transactionId: resolvedTransactionId,
      paymentId: resolvedPaymentId,
      orderId: resolvedOrderId,
    })
  ) {
    return { sent: false, skipped: true, reason: "already_sent" };
  }

  const resolvedUser = await findUserForConfirmation({
    user,
    email: resolvedEmail,
    registration,
  });

  const resolvedEvents = (() => {
    const fromArgs = normalizeEvents(events);
    if (fromArgs.length) return fromArgs;

    const fromPayment = normalizeEvents(paymentRow?.events);
    if (fromPayment.length) return fromPayment;

    const fromRegistration = normalizeEvents(registration?.selectedEvents);
    if (fromRegistration.length) return fromRegistration;

    return normalizeEvents(userData?.events);
  })();

  const resolvedAmount = firstFiniteNumber(amount, paymentRow?.amount, registrationPayment.amount);
  const resolvedCurrency = firstNonEmpty(
    currency,
    paymentRow?.currency,
    registrationPayment.currency,
    "INR"
  );
  const resolvedPaymentDate = firstNonEmpty(
    paymentDate,
    paymentRow?.updatedAt,
    registrationPayment.date,
    new Date()
  );
  const resolvedUpiId = firstNonEmpty(upiId, registrationPayment.upiId);
  const participantId = firstNonEmpty(
    resolvedUser?.participantId,
    userData?.participantId,
    userData?.userId,
    registration?.userId,
    "-"
  );
  const participantName = firstNonEmpty(
    resolvedUser?.name,
    userData?.name,
    "Participant"
  );
  const participantPhone = firstNonEmpty(resolvedUser?.phone, userData?.phone, "-");
  const participantDepartment = firstNonEmpty(
    resolvedUser?.department,
    userData?.department,
    "-"
  );
  const participantYear = firstNonEmpty(resolvedUser?.year, userData?.year, "-");
  const participantCollege = firstNonEmpty(
    resolvedUser?.college,
    userData?.college,
    "-"
  );
  const participantRole = firstNonEmpty(resolvedUser?.role, userData?.role, "Participant");

  const sent = await sendEventBookConfirmationEmail(
    {
      name: participantName,
      email: resolvedEmail,
      participantId,
      phone: participantPhone,
      department: participantDepartment,
      year: participantYear,
      college: participantCollege,
      role: participantRole,
      events: resolvedEvents,
    },
    resolvedTransactionId || resolvedPaymentId || resolvedOrderId || "-",
    resolvedAmount,
    {
      registrationId: registration?.id || "-",
      participantId,
      name: participantName,
      email: resolvedEmail,
      phone: participantPhone,
      department: participantDepartment,
      year: participantYear,
      college: participantCollege,
      role: participantRole,
      paymentStatus: "Paid",
      paymentDate: resolvedPaymentDate,
      events: resolvedEvents,
      orderId: resolvedOrderId,
      paymentId: resolvedPaymentId,
      transactionId: resolvedTransactionId,
      upiId: resolvedUpiId || null,
      currency: resolvedCurrency,
    }
  );

  if (!sent) {
    return { sent: false, skipped: false, reason: "send_failed" };
  }

  await persistConfirmationMetadata(registration, {
    amount: resolvedAmount,
    currency: resolvedCurrency,
    orderId: resolvedOrderId,
    paymentId: resolvedPaymentId,
    transactionId: resolvedTransactionId,
    upiId: resolvedUpiId,
    paymentDate: resolvedPaymentDate,
  });

  return {
    sent: true,
    skipped: false,
    reason: null,
    orderId: resolvedOrderId,
    paymentId: resolvedPaymentId,
    transactionId: resolvedTransactionId,
  };
};

module.exports = {
  sendPaidRegistrationConfirmation,
};
