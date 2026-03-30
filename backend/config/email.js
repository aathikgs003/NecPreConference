const nodemailer = require("nodemailer");
const {
  CONFERENCE_TITLE,
  createPaymentBillArtifactsFromPaymentData,
  getCollegeLogoBuffer,
} = require("../service/paymentBillService");
require("dotenv").config();

const transporter = nodemailer.createTransport({
  service: "Gmail",
  pool: true,
  maxConnections: Number(process.env.EMAIL_POOL_CONNECTIONS || 5),
  maxMessages: Number(process.env.EMAIL_POOL_MESSAGES || 100),
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

const TRUE_ENV_VALUES = new Set(["1", "true", "yes", "on"]);
const FALSE_ENV_VALUES = new Set(["0", "false", "no", "off"]);
const EMAIL_NOTICE_INTERVAL_MS = 5 * 60 * 1000;
const EMAIL_QUOTA_PATTERN = /daily user sending limit exceeded|5\.4\.5/i;
const EMAIL_CATEGORY_DISABLE_ENV = Object.freeze({
  welcome: "EMAIL_DISABLE_WELCOME",
  login_alert: "EMAIL_DISABLE_LOGIN_ALERT",
  password_reset: "EMAIL_DISABLE_PASSWORD_RESET",
  payment_confirmation: "EMAIL_DISABLE_PAYMENT_CONFIRMATION",
  cart_change: "EMAIL_DISABLE_CART_CHANGE",
  registration_reminder: "EMAIL_DISABLE_REGISTRATION_REMINDER",
  failed_payment: "EMAIL_DISABLE_FAILED_PAYMENT",
  admin_notification: "EMAIL_DISABLE_ADMIN_NOTIFICATION",
  generic: "EMAIL_DISABLE_GENERIC_EMAIL",
});

let emailPauseUntil = 0;
let emailPauseReason = "";
const emailNoticeState = new Map();

const readBooleanEnv = (name, defaultValue) => {
  const rawValue = process.env[name];
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return defaultValue;
  }

  const normalized = String(rawValue).trim().toLowerCase();
  if (TRUE_ENV_VALUES.has(normalized)) return true;
  if (FALSE_ENV_VALUES.has(normalized)) return false;
  return defaultValue;
};

const getConfiguredEmailPauseMs = () =>
  Math.max(Number(process.env.EMAIL_QUOTA_PAUSE_MS || 12 * 60 * 60 * 1000), 60 * 1000);

const logEmailNotice = (
  key,
  message,
  level = "warn",
  intervalMs = EMAIL_NOTICE_INTERVAL_MS
) => {
  const now = Date.now();
  const lastLoggedAt = emailNoticeState.get(key) || 0;
  if (now - lastLoggedAt < intervalMs) return;

  emailNoticeState.set(key, now);
  const logger =
    typeof console[level] === "function" ? console[level].bind(console) : console.warn.bind(console);
  logger(message);
};

const isEmailSendingEnabled = () => readBooleanEnv("EMAIL_ENABLED", false);

const isEmailCategoryEnabled = (category) => {
  const envName = EMAIL_CATEGORY_DISABLE_ENV[category];
  return envName ? !readBooleanEnv(envName, false) : true;
};

const isEmailQuotaExceededError = (error) =>
  EMAIL_QUOTA_PATTERN.test(String(error?.message || error || ""));

const isEmailPaused = () => Date.now() < emailPauseUntil;

const pauseEmailSending = (error, failureLabel) => {
  if (!readBooleanEnv("EMAIL_PAUSE_ON_QUOTA_EXCEEDED", true)) return;

  const pauseMs = getConfiguredEmailPauseMs();
  emailPauseUntil = Math.max(emailPauseUntil, Date.now() + pauseMs);
  emailPauseReason = String(error?.message || error || "quota_exceeded");

  logEmailNotice(
    `email_pause:${failureLabel}`,
    `[Email] Pausing outgoing emails for ${Math.ceil(
      pauseMs / 60000
    )} minute(s) after ${failureLabel}: ${emailPauseReason}`,
    "warn",
    60 * 1000
  );
};

const shouldSkipEmail = ({ category, to, failureLabel }) => {
  if (!to) return true;

  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    logEmailNotice(
      "email_config_missing",
      "[Email] EMAIL_USER or EMAIL_PASS is not configured. Skipping outgoing emails."
    );
    return true;
  }

  if (!isEmailSendingEnabled()) {
    logEmailNotice(
      "email_globally_disabled",
      "[Email] EMAIL_ENABLED=false. Skipping outgoing emails."
    );
    return true;
  }

  if (!isEmailCategoryEnabled(category)) {
    logEmailNotice(
      `email_category_disabled:${category}`,
      `[Email] ${category} emails disabled via environment flag.`
    );
    return true;
  }

  if (isEmailPaused()) {
    const remainingMinutes = Math.max(1, Math.ceil((emailPauseUntil - Date.now()) / 60000));
    logEmailNotice(
      `email_paused:${category}`,
      `[Email] Skipping ${failureLabel} because outgoing emails are paused for ${remainingMinutes} more minute(s). Last failure: ${emailPauseReason}`
    );
    return true;
  }

  return false;
};

