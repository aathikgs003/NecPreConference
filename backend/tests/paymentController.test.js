const request = require('supertest');
const express = require('express');

jest.mock('../model/paymentModel', () => ({
  paymentModel: {
    getPendingPayment: jest.fn(),
    createPayment: jest.fn(),
    getPaymentByOrderId: jest.fn(),
    updatePaymentStatusIfCurrent: jest.fn(),
  },
}));

jest.mock('../model/User', () => ({
  findOne: jest.fn(),
}));

jest.mock('../model/Registration', () => ({
  findOne: jest.fn(),
  create: jest.fn(),
}));

jest.mock('../config/email', () => ({
  sendFailedPaymentEmail: jest.fn().mockResolvedValue(true),
  sendEventBookConfirmationEmail: jest.fn().mockResolvedValue(true),
}));

jest.mock('../service/razorpayService', () => ({
  createOrder: jest.fn(),
  verifyPaymentSignature: jest.fn(),
}));

jest.mock('../service/adminDashboardService', () => ({
  invalidateDashboardSnapshotCache: jest.fn(),
}));

const paymentController = require('../controller/paymentController');
const { paymentModel } = require('../model/paymentModel');
const User = require('../model/User');
const Registration = require('../model/Registration');
const {
  sendEventBookConfirmationEmail,
} = require('../config/email');
const razorpayService = require('../service/razorpayService');

const app = express();
app.use(express.json());
app.post('/payment/create-order', paymentController.createOrder);
app.post('/payment/verify', paymentController.verify);

describe('paymentController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('POST /payment/create-order returns 400 when amount is missing and no pending order exists', async () => {
    paymentModel.getPendingPayment.mockImplementation((userId, cb) => cb(null, null));

    const res = await request(app).post('/payment/create-order').send({ userId: 'alice@example.com' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Amount is required/i);
  });

  test('POST /payment/create-order creates a new 300 order for an allowed pass amount', async () => {
    paymentModel.getPendingPayment.mockImplementation((userId, cb) => cb(null, null));
    paymentModel.createPayment.mockImplementation((data, cb) => cb(null, { insertId: 1 }));
    razorpayService.createOrder.mockResolvedValue({
      success: true,
      order: { id: 'order_123', amount: 30000, currency: 'INR' },
    });
    User.findOne.mockResolvedValue({ id: 'user-1', email: 'alice@example.com' });
    Registration.findOne.mockResolvedValue(null);
    Registration.create.mockResolvedValue({ id: 'reg-1' });

    const res = await request(app)
      .post('/payment/create-order')
      .send({
        userId: 'alice@example.com',
        amount: 300,
        events: [{ name: 'AI Workshop' }],
      });

    expect(res.status).toBe(200);
    expect(res.body.orderId).toBe('order_123');
    expect(paymentModel.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'alice@example.com',
        amount: 300,
        events: [{ name: 'AI Workshop' }],
      }),
      expect.any(Function)
    );
  });

  test('POST /payment/create-order rejects the removed 500 pass amount', async () => {
    paymentModel.getPendingPayment.mockImplementation((userId, cb) => cb(null, null));

    const res = await request(app)
      .post('/payment/create-order')
      .send({
        userId: 'alice@example.com',
        amount: 500,
        events: [{ name: 'AI Workshop' }],
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/300 or 1500/i);
  });

  test('POST /payment/verify returns 400 when signature is invalid', async () => {
    razorpayService.verifyPaymentSignature.mockReturnValue({ valid: false, error: 'bad_signature' });

    const res = await request(app)
      .post('/payment/verify')
      .send({
        razorpayOrderId: 'order_bad',
        razorpayPaymentId: 'pay_bad',
        razorpaySignature: 'sig_bad',
      });

    expect(res.status).toBe(400);
    expect(res.body.verified).toBe(false);
  });

  test('POST /payment/verify sends confirmation email with user, event, and payment details after paid status', async () => {
    const registrationRow = {
      id: 'reg-200',
      selectedEvents: ['AI Workshop'],
      payment: { amount: 300, paymentStatus: 'Pending' },
      activityLog: [],
      update: jest.fn().mockResolvedValue(true),
    };

    razorpayService.verifyPaymentSignature.mockReturnValue({ valid: true });
    paymentModel.updatePaymentStatusIfCurrent.mockImplementation(
      (orderId, nextStatus, currentStatus, paymentId, transactionId, cb) =>
        cb(null, { affectedRows: 1 })
    );
    paymentModel.getPaymentByOrderId.mockImplementation((orderId, cb) =>
      cb(null, {
        userId: 'alice@example.com',
        events: JSON.stringify(['AI Workshop']),
        amount: 300,
        currency: 'INR',
        updatedAt: '2026-03-18T10:00:00.000Z',
      })
    );
    User.findOne.mockResolvedValue({
      id: 'user-1',
      name: 'Alice',
      email: 'alice@example.com',
      participantId: 'PID1001',
      phone: '9876543210',
      department: 'CSE',
      year: 'IV',
      college: 'NEC',
      role: 'student',
    });
    Registration.findOne.mockResolvedValue(registrationRow);

    const res = await request(app)
      .post('/payment/verify')
      .send({
        razorpayOrderId: 'order_paid',
        razorpayPaymentId: 'pay_paid',
        razorpaySignature: 'sig_paid',
        upiId: 'alice@upi',
      });

    expect(res.status).toBe(200);
    expect(res.body.verified).toBe(true);
    expect(paymentModel.updatePaymentStatusIfCurrent).toHaveBeenCalledWith(
      'order_paid',
      'Paid',
      'Pending',
      'pay_paid',
      'pay_paid',
      expect.any(Function)
    );
    expect(sendEventBookConfirmationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Alice',
        email: 'alice@example.com',
        participantId: 'PID1001',
        phone: '9876543210',
        department: 'CSE',
        year: 'IV',
        college: 'NEC',
        role: 'student',
        events: ['AI Workshop'],
      }),
      'pay_paid',
      300,
      expect.objectContaining({
        registrationId: 'reg-200',
        orderId: 'order_paid',
        paymentId: 'pay_paid',
        upiId: 'alice@upi',
        currency: 'INR',
        paymentStatus: 'Paid',
      })
    );
  });
});
