jest.mock("../model/User", () => ({
  findByPk: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock("../model/Registration", () => ({
  findAll: jest.fn(),
}));

jest.mock("../model/paymentModel", () => ({
  paymentModel: {
    getPaymentsByUserId: jest.fn(),
  },
}));

jest.mock("../service/adminDashboardService", () => ({
  canonicalPaymentStatus: (value) => {
    const normalized = String(value || "").trim().toLowerCase();
    if (normalized === "paid" || normalized === "captured" || value === true) return "Paid";
    if (normalized === "failed") return "Failed";
    return "Pending";
  },
  normalizeAttendance: (attendance = {}) => {
    let source = attendance;
    if (typeof source === "string") {
      try {
        source = JSON.parse(source);
      } catch {
        source = {};
      }
    }

    return {
      day1: Boolean(source?.day1),
      day2: Boolean(source?.day2),
      day3: Boolean(source?.day3),
    };
  },
  normalizeDepartment: (value) => {
    const department = String(value || "").trim();
    return !department || department.toLowerCase() === "unknown" ? "Industry" : department;
  },
  normalizeSelectedEvents: (value) => {
    let events = value;
    if (typeof events === "string") {
      try {
        events = JSON.parse(events);
      } catch {
        events = [events];
      }
    }

    if (!Array.isArray(events)) {
      events = events ? [events] : [];
    }

    return Array.from(
      new Set(
        events
          .map((event) =>
            typeof event === "string" ? event : event?.name || event?.title || event?.id || ""
          )
          .map((name) => String(name || "").trim())
          .filter(Boolean)
      )
    );
  },
  getDisplayAccountStatus: (user) =>
    String(user?.accountStatus || "").trim().toLowerCase() === "inactive" ? "inactive" : "active",
}));

const User = require("../model/User");
const Registration = require("../model/Registration");
const { paymentModel } = require("../model/paymentModel");
const { buildUserProfileSnapshot } = require("../service/userProfileService");

describe("userProfileService", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test("builds a deduped profile snapshot with attendance and Industry fallback", async () => {
    User.findByPk.mockResolvedValue({
      id: "user-1",
      name: "Alicia Raj",
      email: "alicia@example.com",
      participantId: "PID1001",
      phone: "9876543210",
      college: "National Engineering College",
      department: null,
      role: "Student",
      accountStatus: "active",
      lastLogin: "2026-03-17T09:00:00.000Z",
      registeredEvents: ["AI Workshop"],
    });

    Registration.findAll.mockResolvedValue([
      {
        id: "reg-paid",
        userId: "user-1",
        contactEmail: "alicia@example.com",
        selectedEvents: ["AI Workshop"],
        payment: {
          amount: 300,
          paymentStatus: "Paid",
          transactionId: "pay_123",
          date: "2026-03-17T10:05:00.000Z",
        },
        attendance: { day1: true },
        registeredOn: "2026-03-17T10:00:00.000Z",
        updatedAt: "2026-03-17T10:05:00.000Z",
      },
      {
        id: "reg-pending",
        userId: "user-1",
        contactEmail: "alicia@example.com",
        selectedEvents: ["Robotics Bootcamp"],
        payment: {
          amount: 300,
          paymentStatus: "Pending",
        },
        attendance: { day2: true },
        registeredOn: "2026-03-17T11:00:00.000Z",
        updatedAt: "2026-03-17T11:10:00.000Z",
      },
    ]);

    paymentModel.getPaymentsByUserId.mockImplementation((email, callback) => {
      callback(null, [
        {
          id: 11,
          userId: email,
          events: JSON.stringify(["AI Workshop"]),
          amount: 300,
          currency: "INR",
          razorpayOrderId: "order_123",
          razorpayPaymentId: "pay_123",
          status: "Paid",
          transactionId: "pay_123",
          createdAt: "2026-03-17T10:01:00.000Z",
          updatedAt: "2026-03-17T10:02:00.000Z",
        },
      ]);
    });

    const snapshot = await buildUserProfileSnapshot({
      userId: "user-1",
      email: "alicia@example.com",
    });

    expect(snapshot.profile).toMatchObject({
      participantId: "PID1001",
      department: "Industry",
      accountStatus: "active",
    });
    expect(snapshot.profile.attendance).toEqual({
      day1: true,
      day2: true,
      day3: false,
    });
    expect(snapshot.summary).toMatchObject({
      totalHistory: 2,
      paidHistory: 1,
      pendingHistory: 1,
      totalSpent: 300,
    });
    expect(snapshot.history).toHaveLength(2);
    expect(snapshot.history[0]).toMatchObject({
      status: "Pending",
      amount: 300,
      billEligible: false,
    });
    expect(snapshot.history[1]).toMatchObject({
      status: "Paid",
      amount: 300,
      billEligible: true,
      orderId: "order_123",
      paymentId: "pay_123",
      transactionId: "pay_123",
      attendance: {
        day1: true,
        day2: false,
        day3: false,
      },
    });
  });

  test("parses stringified registration payment and attendance fields from raw rows", async () => {
    User.findByPk.mockResolvedValue({
      id: "user-2",
      name: "Ram",
      email: "2312071@nec.edu.in",
      participantId: "PID000002",
      phone: "8220342326",
      college: "NEC",
      department: "CSE",
      role: "student",
      accountStatus: "active",
      lastLogin: "2026-03-19T17:08:00.000Z",
    });

    Registration.findAll.mockResolvedValue([
      {
        id: "reg-ram-1",
        userId: "user-2",
        contactEmail: "2312071@nec.edu.in",
        selectedEvents: '["Embedded Systems using Arduino & ESP32"]',
        payment: '{"amount":300,"paymentStatus":"Paid","transactionId":"pay_ram_1","date":"2026-03-19T16:30:00.000Z"}',
        attendance: '{"day1":true,"day2":false,"day3":true}',
        registeredOn: "2026-03-19T16:00:00.000Z",
        updatedAt: "2026-03-19T16:35:00.000Z",
      },
    ]);

    paymentModel.getPaymentsByUserId.mockImplementation((email, callback) => {
      callback(null, []);
    });

    const snapshot = await buildUserProfileSnapshot({
      userId: "user-2",
      email: "2312071@nec.edu.in",
    });

    expect(snapshot.profile.attendance).toEqual({
      day1: true,
      day2: false,
      day3: true,
    });
    expect(snapshot.summary).toMatchObject({
      totalHistory: 1,
      paidHistory: 1,
      pendingHistory: 0,
      totalSpent: 300,
    });
    expect(snapshot.history[0]).toMatchObject({
      status: "Paid",
      amount: 300,
      attendance: {
        day1: true,
        day2: false,
        day3: true,
      },
    });
  });

  test("keeps manually corrected paid registrations bill-eligible even when amount details are missing", async () => {
    User.findByPk.mockResolvedValue({
      id: "user-3",
      name: "Manual Fix User",
      email: "manual.fix@example.com",
      participantId: "PID000003",
      phone: "9000000000",
      college: "NEC",
      department: "ECE",
      role: "student",
      accountStatus: "active",
      lastLogin: "2026-03-24T12:00:00.000Z",
    });

    Registration.findAll.mockResolvedValue([
      {
        id: "reg-manual-paid",
        userId: "user-3",
        contactEmail: "manual.fix@example.com",
        selectedEvents: ["Power Electronics Workshop"],
        status: "Paid",
        payment: {
          paymentStatus: "Pending",
          amount: 0,
        },
        attendance: { day1: true },
        registeredOn: "2026-03-24T11:00:00.000Z",
        updatedAt: "2026-03-24T12:05:00.000Z",
      },
    ]);

    paymentModel.getPaymentsByUserId.mockImplementation((email, callback) => {
      callback(null, []);
    });

    const snapshot = await buildUserProfileSnapshot({
      userId: "user-3",
      email: "manual.fix@example.com",
    });

    expect(snapshot.summary).toMatchObject({
      totalHistory: 1,
      paidHistory: 1,
      pendingHistory: 0,
      failedHistory: 0,
      totalSpent: 0,
    });
    expect(snapshot.history[0]).toMatchObject({
      status: "Paid",
      amount: 0,
      billEligible: true,
      events: ["Power Electronics Workshop"],
      attendance: {
        day1: true,
        day2: false,
        day3: false,
      },
    });
  });
});