const sendMailWithPolicy = async ({
  category = "generic",
  mailOptions,
  failureLabel,
  successMessage = "",
}) => {
  if (shouldSkipEmail({ category, to: mailOptions?.to, failureLabel })) {
    return false;
  }

  try {
    await transporter.sendMail(mailOptions);
    if (successMessage) {
      console.log(successMessage);
    }
    return true;
  } catch (error) {
    if (isEmailQuotaExceededError(error)) {
      pauseEmailSending(error, failureLabel);
    }
    console.error(`${failureLabel}:`, error?.message || error);
    return false;
  }
};

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const formatDateTime = (date) => {
  if (!date) return "-";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return escapeHtml(date);
  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
};

const normalizeEventNames = (events) => {
  if (!Array.isArray(events)) return [];
  return events
    .map((ev) => (typeof ev === "string" ? ev : ev?.name || ev?.title || ev?.id || ""))
    .map((name) => String(name).trim())
    .filter(Boolean);
};

const wrapEmail = ({ title, intro, content, footerNote }) => `
  <div style="font-family:Arial,Helvetica,sans-serif;background:#f6f7fb;padding:24px;color:#111827;">
    <div style="max-width:700px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
      <div style="background:#4c1d95;color:#ffffff;padding:18px 22px;">
        <h2 style="margin:0;font-size:20px;">${escapeHtml(title)}</h2>
      </div>
      <div style="padding:22px;">
        <p style="margin:0 0 14px 0;line-height:1.6;">${intro}</p>
        ${content}
      </div>
      <div style="padding:16px 22px;background:#f9fafb;border-top:1px solid #e5e7eb;color:#6b7280;font-size:12px;line-height:1.6;">
        ${
          footerNote ||
          "NEC Conference 2026 | This is an automated email. Please do not share your account credentials."
        }
      </div>
    </div>
  </div>
`;

const makeKeyValueRows = (items) =>
  items
    .map(
      ([k, v]) => `
        <tr>
          <td style="padding:8px 10px;border:1px solid #e5e7eb;background:#f9fafb;font-weight:600;width:220px;">${escapeHtml(k)}</td>
          <td style="padding:8px 10px;border:1px solid #e5e7eb;">${escapeHtml(v)}</td>
        </tr>
      `
    )
    .join("");

const sendWelcomeEmail = async (userData) => {
  const participantName = userData?.name || "Participant";
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: userData?.email,
    subject: "Registration Successful | NEC Conference 2026",
    html: wrapEmail({
      title: "Welcome to NEC Conference 2026",
      intro: `Dear <strong>${escapeHtml(participantName)}</strong>, your account has been created successfully.`,
      content: `
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:14px 0;">
          ${makeKeyValueRows([
            ["Participant Name", participantName],
            ["Email", userData?.email || "-"],
            ["Department", userData?.department || "-"],
            ["Role", userData?.role || "Participant"],
            ["Registered On", formatDateTime(new Date())],
          ])}
        </table>
        <p style="margin:12px 0 0 0;line-height:1.6;">You can now log in, choose tracks, and complete your registration payment.</p>
      `,
    }),
  };

  return sendMailWithPolicy({
    category: "welcome",
    mailOptions,
    failureLabel: "Welcome Email Failed",
    successMessage: `Welcome email sent to: ${userData?.email}`,
  });
};

const sendLoginAlert = async (userData) => {
  const participantName = userData?.name || "Participant";
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: userData?.email,
    subject: "Login Alert | NEC Conference 2026",
    html: wrapEmail({
      title: "Login Notification",
      intro: `Dear <strong>${escapeHtml(participantName)}</strong>, a login was detected on your NEC Conference account.`,
      content: `
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:14px 0;">
          ${makeKeyValueRows([
            ["Participant Name", participantName],
            ["Email", userData?.email || "-"],
            ["Login Time", formatDateTime(new Date())],
          ])}
        </table>
        <p style="margin:12px 0 0 0;line-height:1.6;">If this was not you, please reset your password immediately and contact support.</p>
      `,
    }),
  };

  return sendMailWithPolicy({
    category: "login_alert",
    mailOptions,
    failureLabel: "Login Alert Failed",
  });
};

