const { Op } = require("sequelize");
const UserData = require("../model/User");
const Registration = require("../model/Registration");
const { paymentModel } = require("../model/paymentModel");
const { normalizeAccountStatus } = require("./accountStatusService");

const SNAPSHOT_TTL_MS = 2 * 60 * 1000;
const SNAPSHOT_STALE_TTL_MS = 10 * 60 * 1000;
const snapshotCache = new Map();
const SUMMARY_TTL_MS = 45 * 1000;
const SUMMARY_STALE_TTL_MS = 5 * 60 * 1000;
const summaryCache = new Map();

const PAYMENT_STATUS_ORDER = Object.freeze({
  Pending: 1,
  Failed: 2,
  Paid: 3,
});

const REGISTRATION_STATUS_ORDER = Object.freeze({
  Cart: 0,
  Pending: 1,
  Failed: 2,
  Paid: 3,
});

const INACTIVE_ACCOUNT_MARKERS = new Set([
  "inactive",
  "blocked",
  "block",
  "deleted",
  "delete",
  "disabled",
  "removed",
  "suspended",
]);

const DEPARTMENT_LABELS = new Map([
  ["cse", "CSE"],
  ["it", "IT"],
  ["ece", "ECE"],
  ["eee", "EEE"],
  ["civil", "CIVIL"],
  ["mech", "MECH"],
  ["mechanical", "MECH"],
  ["mechanical engineering", "MECH"],
  ["ai ds", "AI&DS"],
  ["ai and ds", "AI&DS"],
  ["aids", "AI&DS"],
  ["s h", "S&H"],
  ["s and h", "S&H"],
  ["sh", "S&H"],
  ["science and humanities", "S&H"],
  ["mba", "MBA"],
]);

const CONFERENCE_EVENT_NAMES = Object.freeze([
  "Embedded Systems using Arduino & ESP32",
  "EV Technology and Battery Management Systems",
  "Digital Fabrication 4.0: Smart Manufacturing",
  "CAD to Cut: Wirecut EDM Workshop",
  "VR/XR in Mechanical Engineering Design",
  "Next-Gen Construction Planning 3.0",
  "Sustainable Solutions for Potable Water",
  "Predictive Analytics Using Machine Learning in IoT",
  "Predictive Analytics for Sustainable and Intelligent Systems",
  "From Arrays to Intelligence: Evolving Antenna Technologies - Massive MIMO, RIS, and Beyond",
  "Emerging Trends in Semiconductors & Embedded Systems",
  "Quantum Computing: From Qubits to Contemporary Applications (Virtual session)",
  "AR Unlocked: Creating Immersive Experiences with Vuforia & Unity",
  "AI in Earth Observation (EO): Deep Learning and Geospatial Intelligence",
  "Challenges of Emerging AI Agents in SaaS Platforms",
  "Innovative IoT Design Using Advanced Intelligent Simulation Tools",
  "Mathematics in the Age of AI",
  "AI for Placements: Vibe Coding & Interview Readiness",
  "ICoDSES-2026: International Conference on Deep Tech and Sustainable Engineering Solutions",
]);

const normalizeDepartmentKey = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const normalizeEventKey = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const EVENT_NAME_ALIASES = new Map();

const registerEventAliases = (canonicalName, aliases = []) => {
  [canonicalName, ...aliases].forEach((name) => {
    const key = normalizeEventKey(name);
    if (key) EVENT_NAME_ALIASES.set(key, canonicalName);
  });
};

