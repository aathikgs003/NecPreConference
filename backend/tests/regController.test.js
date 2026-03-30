const request = require('supertest');
const express = require('express');

jest.mock('../model/Registration', () => ({
  findAll: jest.fn(),
  create: jest.fn(),
}));

jest.mock('../model/User', () => ({
  findOne: jest.fn(),
}));

jest.mock('../model/paymentModel', () => ({
  paymentModel: {
    getLatestPaidPaymentByUser: jest.fn(),
  },
}));

jest.mock('../service/adminDashboardService', () => ({
  invalidateDashboardSnapshotCache: jest.fn(),
}));

jest.mock('../service/paidRegistrationConfirmationService', () => ({
  sendPaidRegistrationConfirmation: jest.fn().mockResolvedValue({ sent: true, skipped: false }),
}));

const Registration = require('../model/Registration');
const User = require('../model/User');
const { paymentModel } = require('../model/paymentModel');
const {
  sendPaidRegistrationConfirmation,
} = require('../service/paidRegistrationConfirmationService');
const regController = require('../controller/regController');

const app = express();
app.use(express.json());
app.post('/registration/register', regController.registerUser);

describe('regController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('should create a new paid registration when no prior registration exists', async () => {
    const userRecord = {
      id: 'user-1',
      email: 'alice@example.com',
      participantId: 'PID1001',
      registeredEvents: [],
      update: jest.fn().mockResolvedValue(true),
    };

    User.findOne.mockResolvedValue(userRecord);
    Registration.findAll.mockResolvedValue([]);
    Registration.create.mockResolvedValue({
      id: 'reg1',
      payment: {},
      update: jest.fn().mockResolvedValue(true),
    });
    paymentModel.getLatestPaidPaymentByUser.mockImplementation((lookupKey, cb) =>
      cb(null, { transactionId: 'txn-paid-1' })
    );

    const payload = {
      email: 'alice@example.com',
      name: 'Alice',
      paymentStatus: true,
      amount: 300,
      events: [{ name: 'AI Workshop' }],
    };

    const res = await request(app).post('/registration/register').send(payload);

    expect(res.status).toBe(200);
    expect(Registration.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        contactEmail: 'alice@example.com',
        selectedEvents: ['AI Workshop'],
        status: 'Paid',
        payment: expect.objectContaining({
          paymentStatus: 'Paid',
          transactionId: 'txn-paid-1',
          amount: 300,
        }),
      })
    );
    expect(userRecord.update).toHaveBeenCalledWith({
      registeredEvents: ['AI Workshop'],
    });
    expect(sendPaidRegistrationConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'alice@example.com',
        orderId: null,
        paymentId: 'txn-paid-1',
        transactionId: 'txn-paid-1',
        amount: 300,
        currency: 'INR',
        events: ['AI Workshop'],
      })
    );
    expect(res.body.registrationId).toBe('reg1');
    expect(res.body.confirmationEmailSent).toBe(true);
  });

  test('should update an existing pending registration and normalize event names', async () => {
    const existing = {
      id: 'reg2',
      selectedEvents: ['Legacy Event'],
      status: 'Pending',
      payment: { paymentStatus: 'Pending', amount: 0 },
      activityLog: [],
      save: jest.fn().mockResolvedValue(true),
    };

    const userRecord = {
      id: 'user-2',
      email: 'bob@example.com',
      registeredEvents: ['Legacy Event'],
      update: jest.fn().mockResolvedValue(true),
    };

    User.findOne.mockResolvedValue(userRecord);
    Registration.findAll.mockResolvedValue([existing]);

    const payload = {
      email: 'bob@example.com',
      paymentStatus: false,
      amount: 300,
      events: [{ title: 'Cloud Native' }],
    };

    const res = await request(app).post('/registration/register').send(payload);

    expect(res.status).toBe(200);
    expect(existing.selectedEvents).toEqual(['Cloud Native']);
    expect(existing.status).toBe('Pending');
    expect(existing.payment).toEqual(
      expect.objectContaining({
        paymentStatus: 'Pending',
        amount: 300,
      })
    );
    expect(existing.save).toHaveBeenCalled();
    expect(userRecord.update).toHaveBeenCalledWith({
      registeredEvents: ['Legacy Event', 'Cloud Native'],
    });
  });
});