const sendPasswordResetEmail = async (userData, resetUrl) => {
  const participantName = userData?.name || "Participant";
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: userData?.email,
    subject: "Reset Your Password | NEC Conference 2026",
    html: wrapEmail({
      title: "Password Reset Request",
      intro: `Dear <strong>${escapeHtml(participantName)}</strong>, we received a request to reset your NEC Conference password.`,
      content: `
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:14px 0;">
          ${makeKeyValueRows([
            ["Participant Name", participantName],
            ["Email", userData?.email || "-"],
            ["Requested At", formatDateTime(new Date())],
            ["Link Valid For", "30 minutes"],
          ])}
        </table>
        <div style="margin:18px 0;text-align:center;">
          <a
            href="${escapeHtml(resetUrl)}"
            style="display:inline-block;padding:12px 22px;background:#7c3aed;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;"
          >
            Reset Password
          </a>
        </div>
        <p style="margin:12px 0 0 0;line-height:1.6;">If the button does not work, copy and paste this link into your browser:</p>
        <p style="margin:8px 0 0 0;line-height:1.6;word-break:break-all;">
          <a href="${escapeHtml(resetUrl)}">${escapeHtml(resetUrl)}</a>
        </p>
        <p style="margin:14px 0 0 0;line-height:1.6;">If you did not request this change, you can safely ignore this email.</p>
      `,
    }),
  };

  return sendMailWithPolicy({
    category: "password_reset",
    mailOptions,
    failureLabel: "Password Reset Email Failed",
  });
};

