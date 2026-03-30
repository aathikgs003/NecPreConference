const User = require('../model/User');
const Registration = require('../model/Registration');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');
const { assignParticipantIdToUser } = require('../service/participantIdService');
const {
  sendWelcomeEmail,
  sendLoginAlert,
  sendRegistrationReminderEmail,
  sendPasswordResetEmail,
} = require('../config/email');
const {
  findConfiguredAdminAccount,
  isAdminUser,
  normalizeAdminEmail,
} = require('../service/adminAccountService');

const secret = process.env.JWT_SECRET || 'NEC_CONFERENCE_SECRET_KEY_2025';
const passwordResetExpiry = process.env.PASSWORD_RESET_TOKEN_TTL || '30m';
const defaultFrontendAppUrl =
  process.env.FRONTEND_APP_URL || 'http://localhost:5173';

const buildPasswordResetSecret = (user) => `${secret}:${user.password}`;

const createPasswordResetToken = (user) =>
  jwt.sign(
    {
      id: user.id,
      email: user.email,
      purpose: 'password-reset',
    },
    buildPasswordResetSecret(user),
    { expiresIn: passwordResetExpiry }
  );

const buildPasswordResetUrl = (req, token) => {
  const origin = req.get('origin');
  let baseUrl = process.env.FRONTEND_APP_URL?.trim();

  if (!baseUrl && origin && /localhost|127\.0\.0\.1/i.test(origin)) {
    baseUrl = origin.trim();
  }

  baseUrl = (baseUrl || defaultFrontendAppUrl).replace(/\/+$/, '');
  const resetBase = baseUrl.includes('#')
    ? `${baseUrl}/reset-password`
    : `${baseUrl}/#/reset-password`;

  return `${resetBase}?token=${encodeURIComponent(token)}`;
};

const resolveUserFromPasswordResetToken = async (token) => {
  if (!token) {
    return { error: 'Reset token is required' };
  }

  const decoded = jwt.decode(token);
  if (!decoded?.id || decoded?.purpose !== 'password-reset') {
    return { error: 'Invalid or expired reset link' };
  }

  const user =
    typeof User.findByPk === 'function'
      ? await User.findByPk(decoded.id)
      : await User.findOne({ where: { id: decoded.id } });

  if (!user) {
    return { error: 'Invalid or expired reset link' };
  }

  try {
    jwt.verify(token, buildPasswordResetSecret(user));
    return { user };
  } catch (error) {
    return { error: 'Invalid or expired reset link' };
  }
};

const syncConfiguredAdminLogin = async ({ email, password, existingUser = null }) => {
  const normalizedEmail = normalizeAdminEmail(email);
  const configuredAdmin = findConfiguredAdminAccount(normalizedEmail, password);

  if (!configuredAdmin) {
    return null;
  }

  let adminUser = existingUser;
  if (!adminUser) {
    adminUser = await User.findOne({ where: { email: normalizedEmail } });
  }

  const storedPasswordMatches =
    adminUser?.password ? await bcrypt.compare(password, adminUser.password) : false;

  if (!adminUser) {
    const hashed = await bcrypt.hash(password, 12);
    adminUser = await User.create({
      name: configuredAdmin.name || 'Administrator',
      email: normalizedEmail,
      password: hashed,
      college: 'NEC',
      department: 'Admin',
      phone: '0000000000',
      year: 'NA',
      isAdmin: true,
      role: 'admin',
      lastLogin: new Date(),
      loginCount: 1,
    });

    return adminUser;
  }

  const updates = {
    isAdmin: true,
    role: 'admin',
    lastLogin: new Date(),
  };

  if (configuredAdmin?.name && !adminUser.name) {
    updates.name = configuredAdmin.name;
  }

  if (!storedPasswordMatches) {
    updates.password = await bcrypt.hash(password, 12);
  }

  await adminUser.update(updates);
  await adminUser.increment('loginCount');
  await adminUser.reload();

  return adminUser;
};

