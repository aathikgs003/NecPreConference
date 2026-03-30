jest.mock("../model/paymentModel", () => ({
  paymentModel: {
    getPendingPaymentsOlderThan: jest.fn(),
    updatePaymentStatus: jest.fn(),
  },
}));

jest.mock("../service/razorpayService", () => ({
  isPaymentCaptured: jest.fn(),
}));

const { paymentModel } = require("../model/paymentModel");
const { isPaymentCaptured } = require("../service/razorpayService");
const { checkPendingPayments } = require("../service/paymentScheduler");

describe("paymentScheduler", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("checkPendingPayments skips pending rows that do not yet have a payment id", async () => {
    paymentModel.getPendingPaymentsOlderThan.mockImplementation((minutes, callback) =>
      callback(null, [
        {
          razorpayOrderId: "order_missing_payment_id",
          razorpayPaymentId: null,
          status: "Pending",
        },
      ])
    );

    await checkPendingPayments();

    expect(isPaymentCaptured).not.toHaveBeenCalled();
    expect(paymentModel.updatePaymentStatus).not.toHaveBeenCalled();
  });

  test("checkPendingPayments skips placeholder payment ids", async () => {
    paymentModel.getPendingPaymentsOlderThan.mockImplementation((minutes, callback) =>
      callback(null, [
        {
          razorpayOrderId: "order_placeholder_payment_id",
          razorpayPaymentId: " null ",
          status: "Pending",
        },
      ])
    );

    await checkPendingPayments();

    expect(isPaymentCaptured).not.toHaveBeenCalled();
    expect(paymentModel.updatePaymentStatus).not.toHaveBeenCalled();
  });
});