registerEventAliases("Embedded Systems using Arduino & ESP32", [
  "Code and Connect with Arduino and ESP32",
  "Embedded Systems using Arduino and ESP32",
]);
registerEventAliases("EV Technology and Battery Management Systems");
registerEventAliases("Digital Fabrication 4.0: Smart Manufacturing");
registerEventAliases("CAD to Cut: Wirecut EDM Workshop");
registerEventAliases("VR/XR in Mechanical Engineering Design", [
  "Application of VR and XR in Mechanical Engineering Design",
]);
registerEventAliases("Next-Gen Construction Planning 3.0");
registerEventAliases("Sustainable Solutions for Potable Water");
registerEventAliases("Predictive Analytics Using Machine Learning in IoT");
registerEventAliases("Predictive Analytics for Sustainable and Intelligent Systems");
registerEventAliases(
  "From Arrays to Intelligence: Evolving Antenna Technologies - Massive MIMO, RIS, and Beyond",
  ["From Arrays to Intelligence: Evolving Antenna Technologies"]
);
registerEventAliases("Emerging Trends in Semiconductors & Embedded Systems");
registerEventAliases(
  "Quantum Computing: From Qubits to Contemporary Applications (Virtual session)",
  [
    "Quantum Computing: From Qubits to Contemporary Applications (Virtual Session)",
    "Quantum Computing: Concepts & Applications",
    "Quantum Computing: Concepts & Applications (Virtual Session )",
  ]
);
registerEventAliases("AR Unlocked: Creating Immersive Experiences with Vuforia & Unity", [
  "AR Unlocked: Creating Immersive Experiences with Vuforia and Unity",
  "Augmented Reality Systems",
]);
registerEventAliases(
  "AI in Earth Observation (EO): Deep Learning and Geospatial Intelligence",
  [
    "AI in Earth Observation: Deep Learning and Geospatial Intelligence",
    "Geospatial Applications in Computing",
  ]
);
registerEventAliases("Challenges of Emerging AI Agents in SaaS Platforms", [
  "Challenges of Emerging AI Agents in SaaS",
]);
registerEventAliases("Innovative IoT Design Using Advanced Intelligent Simulation Tools");
registerEventAliases("Mathematics in the Age of AI");
registerEventAliases("AI for Placements: Vibe Coding & Interview Readiness", [
  "AI for Placements: Vibe Coding and Interview Readiness",
  "AI for Sustainable Careers: Vibe Coding and Interview Readiness",
]);
registerEventAliases(
  "ICoDSES-2026: International Conference on Deep Tech and Sustainable Engineering Solutions"
);

const canonicalizeEventName = (value) => {
  const rawName = String(value || "").trim();
  if (!rawName) return null;
  return EVENT_NAME_ALIASES.get(normalizeEventKey(rawName)) || rawName;
};

const eventNameOf = (value) =>
  canonicalizeEventName(
    typeof value === "string" ? value : value?.name || value?.title || value?.id || null
  );

const normalizeDepartment = (value) => {
  const department = String(value || "").trim();
  if (!department || department.toLowerCase() === "unknown") return "Industry";
  return DEPARTMENT_LABELS.get(normalizeDepartmentKey(department)) || department;
};

const normalizeSelectedEvents = (value) => {
  if (!value) return [];

  let events = value;
  if (typeof events === "string") {
    try {
      events = JSON.parse(events);
    } catch {
      events = [events];
    }
  }

  if (!Array.isArray(events)) {
    events = [events];
  }

  return Array.from(
    new Set(
      events
        .map((event) => canonicalizeEventName(eventNameOf(event) || String(event || "").trim()))
        .map((name) => String(name || "").trim())
        .filter(Boolean)
    )
  );
};

const canonicalPaymentStatus = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  if (value === true || normalized === "paid" || normalized === "captured") return "Paid";
  if (normalized === "failed") return "Failed";
  return "Pending";
};

const normalizeAttendance = (attendance) => {
  let source = attendance;

  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      source = {};
    }
  }

  if (!source || typeof source !== "object" || Array.isArray(source)) {
    source = {};
  }

  return {
    day1: Boolean(source.day1),
    day2: Boolean(source.day2),
    day3: Boolean(source.day3),
  };
};

const toTimestamp = (value) => {
  if (!value) return 0;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isFinite(time) ? time : 0;
};

const isNonAdminUser = (user) => {
  const role = String(user?.role || "").trim().toLowerCase();
  const email = String(user?.email || "").trim().toLowerCase();
  return !user?.isAdmin && role !== "admin" && !email.includes("admin");
};

const getUserEmail = (user) => String(user?.email || "").trim().toLowerCase();

const isUserActiveAccount = (user) => {
  const rawStatus = String(user?.accountStatus || "").trim().toLowerCase();
  if (rawStatus && INACTIVE_ACCOUNT_MARKERS.has(rawStatus)) return false;
  if (user?.deletedAt || user?.isDeleted === true || user?.deleted === true) return false;
  if (user?.isBlocked === true || user?.blocked === true) return false;
  return normalizeAccountStatus(user?.accountStatus) === "active";
};