exports.signup = async (req, res) => {
  const { name, email, password, college, department, phone, year, role } = req.body;

  try {
    const existingUser = await User.findOne({ where: { email } });
    if (existingUser) return res.status(400).json({ message: 'User already exists' });

    const hashedPassword = await bcrypt.hash(password, 12);

    const result = await User.create({
      name,
      email,
      password: hashedPassword,
      college,
      department,
      phone,
      year,
      role,
    });
    await assignParticipantIdToUser(result);

    const token = jwt.sign({ email: result.email, id: result.id }, secret, { expiresIn: '1h' });

    sendWelcomeEmail(result).catch((err) => console.error('Email Error:', err.message));

    res.status(201).json({ result, token });
  } catch (error) {
    console.error('Signup Controller Error:', error);
    res.status(500).json({ message: 'Something went wrong during signup' });
  }
};

exports.login = async (req, res) => {
  const email = String(req.body?.email || '').trim();
  const password = String(req.body?.password || '');
  try {
    let existingUser = await User.findOne({ where: { email } });

    if (!existingUser) {
      existingUser = await syncConfiguredAdminLogin({ email, password });
    }

    if (!existingUser) return res.status(404).json({ message: 'User not found' });

    let isPasswordCorrect = await bcrypt.compare(password, existingUser.password);
    if (!isPasswordCorrect && isAdminUser(existingUser)) {
      const syncedAdminUser = await syncConfiguredAdminLogin({
        email: existingUser.email || email,
        password,
        existingUser,
      });

      if (syncedAdminUser) {
        existingUser = syncedAdminUser;
        isPasswordCorrect = true;
      }
    }

    if (!isPasswordCorrect) return res.status(400).json({ message: 'Invalid credentials' });

    if (!isAdminUser(existingUser)) {
      await existingUser.update({ lastLogin: new Date() });
      await existingUser.increment('loginCount');
      await existingUser.reload();
    }

    const token = jwt.sign({ email: existingUser.email, id: existingUser.id }, secret, {
      expiresIn: '1h',
    });

    sendLoginAlert(existingUser)
      .then((ok) => {
        if (!ok) console.warn('Login alert email not delivered for:', existingUser.email);
      })
      .catch((err) => console.error('Email Error:', err.message));

    res.status(200).json({ result: existingUser, token });
  } catch (error) {
    console.error('Login Controller Error:', error);
    res.status(500).json({ message: 'Something went wrong' });
  }
};

exports.forgotPassword = async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();

  if (!email) {
    return res.status(400).json({ message: 'Email is required' });
  }

  try {
    const existingUser = await User.findOne({ where: { email } });

    if (existingUser) {
      const resetToken = createPasswordResetToken(existingUser);
      const resetUrl = buildPasswordResetUrl(req, resetToken);

      sendPasswordResetEmail(existingUser, resetUrl).catch((err) =>
        console.error('Password Reset Email Error:', err.message)
      );
    }

    res.status(200).json({
      message: 'If an account exists for this email, a password reset link has been sent.',
    });
  } catch (error) {
    console.error('Forgot Password Error:', error);
    res.status(500).json({ message: 'Unable to process forgot password request' });
  }
};

exports.verifyResetToken = async (req, res) => {
  const token = String(req.body?.token || '').trim();

  try {
    const { user, error } = await resolveUserFromPasswordResetToken(token);

    if (error) {
      return res.status(400).json({ message: error });
    }

    res.status(200).json({
      message: 'Reset link is valid',
      email: user.email,
    });
  } catch (error) {
    console.error('Verify Reset Token Error:', error);
    res.status(500).json({ message: 'Unable to verify reset link' });
  }
};

exports.resetPassword = async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const password = String(req.body?.password || '');

  if (!token) {
    return res.status(400).json({ message: 'Reset token is required' });
  }

  if (!password || password.length < 6) {
    return res
      .status(400)
      .json({ message: 'Password must be at least 6 characters long' });
  }

  try {
    const { user, error } = await resolveUserFromPasswordResetToken(token);

    if (error) {
      return res.status(400).json({ message: error });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    await user.update({ password: hashedPassword });

    res.status(200).json({
      message: 'Password reset successful. Please log in with your new password.',
    });
  } catch (error) {
    console.error('Reset Password Error:', error);
    res.status(500).json({ message: 'Unable to reset password' });
  }
};

