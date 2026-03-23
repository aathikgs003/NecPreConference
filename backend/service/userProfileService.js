const { Op } = require("sequelize");
const User = require("../model/User");
const Registration = require("../model/Registration");
const { paymentModel } = require("../model/paymentModel");
const {
  canonicalPaymentStatus,
  normalizeAttendance,
  normalizeDepartment,
  normalizeSelectedEvents,
  getDisplayAccountStatus,
} = require("./adminDashboardService");

const HISTORY_STATUS_ORDER = Object.freeze({
  Pending: 1,
  Failed: 2,
  Paid: 3,
});

const toTimestamp = (value) => {
  if (!value) return 0;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isFinite(time) ? time : 0;
};

const normalizeAmount = (value) => {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? amount : 0;
};

const normalizeCurrency = (value) => {
  const currency = String(value || "INR").trim().toUpperCase();
  return currency || "INR";
};

const normalizeRegistrationPayment = (value) => {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  return {};
};

const normalizeRegistrationRow = (registration) => ({
  ...registration,
  selectedEvents: normalizeSelectedEvents(registration?.selectedEvents),
  payment: normalizeRegistrationPayment(registration?.payment),
  attendance: normalizeAttendance(registration?.attendance),
});

const createFingerprintKey = (item) => {
  const email = String(item?.email || "").trim().toLowerCase();
  const amount = normalizeAmount(item?.amount);
  const currency = normalizeCurrency(item?.currency);
  const status = canonicalPaymentStatus(item?.status);
  const events = normalizeSelectedEvents(item?.events).sort().join("|");
  const referenceTime =
    toTimestamp(item?.paymentDate) ||
    toTimestamp(item?.updatedAt) ||
    toTimestamp(item?.createdAt);
  const bucket = referenceTime > 0 ? Math.floor(referenceTime / (30 * 60 * 1000)) : "na";
  return `fp:${email}|${amount}|${currency}|${status}|${events}|${bucket}`;
};

const buildMergeKeys = (item) => {
  const keys = [];
  const transactionId = String(item?.transactionId || "").trim().toLowerCase();
  const paymentId = String(item?.paymentId || "").trim().toLowerCase();
  const orderId = String(item?.orderId || "").trim().toLowerCase();

  if (transactionId) keys.push(`txn:${transactionId}`);
  if (paymentId) keys.push(`payment:${paymentId}`);
  if (orderId) keys.push(`order:${orderId}`);
  keys.push(createFingerprintKey(item));

  return Array.from(new Set(keys));
};

const pickPreferredDate = (left, right) => {
  const leftTime = toTimestamp(left);
  const rightTime = toTimestamp(right);
  if (!leftTime) return right || null;
  if (!rightTime) return left || null;
  return leftTime >= rightTime ? left : right;
};

const pickEarliestDate = (left, right) => {
  const leftTime = toTimestamp(left);
  const rightTime = toTimestamp(right);
  if (!leftTime) return right || null;
  if (!rightTime) return left || null;
  return leftTime <= rightTime ? left : right;
};

const mergeAttendance = (left, right) =>
  normalizeAttendance({
    day1: Boolean(normalizeAttendance(left)?.day1) || Boolean(normalizeAttendance(right)?.day1),
    day2: Boolean(normalizeAttendance(left)?.day2) || Boolean(normalizeAttendance(right)?.day2),
    day3: Boolean(normalizeAttendance(left)?.day3) || Boolean(normalizeAttendance(right)?.day3),
  });

const pickPreferredStatus = (left, right) => {
  const leftStatus = canonicalPaymentStatus(left);
  const rightStatus = canonicalPaymentStatus(right);
  const leftScore = HISTORY_STATUS_ORDER[leftStatus] || 0;
  const rightScore = HISTORY_STATUS_ORDER[rightStatus] || 0;
  return leftScore >= rightScore ? leftStatus : rightStatus;
};

const getHistoryScore = (item) => {
  const statusScore = HISTORY_STATUS_ORDER[canonicalPaymentStatus(item?.status)] || 0;
  const amountScore = normalizeAmount(item?.amount) > 0 ? 1 : 0;
  const transactionScore = item?.transactionId || item?.paymentId ? 1 : 0;
  const orderScore = item?.orderId ? 1 : 0;
  const sourceScore = item?.source === "payment" ? 1 : 0;
  return statusScore * 100 + sourceScore * 20 + transactionScore * 10 + orderScore * 5 + amountScore;
};

const pickPreferredHistory = (left, right) => {
  if (!left) return right;
  if (!right) return left;

  const leftScore = getHistoryScore(left);
  const rightScore = getHistoryScore(right);
  if (leftScore !== rightScore) return leftScore > rightScore ? left : right;

  const leftUpdated = toTimestamp(left.updatedAt || left.paymentDate || left.createdAt);
  const rightUpdated = toTimestamp(right.updatedAt || right.paymentDate || right.createdAt);
  if (leftUpdated !== rightUpdated) return leftUpdated > rightUpdated ? left : right;

  return String(left.id || "") >= String(right.id || "") ? left : right;
};