const getDisplayAccountStatus = (user) => (isUserActiveAccount(user) ? "active" : "inactive");

const getPaymentScore = (payment) => {
  const statusScore = PAYMENT_STATUS_ORDER[canonicalPaymentStatus(payment?.status)] || 0;
  const hasTransaction = payment?.transactionId || payment?.razorpayPaymentId ? 1 : 0;
  const amountScore = Number(payment?.amount || 0) > 0 ? 1 : 0;
  return statusScore * 100 + hasTransaction * 10 + amountScore;
};

const pickPreferredPayment = (left, right) => {
  if (!left) return right;
  if (!right) return left;

  const leftScore = getPaymentScore(left);
  const rightScore = getPaymentScore(right);
  if (leftScore !== rightScore) return leftScore > rightScore ? left : right;

  const leftUpdated = toTimestamp(left.updatedAt || left.createdAt);
  const rightUpdated = toTimestamp(right.updatedAt || right.createdAt);
  if (leftUpdated !== rightUpdated) return leftUpdated > rightUpdated ? left : right;

  return Number(left.id || 0) >= Number(right.id || 0) ? left : right;
};

const getRegistrationScore = (registration) => {
  const paymentStatus = canonicalPaymentStatus(
    registration?.payment?.paymentStatus || registration?.status
  );
  const statusScore = REGISTRATION_STATUS_ORDER[paymentStatus] || 0;
  const eventScore = normalizeSelectedEvents(registration?.selectedEvents).length > 0 ? 1 : 0;
  const amountScore = Number(registration?.payment?.amount || 0) > 0 ? 1 : 0;
  return statusScore * 100 + eventScore * 10 + amountScore;
};

const pickPreferredRegistration = (left, right) => {
  if (!left) return right;
  if (!right) return left;

  const leftScore = getRegistrationScore(left);
  const rightScore = getRegistrationScore(right);
  if (leftScore !== rightScore) return leftScore > rightScore ? left : right;

  const leftUpdated = toTimestamp(left.updatedAt || left.registeredOn || left.createdAt);
  const rightUpdated = toTimestamp(right.updatedAt || right.registeredOn || right.createdAt);
  if (leftUpdated !== rightUpdated) return leftUpdated > rightUpdated ? left : right;

  return String(left.id || "") >= String(right.id || "") ? left : right;
};

const paymentDedupKey = (payment) => {
  const transactionId = String(payment?.transactionId || "").trim().toLowerCase();
  if (transactionId) return `txn:${transactionId}`;

  const razorpayPaymentId = String(payment?.razorpayPaymentId || "").trim().toLowerCase();
  if (razorpayPaymentId) return `rpay:${razorpayPaymentId}`;

  const razorpayOrderId = String(payment?.razorpayOrderId || "").trim().toLowerCase();
  if (razorpayOrderId) return `order:${razorpayOrderId}`;

  const email = String(payment?.userId || "").trim().toLowerCase();
  const amount = Number(payment?.amount || 0);
  const currency = String(payment?.currency || "INR").trim().toUpperCase();
  const status = canonicalPaymentStatus(payment?.status);
  const events = normalizeSelectedEvents(payment?.events).sort().join("|");
  return `fallback:${email}|${amount}|${currency}|${status}|${events}`;
};

const normalizeQueryKey = (query = {}) =>
  JSON.stringify({
    from: query.from || null,
    to: query.to || null,
    department: query.department || null,
  });

const getDashboardPayments = () =>
  new Promise((resolve) => {
    const reader =
      typeof paymentModel.getDashboardPayments === "function"
        ? paymentModel.getDashboardPayments.bind(paymentModel)
        : paymentModel.getAllPayments.bind(paymentModel);

    reader((err, rows) => {
      if (err) {
        console.error("Payment fetch error:", err);
        return resolve([]);
      }
      resolve(rows || []);
    });
  });

