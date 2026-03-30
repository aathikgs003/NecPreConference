const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { connectDB } = require('./config/db');
const { getClientIpKey, getAuthRateLimitKey } = require('./service/requestIdentityService');
// ensure models and associations are registered
require('./model');

// migration to fix old payment table schemas
const { migratePaymentTables } = require('./scripts/migratePaymentTables');

// payment tables and scheduler (legacy raw queries)
const { paymentModel } = require('./model/paymentModel');

// application startup order:
// 1. load environment
// 2. connect to database
// 3. run migration/drops
// 4. initialize payment table(s)
// 5. start scheduler

const { startPaymentScheduler } = require('./service/paymentScheduler');
const { initializeParticipantIds } = require('./service/participantIdService');
const { initializeAccountStatuses } = require('./service/accountStatusService');

dotenv.config();

// begin database connection and continue setup once ready
connectDB().then(async () => {
  try {
    await initializeAccountStatuses();
  } catch (err) {
    console.error("Account status initialization failed:", err.message);
  }

  try {
    await initializeParticipantIds();
  } catch (err) {
    console.error("Participant ID initialization failed:", err.message);
  }

  migratePaymentTables(() => {
    // create new simplified payments table
    paymentModel.initializeTable();
    // scheduler may query this table, so start only after init
    startPaymentScheduler();
  });
});

// --- IMPORT ROUTES ---
const regRoutes = require("./routes/regRoutes");
const userRoutes = require("./routes/userRoutes");
const authRoutes = require("./routes/authRoutes");   // Login/Signup
const adminRoutes = require("./routes/adminRoutes"); // Admin Dashboard
const trackRoutes = require("./routes/trackRoutes");
const paymentRoutes = require("./routes/paymentRoutes");

const app = express();
app.set('trust proxy', 1);
app.use(cors({

    origin: 'http://localhost:5173',
    credentials: true
}));
app.use(express.json({
  limit: '200mb',
  verify: (req, res, buf) => {
    req.rawBody = buf?.length ? buf.toString('utf8') : '';
  },
})); 
app.use(express.urlencoded({ limit: '200mb', extended: true }));
app.use(helmet());

const createRateLimitHandler = (scope) => (req, res) => {
  const resetTimeMs = req.rateLimit?.resetTime
    ? new Date(req.rateLimit.resetTime).getTime()
    : 0;
  const retryAfterSeconds = resetTimeMs
    ? Math.max(1, Math.ceil((resetTimeMs - Date.now()) / 1000))
    : null;

  if (retryAfterSeconds) {
    res.setHeader("Retry-After", retryAfterSeconds);
  }

  return res.status(429).json({
    error: "Too many requests. Please wait a moment and try again.",
    code: "RATE_LIMITED",
    scope,
    retryAfterSeconds,
  });
};

const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, 
    limit: Number(process.env.GLOBAL_RATE_LIMIT_MAX || 15000), 
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: getClientIpKey,
    handler: createRateLimitHandler("global"),
    skip: (req) =>
      req.path === '/preconf/auth/login' ||
      req.path === '/preconf/auth/admin-login',
});
app.use(limiter); 

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT_MAX || 25),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: getAuthRateLimitKey,
  handler: createRateLimitHandler("auth"),
});

// stricter limiter for write endpoints (protect against bursts)
const strictPostLimiter = rateLimit({
  windowMs: 120 * 1000, // 2 minutes
  limit: Number(process.env.WRITE_RATE_LIMIT_MAX || 120),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: getClientIpKey,
  handler: createRateLimitHandler("writes"),
  skip: (req) =>
    ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
    req.path === '/webhook',
});

app.get("/preconf/hello", async(req, res) => {
    res.json("WELCOME TO NEC CONFERENCE");
});

// --- MOUNT ROUTES (This fixes the 404s) ---
// apply stricter limiter to registration and payment routes to protect write paths
app.use("/preconf/registration", strictPostLimiter, regRoutes);
app.use("/preconf/user", userRoutes);
app.use("/preconf/auth/login", authLimiter);
app.use("/preconf/auth/admin-login", authLimiter);
app.use("/preconf/auth", authRoutes);       // Fixes Login 404
app.use("/preconf/admin", adminRoutes); // Fixes Admin Dashboard 404
app.use("/preconf/track", trackRoutes); // Tracks user actions and notifications
app.use("/preconf/payment", strictPostLimiter, paymentRoutes); // Razorpay payment endpoints

const PORT = 7200;
// generic error handler (last middleware)
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err && err.stack ? err.stack : err);
  res.status(err?.status || 500).json({ error: err?.message || 'Internal server error' });
});
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