const mergeHistoryItems = (left, right) => {
  if (!left) return right;
  if (!right) return left;

  const preferred = pickPreferredHistory(left, right);
  const other = preferred === left ? right : left;
  const preferredAmount = normalizeAmount(preferred?.amount);
  const otherAmount = normalizeAmount(other?.amount);
  const amount = preferredAmount > 0 ? preferredAmount : otherAmount;

  return {
    ...other,
    ...preferred,
    registrationId: preferred.registrationId || other.registrationId || null,
    orderId: preferred.orderId || other.orderId || null,
    paymentId: preferred.paymentId || other.paymentId || null,
    transactionId: preferred.transactionId || other.transactionId || null,
    amount,
    currency: preferred.currency || other.currency || "INR",
    status: pickPreferredStatus(preferred.status, other.status),
    events: Array.from(
      new Set([
        ...normalizeSelectedEvents(other.events),
        ...normalizeSelectedEvents(preferred.events),
      ])
    ),
    attendance: mergeAttendance(other.attendance, preferred.attendance),
    createdAt: pickEarliestDate(left.createdAt, right.createdAt),
    updatedAt: pickPreferredDate(left.updatedAt, right.updatedAt),
    paymentDate: pickPreferredDate(left.paymentDate, right.paymentDate),
    billEligible: Boolean(preferred.billEligible || other.billEligible || amount > 0),
    source:
      preferred.source === "payment" || other.source === "payment"
        ? "payment"
        : preferred.source || other.source || "registration",
  };
};

const getPaymentsByUserEmail = (email) =>
  new Promise((resolve) => {
    if (!email) return resolve([]);
    paymentModel.getPaymentsByUserId(email, (err, rows) => {
      if (err) {
        console.error("User profile payment fetch error:", err);
        return resolve([]);
      }
      return resolve(rows || []);
    });
  });

const resolveUser = async ({ userId, email }) => {
  if (userId) {
    const byId =
      typeof User.findByPk === "function"
        ? await User.findByPk(userId)
        : await User.findOne({ where: { id: userId } });
    if (byId) return byId;
  }

  if (email) {
    return User.findOne({ where: { email } });
  }

  return null;
};

const buildRegistrationHistoryItem = (registration, email) => {
  const payment = registration?.payment && typeof registration.payment === "object"
    ? registration.payment
    : {};
  const amount = normalizeAmount(payment.amount);
  const rawStatus = canonicalPaymentStatus(payment.paymentStatus || registration?.status);
  const status = amount > 0 ? rawStatus : rawStatus === "Paid" ? "Pending" : rawStatus;
  const events = normalizeSelectedEvents(registration?.selectedEvents);

  if (events.length === 0 && amount <= 0 && status === "Pending") {
    return null;
  }

  return {
    id: `registration:${registration?.id || "unknown"}`,
    source: "registration",
    registrationId: registration?.id || null,
    email,
    amount,
    currency: normalizeCurrency(payment.currency),
    status,
    orderId: payment.orderId || null,
    paymentId: payment.paymentId || payment.razorpayPaymentId || null,
    transactionId: payment.transactionId || payment.paymentId || payment.razorpayPaymentId || null,
    events,
    attendance: normalizeAttendance(registration?.attendance),
    createdAt: registration?.registeredOn || registration?.createdAt || null,
    updatedAt: registration?.updatedAt || payment.date || registration?.createdAt || null,
    paymentDate: payment.date || registration?.updatedAt || registration?.createdAt || null,
    billEligible: status === "Paid" && amount > 0,
  };
};

const buildPaymentHistoryItem = (payment, email) => {
  const amount = normalizeAmount(payment?.amount);
  const status = amount > 0 ? canonicalPaymentStatus(payment?.status) : "Pending";
  const events = normalizeSelectedEvents(payment?.events);

  if (events.length === 0 && amount <= 0 && status === "Pending") {
    return null;
  }

  return {
    id: `payment:${payment?.id || payment?.razorpayOrderId || payment?.transactionId || "unknown"}`,
    source: "payment",
    registrationId: null,
    email,
    amount,
    currency: normalizeCurrency(payment?.currency),
    status,
    orderId: payment?.razorpayOrderId || null,
    paymentId: payment?.razorpayPaymentId || null,
    transactionId: payment?.transactionId || payment?.razorpayPaymentId || null,
    events,
    attendance: normalizeAttendance({}),
    createdAt: payment?.createdAt || null,
    updatedAt: payment?.updatedAt || payment?.createdAt || null,
    paymentDate: payment?.updatedAt || payment?.createdAt || null,
    billEligible: status === "Paid" && amount > 0,
  };
};