const buildUserWhere = (query = {}) => {
  const whereUser = {
    role: { [Op.not]: "admin" },
    email: { [Op.notLike]: "%admin%" },
  };

  if (query.from || query.to) {
    whereUser.createdAt = {};
    if (query.from) whereUser.createdAt[Op.gte] = new Date(query.from);
    if (query.to) whereUser.createdAt[Op.lte] = new Date(query.to);
  }

  if (query.department && query.department !== "All") {
    whereUser.department = query.department;
  }

  return whereUser;
};

const buildAnalytics = (rows) => {
  const departmentAnalytics = {};
  const eventAnalytics = Object.fromEntries(
    CONFERENCE_EVENT_NAMES.map((eventName) => [
      eventName,
      {
        total: 0,
        paid: 0,
        pending: 0,
        revenue: 0,
      },
    ])
  );

  rows.forEach((row) => {
    const user = row.userData || {};
    if (!isUserActiveAccount(user)) return;

    const department = normalizeDepartment(user.department);
    const paymentStatus = canonicalPaymentStatus(row.payment?.paymentStatus);
    const amount = Number(row.payment?.amount || 0);
    const canCountRevenue = paymentStatus === "Paid" && Number.isFinite(amount) && amount > 0;

    if (!departmentAnalytics[department]) {
      departmentAnalytics[department] = {
        total: 0,
        paid: 0,
        pending: 0,
        failed: 0,
        totalRevenue: 0,
      };
    }

    const departmentRow = departmentAnalytics[department];
    departmentRow.total += 1;

    if (paymentStatus === "Paid") {
      departmentRow.paid += 1;
      if (canCountRevenue) {
        departmentRow.totalRevenue += amount;
      }
    } else if (paymentStatus === "Failed") {
      departmentRow.failed += 1;
    } else {
      departmentRow.pending += 1;
    }

    const eventNames = normalizeSelectedEvents(row.selectedEvents);
    const recognizedEventNames = Array.from(
      new Set(
        eventNames
          .map((eventName) => canonicalizeEventName(eventName))
          .filter((eventName) => Boolean(eventName) && Boolean(eventAnalytics[eventName]))
      )
    );

    if (recognizedEventNames.length === 0) return;

    const revenueShare = canCountRevenue ? amount / recognizedEventNames.length : 0;
    recognizedEventNames.forEach((canonicalEventName) => {

      const eventRow = eventAnalytics[canonicalEventName];
      eventRow.total += 1;

      if (paymentStatus === "Paid") {
        eventRow.paid += 1;
        eventRow.revenue += revenueShare;
      } else {
        eventRow.pending += 1;
      }
    });
  });

  return { departmentAnalytics, eventAnalytics };
};

