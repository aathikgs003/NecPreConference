const request = require('supertest');
const express = require('express');

jest.mock('../model/paymentModel', () => ({
  paymentModel: {
    getPendingPayment: jest.fn(),
    createPayment: jest.fn(),
    getPaymentByOrderId: jest.fn(),
    updatePaymentStatusIfCurrent: jest.fn(),
    updatePaymentStatusIfCurrentIn: jest.fn(),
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
}));

jest.mock('../service/paidRegistrationConfirmationService', () => ({
  sendPaidRegistrationConfirmation: jest.fn().mockResolvedValue({ sent: true, skipped: false }),
}));

jest.mock('../service/backgroundTaskService', () => ({
  runInBackground: jest.fn((label, task) => Promise.resolve().then(task)),
}));

jest.mock('../service/razorpayService', () => ({
  createOrder: jest.fn(),
  fetchPaymentFromRazorpay: jest.fn(),
  verifyPaymentSignature: jest.fn(),
  verifyWebhookSignature: jest.fn(),
}));

jest.mock('../service/adminDashboardService', () => ({
  invalidateDashboardSnapshotCache: jest.fn(),
}));

const paymentController = require('../controller/paymentController');
const { paymentModel } = require('../model/paymentModel');
const User = require('../model/User');
const Registration = require('../model/Registration');
const {
  sendPaidRegistrationConfirmation,
} = require('../service/paidRegistrationConfirmationService');
const razorpayService = require('../service/razorpayService');

const app = express();
app.use(express.json());
app.post('/payment/create-order', paymentController.createOrder);
app.post('/payment/verify', paymentController.verify);
app.post('/payment/reconcile', paymentController.reconcile);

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

  test('POST /payment/verify dispatches the paid confirmation email flow after paid status', async () => {
    const registrationRow = {
      id: 'reg-200',
      selectedEvents: ['AI Workshop'],
      payment: { amount: 300, paymentStatus: 'Pending' },
      activityLog: [],
      update: jest.fn().mockResolvedValue(true),
    };

    razorpayService.verifyPaymentSignature.mockReturnValue({ valid: true });
    paymentModel.updatePaymentStatusIfCurrentIn.mockImplementation(
      (orderId, nextStatus, currentStatuses, paymentId, transactionId, cb) =>
        cb(null, { affectedRows: 1 })
    );
    paymentModel.getPaymentByOrderId
      .mockImplementationOnce((orderId, cb) =>
        cb(null, {
          userId: 'alice@example.com',
          events: JSON.stringify(['AI Workshop']),
          amount: 300,
          currency: 'INR',
          status: 'Pending',
          updatedAt: '2026-03-18T10:00:00.000Z',
        })
      )
      .mockImplementationOnce((orderId, cb) =>
        cb(null, {
          userId: 'alice@example.com',
          events: JSON.stringify(['AI Workshop']),
          amount: 300,
          currency: 'INR',
          status: 'Paid',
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
    expect(paymentModel.updatePaymentStatusIfCurrentIn).toHaveBeenCalledWith(
      'order_paid',
      'Paid',
      ['Pending', 'Failed'],
      'pay_paid',
      'pay_paid',
      expect.any(Function)
    );
    expect(sendPaidRegistrationConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        registration: registrationRow,
        user: expect.objectContaining({
          name: 'Alice',
          email: 'alice@example.com',
          participantId: 'PID1001',
        }),
        email: 'alice@example.com',
        orderId: 'order_paid',
        paymentId: 'pay_paid',
        transactionId: 'pay_paid',
        amount: 300,
        currency: 'INR',
        upiId: 'alice@upi',
        events: ['AI Workshop'],
      })
    );
  });

  test('POST /payment/reconcile recovers a captured Razorpay payment as paid', async () => {
    paymentModel.getPaymentByOrderId
      .mockImplementationOnce((orderId, cb) =>
        cb(null, {
          userId: 'alice@example.com',
          events: JSON.stringify(['AI Workshop']),
          amount: 300,
          currency: 'INR',
          status: 'Pending',
          updatedAt: '2026-03-18T10:00:00.000Z',
        })
      )
      .mockImplementationOnce((orderId, cb) =>
        cb(null, {
          userId: 'alice@example.com',
          events: JSON.stringify(['AI Workshop']),
          amount: 300,
          currency: 'INR',
          status: 'Pending',
          updatedAt: '2026-03-18T10:00:00.000Z',
        })
      )
      .mockImplementationOnce((orderId, cb) =>
        cb(null, {
          userId: 'alice@example.com',
          events: JSON.stringify(['AI Workshop']),
          amount: 300,
          currency: 'INR',
          status: 'Paid',
          updatedAt: '2026-03-18T10:00:00.000Z',
        })
      );
    paymentModel.updatePaymentStatusIfCurrentIn.mockImplementation(
      (orderId, nextStatus, currentStatuses, paymentId, transactionId, cb) =>
        cb(null, { affectedRows: 1 })
    );
    razorpayService.fetchPaymentFromRazorpay.mockResolvedValue({
      success: true,
      payment: {
        id: 'pay_reconcile',
        order_id: 'order_reconcile',
        status: 'captured',
        amount: 30000,
        currency: 'INR',
      },
    });

    const res = await request(app)
      .post('/payment/reconcile')
      .send({
        razorpayOrderId: 'order_reconcile',
        razorpayPaymentId: 'pay_reconcile',
      });

    expect(res.status).toBe(200);
    expect(res.body.reconciled).toBe(true);
    expect(res.body.status).toBe('Paid');
    expect(paymentModel.updatePaymentStatusIfCurrentIn).toHaveBeenCalledWith(
      'order_reconcile',
      'Paid',
      ['Pending', 'Failed'],
      'pay_reconcile',
      'pay_reconcile',
      expect.any(Function)
    );
  });
});
