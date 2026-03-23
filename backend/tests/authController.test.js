const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

jest.mock('../model/User', () => ({
  findOne: jest.fn(),
  findByPk: jest.fn(),
  create: jest.fn(),
}));

jest.mock('../model/Registration', () => ({
  findAll: jest.fn(),
}));

jest.mock('../service/participantIdService', () => ({
  assignParticipantIdToUser: jest.fn(),
}));

jest.mock('../config/email', () => ({
  sendWelcomeEmail: jest.fn().mockResolvedValue(true),
  sendLoginAlert: jest.fn().mockResolvedValue(true),
  sendRegistrationReminderEmail: jest.fn().mockResolvedValue(true),
  sendPasswordResetEmail: jest.fn().mockResolvedValue(true),
}));

const User = require('../model/User');
const {
  sendPasswordResetEmail,
} = require('../config/email');
const authController = require('../controller/authController');

const secret = process.env.JWT_SECRET || 'NEC_CONFERENCE_SECRET_KEY_2025';

const app = express();
app.use(express.json());
app.post('/auth/forgot-password', authController.forgotPassword);
app.post('/auth/verify-reset-token', authController.verifyResetToken);
app.post('/auth/reset-password', authController.resetPassword);

const createResetToken = (user) =>
  jwt.sign(
    {
      id: user.id,
      email: user.email,
      purpose: 'password-reset',
    },
    `${secret}:${user.password}`,
    { expiresIn: '30m' }
  );

describe('authController password reset flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('sends a password reset email for an existing user', async () => {
    User.findOne.mockResolvedValue({
      id: 'user-1',
      name: 'Alicia',
      email: 'alicia@example.com',
      password: 'stored-password-hash',
    });

    const res = await request(app)
      .post('/auth/forgot-password')
      .set('origin', 'http://localhost:5173')
      .send({ email: 'alicia@example.com' });

    expect(res.status).toBe(200);
    expect(sendPasswordResetEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'alicia@example.com' }),
      expect.stringContaining('http://localhost:5173/#/reset-password?token=')
    );
  });

  test('verifies a valid reset token', async () => {
    const user = {
      id: 'user-2',
      email: 'bob@example.com',
      password: 'existing-password-hash',
    };
    const token = createResetToken(user);

    User.findByPk.mockResolvedValue(user);

    const res = await request(app)
      .post('/auth/verify-reset-token')
      .send({ token });

    expect(res.status).toBe(200);
    expect(res.body.email).toBe('bob@example.com');
  });

  test('resets the password for a valid token', async () => {
    const user = {
      id: 'user-3',
      email: 'carol@example.com',
      password: 'old-password-hash',
      update: jest.fn().mockResolvedValue(true),
    };
    const token = createResetToken(user);

    User.findByPk.mockResolvedValue(user);

    const res = await request(app)
      .post('/auth/reset-password')
      .send({ token, password: 'newpassword123' });

    expect(res.status).toBe(200);
    expect(user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        password: expect.any(String),
      })
    );
    expect(user.update.mock.calls[0][0].password).not.toBe('newpassword123');
  });

  test('rejects an invalid reset token', async () => {
    User.findByPk.mockResolvedValue(null);

    const res = await request(app)
      .post('/auth/verify-reset-token')
      .send({ token: 'invalid-token' });

    expect(res.status).toBe(400);
  });
});
