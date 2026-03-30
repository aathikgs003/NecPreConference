describe("email configuration", () => {
  let sendMailMock;

  const loadEmailModule = () => {
    jest.resetModules();
    sendMailMock = jest.fn();

    jest.doMock("nodemailer", () => ({
      createTransport: jest.fn(() => ({
        sendMail: sendMailMock,
      })),
    }));

    jest.doMock("../service/paymentBillService", () => ({
      CONFERENCE_TITLE: "NEC Conference 2026",
      createPaymentBillArtifactsFromPaymentData: jest.fn(),
      getCollegeLogoBuffer: jest.fn(() => null),
    }));

    return require("../config/email");
  };

  afterEach(() => {
    delete process.env.EMAIL_ENABLED;
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASS;
    delete process.env.EMAIL_QUOTA_PAUSE_MS;
    delete process.env.EMAIL_PAUSE_ON_QUOTA_EXCEEDED;
    jest.resetModules();
    jest.clearAllMocks();
  });

  test("pauses outgoing emails after Gmail quota exhaustion is detected", async () => {
    process.env.EMAIL_ENABLED = "true";
    process.env.EMAIL_USER = "mailer@example.com";
    process.env.EMAIL_PASS = "secret";
    process.env.EMAIL_QUOTA_PAUSE_MS = "3600000";

    const email = loadEmailModule();
    sendMailMock.mockRejectedValueOnce(
      new Error("Data command failed: 550-5.4.5 Daily user sending limit exceeded.")
    );

    const firstAttempt = await email.sendWelcomeEmail({
      name: "Alice",
      email: "alice@example.com",
    });
    const secondAttempt = await email.sendLoginAlert({
      name: "Alice",
      email: "alice@example.com",
    });

    expect(firstAttempt).toBe(false);
    expect(secondAttempt).toBe(false);
    expect(sendMailMock).toHaveBeenCalledTimes(1);
  });

  test("skips all emails when EMAIL_ENABLED is false", async () => {
    process.env.EMAIL_USER = "mailer@example.com";
    process.env.EMAIL_PASS = "secret";
    process.env.EMAIL_ENABLED = "false";

    const email = loadEmailModule();
    const result = await email.sendPasswordResetEmail(
      {
        name: "Bob",
        email: "bob@example.com",
      },
      "https://example.com/reset-password?token=123"
    );

    expect(result).toBe(false);
    expect(sendMailMock).not.toHaveBeenCalled();
  });
});