exports.logout = async (req, res) => {
  try {
    const { userId, email, name, cartEvents = [], cartAmount = 0 } = req.body;
    let userRow = null;
    if (userId) {
      userRow = await User.findOne({ where: { id: userId } });
    }
    if (!userRow && email) {
      userRow = await User.findOne({ where: { email } });
    }
    const participantId = userRow?.participantId || '-';

    const whereOr = [];
    if (userId) whereOr.push({ userId });
    if (email) whereOr.push({ contactEmail: email });

    if (whereOr.length > 0) {
      const regs = await Registration.findAll({
        where: { [Op.or]: whereOr },
        order: [['updatedAt', 'DESC']],
      });

      const pendingReg = (regs || []).find((reg) => {
        const paymentStatus = String(reg?.payment?.paymentStatus || '').toLowerCase();
        const hasEvents = Array.isArray(reg?.selectedEvents) && reg.selectedEvents.length > 0;
        const isPending = paymentStatus !== 'paid';
        return hasEvents && isPending;
      });

      if (pendingReg && email) {
        const mergedEvents = Array.from(
          new Set([
            ...(
              Array.isArray(pendingReg?.selectedEvents) ? pendingReg.selectedEvents : []
            )
              .map((e) => String(e).trim())
              .filter(Boolean),
            ...(Array.isArray(cartEvents)
              ? cartEvents.map((e) => String(e).trim()).filter(Boolean)
              : []),
          ])
        );
        const mergedAmount =
          Number(cartAmount || 0) > 0
            ? Number(cartAmount || 0)
            : Number(pendingReg?.payment?.amount || 0);

        if (mergedEvents.length > 0) {
          try {
            await pendingReg.update({
              selectedEvents: mergedEvents,
              payment: {
                ...(pendingReg.payment || {}),
                amount: mergedAmount,
                paymentStatus: 'Pending',
              },
              status: 'Pending',
            });
          } catch (syncErr) {
            console.warn('Pending registration sync failed on logout:', syncErr?.message || syncErr);
          }
        }

        const sent = await sendRegistrationReminderEmail(
          {
            name: name || 'Participant',
            email,
            participantId,
            userId,
          },
          pendingReg.id,
          {
            participantId,
            amount: mergedAmount,
            events: mergedEvents,
            email,
          }
        );
        if (!sent) {
          console.warn('Pending reminder email failed on logout for:', email);
        }
      } else if (email && Array.isArray(cartEvents) && cartEvents.length > 0) {
        const sent = await sendRegistrationReminderEmail(
          {
            name: name || 'Participant',
            email,
            participantId,
            userId,
          },
          'PENDING-CART',
          {
            participantId,
            amount: cartAmount || 0,
            events: cartEvents,
            email,
          }
        );
        if (!sent) {
          console.warn('Pending cart reminder email failed on logout for:', email);
        }
      }
    }

    res.status(200).json({ message: 'Logged out successfully' });
  } catch (error) {
    console.error('Logout Error:', error);
    res.status(500).json({ message: 'Logout failed' });
  }
};

exports.adminLogin = async (req, res) => {
  const email = normalizeAdminEmail(req.body?.email);
  const password = String(req.body?.password || '');
  try {
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    let adminUser = await User.findOne({ where: { email } });
    const storedPasswordMatches =
      adminUser?.password ? await bcrypt.compare(password, adminUser.password) : false;
    const storedAdminMatches = isAdminUser(adminUser) && storedPasswordMatches;
    const configuredAdmin = findConfiguredAdminAccount(email, password);

    if (!configuredAdmin && !storedAdminMatches) {
      return res.status(401).json({ message: 'Invalid admin credentials' });
    }

    if (configuredAdmin) {
      adminUser = await syncConfiguredAdminLogin({
        email,
        password,
        existingUser: adminUser,
      });
    } else if (adminUser) {
      await adminUser.update({
        isAdmin: true,
        role: 'admin',
        lastLogin: new Date(),
      });
      await adminUser.increment('loginCount');
      await adminUser.reload();
    }

    const token = jwt.sign({ email: adminUser.email, id: adminUser.id }, secret, {
      expiresIn: '8h',
    });
    res.status(200).json({ result: adminUser, token });
  } catch (err) {
    console.error('Admin Login Error:', err);
    res.status(500).json({ message: 'Admin login failed' });
  }
};