const buildDashboardSummaryValue = async (query = {}) => {
  const userWhere = buildUserWhere(query);

  const [userRows, registrationRows, paymentRows] = await Promise.all([
    UserData.findAll({
      where: userWhere,
      attributes: ["id", "email", "role", "isAdmin", "accountStatus", "lastLogin"],
      raw: true,
    }),
    Registration.findAll({
      attributes: ["id", "userId", "contactEmail", "status", "payment", "createdAt", "updatedAt"],
      raw: true,
    }),
    getDashboardPayments(),
  ]);

  const users = (userRows || []).filter(isNonAdminUser).map((user) => ({
    ...user,
    accountStatus: getDisplayAccountStatus(user),
  }));

  const usersById = new Map(users.map((user) => [String(user.id), user]));
  const usersByEmail = new Map(
    users
      .map((user) => [getUserEmail(user), user])
      .filter(([email]) => Boolean(email))
  );

  const registrationGroups = new Map();
  (registrationRows || []).forEach((registration) => {
    const resolvedUser =
      usersById.get(String(registration?.userId || "")) ||
      usersByEmail.get(String(registration?.contactEmail || "").trim().toLowerCase()) ||
      null;

    if (resolvedUser && !isNonAdminUser(resolvedUser)) return;

    const identityKeys = [
      registration?.userId ? `id:${registration.userId}` : null,
      registration?.contactEmail
        ? `email:${String(registration.contactEmail).trim().toLowerCase()}`
        : null,
    ].filter(Boolean);

    if (identityKeys.length === 0) return;

    const normalized = {
      id: registration.id,
      userId: registration.userId,
      contactEmail: registration.contactEmail,
      status: registration.status,
      payment: registration.payment && typeof registration.payment === "object" ? registration.payment : {},
      createdAt: registration.createdAt,
      updatedAt: registration.updatedAt,
    };

    identityKeys.forEach((key) => {
      if (!registrationGroups.has(key)) registrationGroups.set(key, []);
      registrationGroups.get(key).push(normalized);
    });
  });

  const paymentByKey = new Map();
  (paymentRows || []).forEach((payment) => {
    const email = String(payment?.userId || "").trim().toLowerCase();
    if (!email || email.includes("admin")) return;

    const user = usersByEmail.get(email) || null;
    if (user && !isNonAdminUser(user)) return;

    const amount = Number(payment?.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) return;

    const normalized = {
      id: payment.id,
      userId: email,
      amount,
      currency: payment.currency || "INR",
      razorpayOrderId: payment.razorpayOrderId || null,
      razorpayPaymentId: payment.razorpayPaymentId || null,
      transactionId: payment.transactionId || null,
      status: canonicalPaymentStatus(payment.status),
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };

    const key = paymentDedupKey(normalized);
    paymentByKey.set(key, pickPreferredPayment(paymentByKey.get(key), normalized));
  });

  const bestPaymentByEmail = new Map();
  Array.from(paymentByKey.values()).forEach((payment) => {
    const email = String(payment.userId || "").trim().toLowerCase();
    bestPaymentByEmail.set(email, pickPreferredPayment(bestPaymentByEmail.get(email), payment));
  });

  let registered = 0;
  let pendingPayment = 0;
  let paymentFailed = 0;
  let totalRevenue = 0;
  let activeNow = 0;
  let activeUsers = 0;

  users.forEach((user) => {
    const userEmail = getUserEmail(user);

    if (toTimestamp(user.lastLogin) >= Date.now() - 30 * 60 * 1000) {
      activeNow += 1;
    }

    if (isUserActiveAccount(user)) {
      activeUsers += 1;
    }

    const userKeys = [user.id ? `id:${user.id}` : null, userEmail ? `email:${userEmail}` : null].filter(
      Boolean
    );

    const primaryRegistration = userKeys.reduce((currentBest, key) => {
      const nextBest = (registrationGroups.get(key) || []).reduce(
        (current, registration) => pickPreferredRegistration(current, registration),
        null
      );
      return pickPreferredRegistration(currentBest, nextBest);
    }, null);

    const fallbackPayment = bestPaymentByEmail.get(userEmail) || null;
    const registrationPayment = primaryRegistration?.payment || {};
    const rawPaymentStatus = canonicalPaymentStatus(
      registrationPayment.paymentStatus || primaryRegistration?.status || fallbackPayment?.status
    );
    const paymentAmount = Number(registrationPayment.amount || fallbackPayment?.amount || 0);
    const paymentStatus =
      Number.isFinite(paymentAmount) && paymentAmount > 0 ? rawPaymentStatus : "Pending";

    if (paymentStatus === "Paid" && Number(paymentAmount) > 0) {
      registered += 1;
      if (isUserActiveAccount(user)) {
        totalRevenue += paymentAmount;
      }
      return;
    }

    if (paymentStatus === "Failed" && Number(paymentAmount) > 0) {
      paymentFailed += 1;
      return;
    }

    if (Number(paymentAmount) > 0) {
      pendingPayment += 1;
    }
  });

  return {
    stats: {
      totalUsers: users.length,
      activeNow,
      activeUsers,
      registered,
      pendingPayment,
      paymentFailed,
      totalRevenue,
    },
    total: users.length,
  };
};

const cacheFreshSummary = (cacheKey, summary, promise = null) => {
  const builtAt = Date.now();
  summaryCache.set(cacheKey, {
    value: summary,
    expiresAt: builtAt + SUMMARY_TTL_MS,
    staleAt: builtAt + SUMMARY_STALE_TTL_MS,
    promise,
  });
};