const sendEventBookConfirmationEmail = async (userData, transactionId, amount, billData = {}) => {
  try {
    const requestedRecipient = userData?.email || billData?.email || null;
    if (
      shouldSkipEmail({
        category: "payment_confirmation",
        to: requestedRecipient,
        failureLabel: "Payment Email Failed",
      })
    ) {
      return false;
    }

    const billArtifacts = await createPaymentBillArtifactsFromPaymentData({
      userData,
      transactionId,
      amount,
      billData,
    });

    const bill = billArtifacts.bill;
    const participantName = bill?.participant?.name || "Participant";
    const participantEmail = bill?.participant?.email || "-";
    const registeredEvents = normalizeEventNames(bill?.events);

    if (!participantEmail || participantEmail === "-") {
      console.warn("Payment Email Skipped: participant email missing");
      return false;
    }

    const logoBuffer = getCollegeLogoBuffer();
    const logoAttachmentCid = "nec-preconference-logo@paymentbill";
    const qrAttachmentCid = "payment-bill-qr@necpreconference";
    const attachments = [];

    if (logoBuffer) {
      attachments.push({
        filename: "nec-logo.png",
        content: logoBuffer,
        cid: logoAttachmentCid,
        contentType: "image/png",
      });
    }

    if (billArtifacts?.qrPngBuffer) {
      attachments.push({
        filename: `nec-registration-${bill?.participant?.participantId || "participant"}.png`,
        content: billArtifacts.qrPngBuffer,
        cid: qrAttachmentCid,
        contentType: "image/png",
      });
    }

    if (billArtifacts?.pdfBuffer) {
      attachments.push({
        filename: billArtifacts.fileName,
        content: billArtifacts.pdfBuffer,
        contentType: "application/pdf",
      });
    }

    const mailOptions = {
      from: process.env.EMAIL_USER,
      to: participantEmail,
      subject: `PAYMENT BILL (PID) | ${CONFERENCE_TITLE}`,
      attachments,
      html: wrapEmail({
        title: `${CONFERENCE_TITLE} Payment Bill`,
        intro: `Dear <strong>${escapeHtml(participantName)}</strong>, your payment was successful. Your branded payment bill is attached as a PDF below, along with the venue verification QR code.`,
        content: `
          <div style="display:flex;align-items:center;gap:16px;margin:0 0 18px 0;padding:16px;border:1px solid #dbeafe;background:#eff6ff;border-radius:12px;">
            ${
              logoBuffer
                ? `<img src="cid:${logoAttachmentCid}" alt="NEC Logo" style="width:68px;height:68px;object-fit:contain;background:#ffffff;border-radius:10px;padding:6px;border:1px solid #cbd5e1;" />`
                : ""
            }
            <div>
              <div style="font-size:18px;font-weight:700;color:#0f172a;">${escapeHtml(CONFERENCE_TITLE)}</div>
              <div style="font-size:13px;color:#334155;margin-top:4px;">Official payment bill attached as PDF</div>
            </div>
          </div>

          <div style="font-weight:600;margin:0 0 8px 0;">Participant Details</div>
          <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px 0;">
            ${makeKeyValueRows([
              ["Registration ID", bill?.payment?.registrationId || "-"],
              ["Participant ID", bill?.participant?.participantId || "-"],
              ["Participant Name", participantName],
              ["Email", participantEmail],
              ["Phone", bill?.participant?.phone || "-"],
              ["Department", bill?.participant?.department || "-"],
              ["Year", bill?.participant?.year || "-"],
              ["College / Organization", bill?.participant?.college || "-"],
              ["Role", bill?.participant?.role || "Participant"],
            ])}
          </table>

          <div style="font-weight:600;margin:0 0 8px 0;">Payment Details</div>
          <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 16px 0;">
            ${makeKeyValueRows([
              ["Payment Status", bill?.payment?.status || "Paid"],
              ["Payment Amount", `${bill?.payment?.currency || "INR"} ${Number(bill?.payment?.amount || 0).toFixed(2)}`],
              ["Order ID", bill?.payment?.orderId || "-"],
              ["Payment ID", bill?.payment?.paymentId || "-"],
              ["Transaction ID", bill?.payment?.transactionId || "-"],
              ["UPI ID", bill?.payment?.upiId || "-"],
              ["Payment Time", formatDateTime(bill?.payment?.paymentDate || new Date())],
            ])}
          </table>
          
          <div style="margin-top:16px;">
            <div style="font-weight:600;margin-bottom:8px;">Events Registered</div>
            <ul style="margin:0;padding-left:18px;line-height:1.7;">
              ${
                registeredEvents.length
                  ? registeredEvents.map((ev) => `<li>${escapeHtml(ev)}</li>`).join("")
                  : "<li>-</li>"
              }
            </ul>
          </div>

          ${
            billArtifacts?.qrPngBuffer
              ? `
          <div style="margin-top:20px;padding:16px;background:#f8fafc;border-radius:12px;border:1px solid #e2e8f0;text-align:center;">
            <div style="font-weight:600;margin-bottom:12px;font-size:14px;color:#0f172a;">Venue Verification QR</div>
            <img src="cid:${qrAttachmentCid}" alt="Registration QR Code" style="width:200px;height:200px;border:2px solid #cbd5e1;border-radius:8px;background:#ffffff;padding:6px;" />
            <p style="margin:12px 0 0 0;font-size:12px;color:#6b7280;">This same QR is also included in the attached bill PDF.</p>
          </div>
          `
              : ""
          }

          <p style="margin:16px 0 0 0;line-height:1.6;">Please carry the attached PDF bill for verification at the venue.</p>
        `,
        footerNote: `${CONFERENCE_TITLE} | Attached: official payment bill PDF. Please do not share your account credentials.`,
      }),
    };

    return sendMailWithPolicy({
      category: "payment_confirmation",
      mailOptions,
      failureLabel: "Payment Email Failed",
      successMessage: `Payment confirmation email sent to: ${participantEmail}`,
    });
  } catch (error) {
    console.error("Payment Email Failed:", error?.message || error);
    return false;
  }
};

const sendCartChangeEmail = async (userData, action, item) => {
  const participantName = userData?.name || "Participant";
  const actionText = action === "cart_add" ? "Added to Cart" : "Removed from Cart";
  const eventName =
    typeof item === "string"
      ? item
      : item?.name || item?.title || item?.eventName || item?.eventId || "Selected Event";
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: userData?.email,
    subject: `${actionText} | NEC Conference 2026`,
    html: wrapEmail({
      title: "Cart Update Notification",
      intro: `Dear <strong>${escapeHtml(participantName)}</strong>, your conference cart has been updated.`,
      content: `
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:14px 0;">
          ${makeKeyValueRows([
            ["Participant Name", participantName],
            ["Email", userData?.email || "-"],
            ["Action", actionText],
            ["Event", eventName],
            ["Updated At", formatDateTime(new Date())],
          ])}
        </table>
      `,
    }),
  };

  return sendMailWithPolicy({
    category: "cart_change",
    mailOptions,
    failureLabel: "Cart Change Email Failed",
  });
};