const buildUserProfileSnapshot = async ({ userId, email }) => {
  const resolvedUser = await resolveUser({ userId, email });
  if (!resolvedUser) return null;

  const user =
    typeof resolvedUser.get === "function" ? resolvedUser.get({ plain: true }) : resolvedUser;
  const rawEmail = String(user?.email || email || "").trim();
  const resolvedEmail = rawEmail.toLowerCase();

  const registrationWhere = {
    [Op.or]: [
      user?.id ? { userId: user.id } : null,
      rawEmail ? { contactEmail: rawEmail } : null,
      rawEmail && rawEmail !== resolvedEmail ? { contactEmail: resolvedEmail } : null,
    ].filter(Boolean),
  };

  const [registrationRowsRaw, paymentRows] = await Promise.all([
    Registration.findAll({
      where: registrationWhere,
      order: [["updatedAt", "DESC"], ["createdAt", "DESC"]],
      raw: true,
    }),
    getPaymentsByUserEmail(rawEmail || resolvedEmail),
  ]);

  const registrationRows = (registrationRowsRaw || []).map(normalizeRegistrationRow);

  const historyAliasMap = new Map();
  const historyById = new Map();
  let historyCounter = 1;

  const addHistoryItem = (item) => {
    if (!item) return;

    const keys = buildMergeKeys(item);
    const existingIds = Array.from(
      new Set(keys.map((key) => historyAliasMap.get(key)).filter(Boolean))
    );

    const canonicalId = existingIds[0] || `history:${historyCounter++}`;
    let merged = item;

    existingIds.forEach((existingId) => {
      merged = mergeHistoryItems(historyById.get(existingId), merged);
      if (existingId !== canonicalId) {
        historyById.delete(existingId);
      }
    });

    historyById.set(canonicalId, merged);
    buildMergeKeys(merged).forEach((key) => historyAliasMap.set(key, canonicalId));
  };

  (paymentRows || []).forEach((payment) => {
    addHistoryItem(buildPaymentHistoryItem(payment, resolvedEmail));
  });

  (registrationRows || []).forEach((registration) => {
    addHistoryItem(buildRegistrationHistoryItem(registration, resolvedEmail));
  });

  const history = Array.from(historyById.values())
    .map((item) => {
      const amount = normalizeAmount(item.amount);
      const status = amount > 0 ? canonicalPaymentStatus(item.status) : "Pending";
      return {
        ...item,
        amount,
        currency: normalizeCurrency(item.currency),
        status,
        billEligible: status === "Paid" && amount > 0,
        events: normalizeSelectedEvents(item.events),
        attendance: normalizeAttendance(item.attendance),
      };
    })
    .sort(
      (left, right) =>
        toTimestamp(right.paymentDate || right.updatedAt || right.createdAt) -
        toTimestamp(left.paymentDate || left.updatedAt || left.createdAt)
    )
    .map((item, index) => ({
      ...item,
      sequence: index + 1,
    }));

  const mergedAttendance = (registrationRows || []).reduce(
    (attendance, registration) => mergeAttendance(attendance, registration?.attendance),
    normalizeAttendance({})
  );

  const registeredEvents = Array.from(
    new Set([
      ...normalizeSelectedEvents(user?.registeredEvents),
      ...(registrationRows || []).flatMap((registration) =>
        normalizeSelectedEvents(registration?.selectedEvents)
      ),
      ...history.flatMap((item) => normalizeSelectedEvents(item.events)),
    ])
  );

  const paidHistory = history.filter(
    (item) => item.status === "Paid" && normalizeAmount(item.amount) > 0
  );
  const pendingHistory = history.filter(
    (item) => item.status === "Pending" && normalizeAmount(item.amount) > 0
  );
  const failedHistory = history.filter(
    (item) => item.status === "Failed" && normalizeAmount(item.amount) > 0
  );

  return {
    profile: {
      id: user?.id || null,
      participantId: user?.participantId || "-",
      name: user?.name || "Participant",
      email: user?.email || resolvedEmail,
      phone: user?.phone || "",
      college: user?.college || "",
      department: normalizeDepartment(user?.department),
      year: user?.year || "",
      role: user?.role || "Participant",
      accountStatus: getDisplayAccountStatus(user),
      lastLogin: user?.lastLogin || null,
      attendance: mergedAttendance,
      registeredEvents,
    },
    summary: {
      totalHistory: history.length,
      paidHistory: paidHistory.length,
      pendingHistory: pendingHistory.length,
      failedHistory: failedHistory.length,
      totalSpent: paidHistory.reduce((sum, item) => sum + normalizeAmount(item.amount), 0),
    },
    history,
  };
};

module.exports = {
  buildUserProfileSnapshot,
};
