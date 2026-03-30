jest.mock("../model/User", () => ({
  findAll: jest.fn(),
}));

jest.mock("../model/Registration", () => ({
  findAll: jest.fn(),
}));

jest.mock("../model/paymentModel", () => ({
  paymentModel: {
    getDashboardPayments: jest.fn(),
    getAllPayments: jest.fn(),
  },
}));

jest.mock("../service/accountStatusService", () => ({
  normalizeAccountStatus: (value) =>
    String(value || "").trim().toLowerCase() === "inactive" ? "inactive" : "active",
}));

const User = require("../model/User");
const Registration = require("../model/Registration");
const { paymentModel } = require("../model/paymentModel");
const {
  buildDashboardSummary,
  buildDashboardSnapshot,
  invalidateDashboardSnapshotCache,
  CONFERENCE_EVENT_NAMES,
  normalizeAttendance,
} = require("../service/adminDashboardService");

describe("adminDashboardService", () => {
  afterEach(() => {
    jest.clearAllMocks();
    invalidateDashboardSnapshotCache();
  });

  test("normalizeAttendance parses persisted JSON strings", () => {
    expect(normalizeAttendance('{"day1":true,"day3":true}')).toEqual({
      day1: true,
      day2: false,
      day3: true,
    });

    expect(normalizeAttendance("not-json")).toEqual({
      day1: false,
      day2: false,
      day3: false,
    });
  });

  test("buildDashboardSnapshot keeps attendance marked after reload", async () => {
    User.findAll.mockResolvedValue([
      {
        id: "user-1",
        name: "Alicia Raj",
        email: "alicia@example.com",
        participantId: "PID1001",
        phone: "9876543210",
        department: "CSE",
        year: "III",
        college: "National Engineering College",
        role: "Student",
        isAdmin: false,
        accountStatus: "active",
        createdAt: "2026-03-18T08:00:00.000Z",
        lastLogin: "2026-03-18T08:15:00.000Z",
      },
    ]);

    Registration.findAll.mockResolvedValue([
      {
        id: "reg-1",
        userId: "user-1",
        contactEmail: "alicia@example.com",
        selectedEvents: '["AI Workshop"]',
        status: "Paid",
        payment: {
          amount: 300,
          paymentStatus: "Paid",
          transactionId: "pay_123",
        },
        attendance: '{"day1":true,"day2":false,"day3":true}',
        registeredOn: "2026-03-18T08:30:00.000Z",
        createdAt: "2026-03-18T08:30:00.000Z",
        updatedAt: "2026-03-18T08:45:00.000Z",
      },
    ]);

    paymentModel.getDashboardPayments.mockImplementation((callback) => callback(null, []));

    const snapshot = await buildDashboardSnapshot({});

    expect(snapshot.registrations).toHaveLength(1);
    expect(snapshot.registrations[0].attendance).toEqual({
      day1: true,
      day2: false,
      day3: true,
    });
  });

  test("buildDashboardSnapshot analytics include only active users and fold event aliases", async () => {
    User.findAll.mockResolvedValue([
      {
        id: "user-1",
        name: "Meena Civil",
        email: "meena@example.com",
        participantId: "PID2001",
        phone: "9000000001",
        department: "Civil",
        year: "IV",
        college: "National Engineering College",
        role: "Student",
        isAdmin: false,
        accountStatus: "active",
        createdAt: "2026-03-18T08:00:00.000Z",
        lastLogin: "2026-03-18T08:15:00.000Z",
      },
      {
        id: "user-2",
        name: "Ravi Inactive",
        email: "ravi@example.com",
        participantId: "PID2002",
        phone: "9000000002",
        department: "CSE",
        year: "III",
        college: "National Engineering College",
        role: "Student",
        isAdmin: false,
        accountStatus: "inactive",
        createdAt: "2026-03-18T08:00:00.000Z",
        lastLogin: "2026-03-18T08:15:00.000Z",
      },
    ]);

    Registration.findAll.mockResolvedValue([
      {
        id: "reg-1",
        userId: "user-1",
        contactEmail: "meena@example.com",
        selectedEvents: [
          "Code and Connect with Arduino and ESP32",
          "Quantum Computing: Concepts & Applications",
        ],
        status: "Paid",
        payment: {
          amount: 600,
          paymentStatus: "Paid",
          transactionId: "pay_2001",
        },
        attendance: {},
        registeredOn: "2026-03-18T08:30:00.000Z",
        createdAt: "2026-03-18T08:30:00.000Z",
        updatedAt: "2026-03-18T08:45:00.000Z",
      },
      {
        id: "reg-2",
        userId: "user-2",
        contactEmail: "ravi@example.com",
        selectedEvents: ["Predictive Analytics Using Machine Learning in IoT"],
        status: "Paid",
        payment: {
          amount: 300,
          paymentStatus: "Paid",
          transactionId: "pay_2002",
        },
        attendance: {},
        registeredOn: "2026-03-18T08:30:00.000Z",
        createdAt: "2026-03-18T08:30:00.000Z",
        updatedAt: "2026-03-18T08:45:00.000Z",
      },
    ]);

    paymentModel.getDashboardPayments.mockImplementation((callback) => callback(null, []));

    const snapshot = await buildDashboardSnapshot({});

    expect(Object.keys(snapshot.eventAnalytics)).toHaveLength(CONFERENCE_EVENT_NAMES.length);
    expect(snapshot.departmentAnalytics).toEqual({
      CIVIL: {
        total: 1,
        paid: 1,
        pending: 0,
        failed: 0,
        totalRevenue: 600,
      },
    });
    expect(snapshot.eventAnalytics["Embedded Systems using Arduino & ESP32"]).toEqual({
      total: 1,
      paid: 1,
      pending: 0,
      revenue: 300,
    });
    expect(
      snapshot.eventAnalytics[
        "Quantum Computing: From Qubits to Contemporary Applications (Virtual session)"
      ]
    ).toEqual({
      total: 1,
      paid: 1,
      pending: 0,
      revenue: 300,
    });
    expect(snapshot.eventAnalytics["Predictive Analytics Using Machine Learning in IoT"]).toEqual({
      total: 0,
      paid: 0,
      pending: 0,
      revenue: 0,
    });
  });

  test("buildDashboardSnapshot can skip analytics and transactions for the lighter dashboard endpoint", async () => {
    User.findAll.mockResolvedValue([
      {
        id: "user-1",
        name: "Arun Kumar",
        email: "arun@example.com",
        participantId: "PID3001",
        phone: "9000000011",
        department: "IT",
        year: "III",
        college: "National Engineering College",
        role: "Student",
        isAdmin: false,
        accountStatus: "active",
        createdAt: "2026-03-18T08:00:00.000Z",
        lastLogin: "2026-03-18T08:15:00.000Z",
      },
    ]);

    Registration.findAll.mockResolvedValue([
      {
        id: "reg-1",
        userId: "user-1",
        contactEmail: "arun@example.com",
        selectedEvents: ["Predictive Analytics Using Machine Learning in IoT"],
        status: "Pending",
        payment: {
          amount: 300,
          paymentStatus: "Pending",
        },
        attendance: {},
        registeredOn: "2026-03-18T08:30:00.000Z",
        createdAt: "2026-03-18T08:30:00.000Z",
        updatedAt: "2026-03-18T08:45:00.000Z",
      },
    ]);

    paymentModel.getDashboardPayments.mockImplementation((callback) => callback(null, []));

    const snapshot = await buildDashboardSnapshot(
      {},
      { includeAnalytics: false, includeTransactions: false }
    );

    expect(snapshot.transactions).toEqual([]);
    expect(snapshot.departmentAnalytics).toBeUndefined();
    expect(snapshot.eventAnalytics).toBeUndefined();
    expect(snapshot.registrations).toHaveLength(1);
  });

  test("buildDashboardSummary returns fast stats without building the full dashboard payload", async () => {
    User.findAll.mockResolvedValue([
      {
        id: "user-1",
        email: "paid@example.com",
        role: "Student",
        isAdmin: false,
        accountStatus: "active",
        lastLogin: new Date().toISOString(),
      },
      {
        id: "user-2",
        email: "pending@example.com",
        role: "Student",
        isAdmin: false,
        accountStatus: "inactive",
        lastLogin: "2026-03-18T08:15:00.000Z",
      },
    ]);

    Registration.findAll.mockResolvedValue([
      {
        id: "reg-1",
        userId: "user-1",
        contactEmail: "paid@example.com",
        status: "Paid",
        payment: {
          amount: 300,
          paymentStatus: "Paid",
        },
        createdAt: "2026-03-18T08:30:00.000Z",
        updatedAt: "2026-03-18T08:45:00.000Z",
      },
      {
        id: "reg-2",
        userId: "user-2",
        contactEmail: "pending@example.com",
        status: "Pending",
        payment: {
          amount: 300,
          paymentStatus: "Pending",
        },
        createdAt: "2026-03-18T08:30:00.000Z",
        updatedAt: "2026-03-18T08:45:00.000Z",
      },
    ]);

    paymentModel.getDashboardPayments.mockImplementation((callback) => callback(null, []));

    const summary = await buildDashboardSummary({});

    expect(summary).toEqual({
      stats: {
        totalUsers: 2,
        activeNow: 1,
        activeUsers: 1,
        registered: 1,
        pendingPayment: 1,
        paymentFailed: 0,
        totalRevenue: 300,
      },
      total: 2,
    });
  });
});
