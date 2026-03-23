const express = require('express');
const router = express.Router();

const {
  login,
  signup,
  logout,
  adminLogin,
  forgotPassword,
  verifyResetToken,
  resetPassword,
} = require('../controller/authController');

// Matches /conference/auth/login & /signup
router.post('/login', login);
router.post('/signup', signup);
router.post('/forgot-password', forgotPassword);
router.post('/verify-reset-token', verifyResetToken);
router.post('/reset-password', resetPassword);
router.post('/logout', logout);
router.post('/admin-login', adminLogin);

module.exports = router;