const startSummaryRefresh = (cacheKey, query, previousValue = null) => {
  const existing = summaryCache.get(cacheKey);
  if (existing?.promise) {
    return existing.promise;
  }

  const refreshPromise = buildDashboardSummaryValue(query)
    .then((summary) => {
      cacheFreshSummary(cacheKey, summary, null);
      return summary;
    })
    .catch((error) => {
      if (previousValue) {
        summaryCache.set(cacheKey, {
          value: previousValue,
          expiresAt: 0,
          staleAt: Date.now() + SUMMARY_STALE_TTL_MS,
          promise: null,
        });
      } else {
        summaryCache.delete(cacheKey);
      }
      throw error;
    });

  summaryCache.set(cacheKey, {
    value: previousValue,
    expiresAt: existing?.expiresAt || 0,
    staleAt: existing?.staleAt || 0,
    promise: refreshPromise,
  });

  return refreshPromise;
};

const buildDashboardSummary = async (query = {}) => {
  const cacheKey = normalizeQueryKey(query);
  const now = Date.now();
  const cached = summaryCache.get(cacheKey);

  if (cached?.value && cached.expiresAt > now) {
    return cached.value;
  }

  if (cached?.value && cached.staleAt > now) {
    void startSummaryRefresh(cacheKey, query, cached.value).catch((error) => {
      console.warn("[AdminDashboardSummary] Background refresh failed:", error?.message || error);
    });
    return cached.value;
  }

  if (cached?.promise) {
    return cached.promise;
  }

  return startSummaryRefresh(cacheKey, query, cached?.value || null);
};