const sendRegistrationReminderEmail = async (userData, registrationId, details = {}) => {
  const participantName = userData?.name || "Participant";
  const participantEmail = userData?.email || details?.email || "-";
  const participantId = details?.participantId || userData?.participantId || userData?.userId || "-";
  const amount = details?.amount ?? "-";
  const events = normalizeEventNames(details?.events);
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: participantEmail,
    subject: "Payment Reminder | NEC Conference 2026",
    html: wrapEmail({
      title: "Pending Payment Reminder",
      intro: `Dear <strong>${escapeHtml(participantName)}</strong>, your registration is pending because payment has not been completed.`,
      content: `
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:14px 0;">
          ${makeKeyValueRows([
            ["Registration ID", registrationId || "-"],
            ["Participant ID", participantId],
            ["Participant Name", participantName],
            ["Email", participantEmail],
            ["Payment Status", "Pending"],
            ["Amount Due (INR)", amount],
          ])}
        </table>
        <div style="margin-top:12px;">
          <div style="font-weight:600;margin-bottom:8px;">Selected Events</div>
          <ul style="margin:0;padding-left:18px;line-height:1.7;">
            ${events.length ? events.map((ev) => `<li>${escapeHtml(ev)}</li>`).join("") : "<li>-</li>"}
          </ul>
        </div>
        <p style="margin-top:14px;line-height:1.6;">Please complete payment at the earliest to confirm your participation.</p>
      `,
    }),
  };

  return sendMailWithPolicy({
    category: "registration_reminder",
    mailOptions,
    failureLabel: "Registration Reminder Failed",
  });
};

const sendFailedPaymentEmail = async (userData, details) => {
  const participantName = userData?.name || "Participant";
  const participantEmail = userData?.email || "-";
  const orderId = details?.razorpayOrderId || "-";
  const paymentId = details?.razorpayPaymentId || "-";
  const reason = details?.reason || "Payment cancelled or failed";
  const amount = details?.amount ?? "-";
  const events = normalizeEventNames(details?.events);
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: userData?.email,
    subject: "Payment Failed | NEC Conference 2026",
    html: wrapEmail({
      title: "Payment Failure Notification",
      intro: `Dear <strong>${escapeHtml(participantName)}</strong>, your payment attempt could not be completed.`,
      content: `
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:14px 0;">
          ${makeKeyValueRows([
            ["Participant Name", participantName],
            ["Email", participantEmail],
            ["Payment Status", "Failed"],
            ["Amount (INR)", amount],
            ["Order ID", orderId],
            ["Payment ID", paymentId],
            ["Reason", reason],
            ["Time", formatDateTime(new Date())],
          ])}
        </table>
        <div style="margin-top:12px;">
          <div style="font-weight:600;margin-bottom:8px;">Selected Events</div>
          <ul style="margin:0;padding-left:18px;line-height:1.7;">
            ${events.length ? events.map((ev) => `<li>${escapeHtml(ev)}</li>`).join("") : "<li>-</li>"}
          </ul>
        </div>
        <p style="margin-top:12px;">Please try again or contact support for assistance.</p>
      `,
    }),
  };

  return sendMailWithPolicy({
    category: "failed_payment",
    mailOptions,
    failureLabel: "Failed Payment Email Failed",
  });
};

const sendAdminNotification = async (log) => {
  const admin = process.env.ADMIN_EMAIL || process.env.EMAIL_USER;
  if (!admin) return;
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: admin,
    subject: `NEC Action: ${log.action}`,
    html: wrapEmail({
      title: `Action Recorded: ${log.action}`,
      intro: "A new tracked action has been recorded.",
      content: `
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:14px 0;">
          ${makeKeyValueRows([
            ["Action", log.action || "-"],
            ["User", log.email || log.user || "unknown"],
            ["Time", formatDateTime(log.createdAt || new Date())],
          ])}
        </table>
        <pre style="background:#f3f4f6;padding:12px;border-radius:8px;border:1px solid #e5e7eb;overflow:auto;">${escapeHtml(
          JSON.stringify(log.details || log.meta || {}, null, 2)
        )}</pre>
      `,
    }),
  };

  return sendMailWithPolicy({
    category: "admin_notification",
    mailOptions,
    failureLabel: "Admin Notification Failed",
  });
};

const sendEmail = async (to, subject, html, attachments = []) => {
  if (!to) return false;
  const mailOptions = {
    from: process.env.EMAIL_USER,
    to,
    subject,
    html,
    attachments,
  };

  return sendMailWithPolicy({
    category: "generic",
    mailOptions,
    failureLabel: "Generic sendEmail failed",
  });
};

module.exports = {
  sendWelcomeEmail,
  sendLoginAlert,
  sendPasswordResetEmail,
  sendEventBookConfirmationEmail,
  sendCartChangeEmail,
  sendRegistrationReminderEmail,
  sendFailedPaymentEmail,
  sendAdminNotification,
  sendEmail,
};
