const express = require('express');
const router = express.Router();
const authAdmin = require('../middleware/authAdmin');

// Destructure ALL exported functions
const { 
    getAllRegistrations, 
    getDashboardSummary,
    updateAccountStatus,
    markAttendance, 
    markAttendanceBulk,
    getActiveUsers,
    getDepartmentAnalytics,
    getEventAnalytics,
    getAllEvents,
    sendPendingPaymentReminders,
    exportLogsToExcel,
    getLogs,
    exportRegistrationsToExcel,
    verifyQrScan
} = require('../controller/adminController');

router.use(authAdmin);

// Define Routes

// 1. Main Data
router.get('/dashboard-summary', getDashboardSummary);
router.get('/registrations', getAllRegistrations);
router.patch('/account-status', updateAccountStatus);

// 2. Attendance
router.post('/attendance', markAttendance);
router.post('/attendance/bulk', markAttendanceBulk); // accept array of updates

// 3. Analytics & Charts
router.get('/active-users', getActiveUsers);
router.get('/analytics/department', getDepartmentAnalytics);
router.get('/analytics/events', getEventAnalytics);
router.get('/events/all', getAllEvents);

// 4. Emails
router.post('/send-payment-reminders', sendPendingPaymentReminders);

// 5. Exports / Logs
router.get('/logs', getLogs);
router.get('/registrations/export-logs', exportLogsToExcel);
router.get('/registrations/export', exportRegistrationsToExcel);

// 6. QR Verification
router.post('/qr/verify', verifyQrScan);

module.exports = router;