const buildDashboardSnapshotValue = async (query = {}, options = {}) => {
  const { includeAnalytics = true, includeTransactions = true } = options;
  const userWhere = buildUserWhere(query);

  const [userRows, registrationRows, paymentRows] = await Promise.all([
    UserData.findAll({
      where: userWhere,
      attributes: [
        "id",
        "name",
        "email",
        "participantId",
        "phone",
        "department",
        "year",
        "college",
        "role",
        "isAdmin",
        "accountStatus",
        "createdAt",
        "lastLogin",
      ],
      raw: true,
    }),
    Registration.findAll({
      attributes: [
        "id",
        "userId",
        "contactEmail",
        "selectedEvents",
        "status",
        "payment",
        "attendance",
        "registeredOn",
        "createdAt",
        "updatedAt",
      ],
      raw: true,
    }),
    getDashboardPayments(),
  ]);

  const users = (userRows || []).filter(isNonAdminUser).map((user) => ({
    ...user,
    department: normalizeDepartment(user.department),
    accountStatus: getDisplayAccountStatus(user),
  }));

  const usersById = new Map(users.map((user) => [String(user.id), user]));
  const usersByEmail = new Map(
    users
      .map((user) => [getUserEmail(user), user])
      .filter(([email]) => Boolean(email))
  );

  const registrationGroups = new Map();
  (registrationRows || []).forEach((registration) => {
    const resolvedUser =
      usersById.get(String(registration?.userId || "")) ||
      usersByEmail.get(String(registration?.contactEmail || "").trim().toLowerCase()) ||
      null;

    if (resolvedUser && !isNonAdminUser(resolvedUser)) return;

    const identityKeys = [
      registration?.userId ? `id:${registration.userId}` : null,
      registration?.contactEmail
        ? `email:${String(registration.contactEmail).trim().toLowerCase()}`
        : null,
    ].filter(Boolean);

    if (identityKeys.length === 0) return;

    const normalized = {
      ...registration,
      selectedEvents: normalizeSelectedEvents(registration.selectedEvents),
      attendance: normalizeAttendance(registration.attendance),
      payment: registration.payment && typeof registration.payment === "object" ? registration.payment : {},
    };

    identityKeys.forEach((key) => {
      if (!registrationGroups.has(key)) registrationGroups.set(key, []);
      registrationGroups.get(key).push(normalized);
    });
  });

  const paymentByKey = new Map();
  (paymentRows || []).forEach((payment) => {
    const email = String(payment?.userId || "").trim().toLowerCase();
    if (!email || email.includes("admin")) return;

    const user = usersByEmail.get(email) || null;
    if (user && !isNonAdminUser(user)) return;

    const amount = Number(payment?.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) return;

    const normalized = {
      id: payment.id,
      userId: email,
      events: normalizeSelectedEvents(payment.events),
      amount,
      currency: payment.currency || "INR",
      razorpayOrderId: payment.razorpayOrderId || null,
      razorpayPaymentId: payment.razorpayPaymentId || null,
      transactionId: payment.transactionId || null,
      status: canonicalPaymentStatus(payment.status),
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };

    const key = paymentDedupKey(normalized);
    paymentByKey.set(key, pickPreferredPayment(paymentByKey.get(key), normalized));
  });

  const dedupedPaymentRecords = Array.from(paymentByKey.values());
  const bestPaymentByEmail = new Map();

  dedupedPaymentRecords.forEach((payment) => {
    const email = String(payment.userId || "").trim().toLowerCase();
    bestPaymentByEmail.set(email, pickPreferredPayment(bestPaymentByEmail.get(email), payment));
  });

  const dedupedPayments = includeTransactions
    ? dedupedPaymentRecords
        .map((payment) => {
    const user = usersByEmail.get(payment.userId) || null;
          if (!user) return null;

          return {
            ...payment,
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              participantId: user.participantId || "-",
              phone: user.phone || "",
              department: normalizeDepartment(user.department),
              year: user.year || "",
              college: user.college || "",
              role: user.role || "User",
              accountStatus: getDisplayAccountStatus(user),
            },
          };
        })
        .filter(Boolean)
        .sort(
          (left, right) =>
            toTimestamp(right.updatedAt || right.createdAt) -
            toTimestamp(left.updatedAt || left.createdAt)
        )
    : [];

  const registrations = users.map((user) => {
    const userEmail = getUserEmail(user);
    const userKeys = [user.id ? `id:${user.id}` : null, userEmail ? `email:${userEmail}` : null].filter(
      Boolean
    );

    const group = [];
    const seenRegistrationIds = new Set();

    userKeys.forEach((key) => {
      (registrationGroups.get(key) || []).forEach((registration) => {
        if (seenRegistrationIds.has(registration.id)) return;
        seenRegistrationIds.add(registration.id);
        group.push(registration);
      });
    });

    const primaryRegistration = group.reduce(
      (current, registration) => pickPreferredRegistration(current, registration),
      null
    );

    const mergedAttendance = group.reduce(
      (attendance, registration) => ({
        day1: attendance.day1 || Boolean(registration?.attendance?.day1),
        day2: attendance.day2 || Boolean(registration?.attendance?.day2),
        day3: attendance.day3 || Boolean(registration?.attendance?.day3),
      }),
      normalizeAttendance({})
    );

    const fallbackPayment = bestPaymentByEmail.get(userEmail) || null;
    const selectedEvents =
      normalizeSelectedEvents(primaryRegistration?.selectedEvents).length > 0
        ? normalizeSelectedEvents(primaryRegistration?.selectedEvents)
        : normalizeSelectedEvents(fallbackPayment?.events);

    const registrationPayment = primaryRegistration?.payment || {};
    const rawPaymentStatus = canonicalPaymentStatus(
      registrationPayment.paymentStatus || primaryRegistration?.status || fallbackPayment?.status
    );
    const paymentAmount = Number(registrationPayment.amount || fallbackPayment?.amount || 0);
    const paymentStatus =
      Number.isFinite(paymentAmount) && paymentAmount > 0 ? rawPaymentStatus : "Pending";
    const transactionId =
      registrationPayment.transactionId ||
      registrationPayment.razorpayPaymentId ||
      fallbackPayment?.transactionId ||
      fallbackPayment?.razorpayPaymentId ||
      "N/A";

    return {
      _id: primaryRegistration?.id || `temp_${user.id}`,
      userId: user.id,
      userData: {
        ...user,
        participantId: user.participantId || "-",
        department: normalizeDepartment(user.department),
        accountStatus: getDisplayAccountStatus(user),
      },
      selectedEvents,
      attendance: mergedAttendance,
      payment: {
        amount: Number.isFinite(paymentAmount) ? paymentAmount : 0,
        paymentStatus,
        transactionId,
      },
      registeredOn:
        primaryRegistration?.registeredOn ||
        primaryRegistration?.createdAt ||
        user.createdAt ||
        null,
      accountStatus: getDisplayAccountStatus(user),
    };
  });

  const registeredRows = registrations.filter(
    (registration) =>
      registration.payment.paymentStatus === "Paid" && Number(registration.payment.amount || 0) > 0
  );
  const pendingRows = registrations.filter(
    (registration) =>
      registration.payment.paymentStatus === "Pending" &&
      Number(registration.payment.amount || 0) > 0
  );
  const failedRows = registrations.filter(
    (registration) =>
      registration.payment.paymentStatus === "Failed" &&
      Number(registration.payment.amount || 0) > 0
  );
  const revenueRows = registeredRows.filter((registration) =>
    isUserActiveAccount(registration.userData)
  );

  const stats = {
    totalUsers: users.length,
    activeNow: users.filter((user) => toTimestamp(user.lastLogin) >= Date.now() - 30 * 60 * 1000)
      .length,
    activeUsers: users.filter((user) => isUserActiveAccount(user)).length,
    registered: registeredRows.length,
    pendingPayment: pendingRows.length,
    paymentFailed: failedRows.length,
    totalRevenue: revenueRows.reduce(
      (sum, registration) => sum + Number(registration.payment.amount || 0),
      0
    ),
  };

  const snapshot = {
    stats,
    registrations,
    transactions: dedupedPayments,
    total: registrations.length,
  };

  if (includeAnalytics) {
    Object.assign(snapshot, buildAnalytics(registrations));
  }

  return snapshot;
};

const cacheFreshSnapshot = (cacheKey, snapshot, promise = null) => {
  const builtAt = Date.now();
  snapshotCache.set(cacheKey, {
    value: snapshot,
    expiresAt: builtAt + SNAPSHOT_TTL_MS,
    staleAt: builtAt + SNAPSHOT_STALE_TTL_MS,
    promise,
  });
};

const startSnapshotRefresh = (cacheKey, query, options = {}, previousValue = null) => {
  const existing = snapshotCache.get(cacheKey);
  if (existing?.promise) {
    return existing.promise;
  }

  const refreshPromise = buildDashboardSnapshotValue(query, options)
    .then((snapshot) => {
      cacheFreshSnapshot(cacheKey, snapshot, null);
      return snapshot;
    })
    .catch((error) => {
      if (previousValue) {
        snapshotCache.set(cacheKey, {
          value: previousValue,
          expiresAt: 0,
          staleAt: Date.now() + SNAPSHOT_STALE_TTL_MS,
          promise: null,
        });
      } else {
        snapshotCache.delete(cacheKey);
      }
      throw error;
    });

  snapshotCache.set(cacheKey, {
    value: previousValue,
    expiresAt: existing?.expiresAt || 0,
    staleAt: existing?.staleAt || 0,
    promise: refreshPromise,
  });

  return refreshPromise;
};

const buildDashboardSnapshot = async (query = {}, options = {}) => {
  const cacheKey = JSON.stringify({
    query: JSON.parse(normalizeQueryKey(query)),
    options: {
      includeAnalytics: options.includeAnalytics !== false,
      includeTransactions: options.includeTransactions !== false,
    },
  });
  const now = Date.now();
  const cached = snapshotCache.get(cacheKey);

  if (cached?.value && cached.expiresAt > now) {
    return cached.value;
  }

  if (cached?.value && cached.staleAt > now) {
    void startSnapshotRefresh(cacheKey, query, options, cached.value).catch((error) => {
      console.warn("[AdminDashboardSnapshot] Background refresh failed:", error?.message || error);
    });
    return cached.value;
  }

  if (cached?.promise) {
    return cached.promise;
  }

  return startSnapshotRefresh(cacheKey, query, options, cached?.value || null);
};

const invalidateDashboardSnapshotCache = () => {
  snapshotCache.clear();
  summaryCache.clear();
};

module.exports = {
  buildDashboardSummary,
  buildDashboardSnapshot,
  invalidateDashboardSnapshotCache,
  canonicalPaymentStatus,
  canonicalizeEventName,
  CONFERENCE_EVENT_NAMES,
  normalizeAttendance,
  normalizeDepartment,
  normalizeSelectedEvents,
  getDisplayAccountStatus,
  isNonAdminUser,
  isUserActiveAccount,
};
