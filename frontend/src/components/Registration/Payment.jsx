import { useLocation, useNavigate } from "react-router-dom";
import { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import axios from "axios";
import { Loader } from "lucide-react";
import { useConference } from "../../context/ConferenceContext";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "https://nec.edu.in/preconf";
const PENDING_PAYMENT_STORAGE_KEY = "pendingConferencePayment";

const getAuthToken = () =>
  sessionStorage.getItem("token") || localStorage.getItem("token") || "";

const readPendingPayment = () => {
  try {
    const storedValue = sessionStorage.getItem(PENDING_PAYMENT_STORAGE_KEY);
    return storedValue ? JSON.parse(storedValue) : null;
  } catch (error) {
    console.warn("[Payment] Failed to read pending payment payload:", error);
    return null;
  }
};

const writePendingPayment = (payload) => {
  if (!payload) {
    sessionStorage.removeItem(PENDING_PAYMENT_STORAGE_KEY);
    return;
  }

  sessionStorage.setItem(PENDING_PAYMENT_STORAGE_KEY, JSON.stringify(payload));
};

const buildPaymentPayload = (payload, userFallback = null) => {
  if (!payload) return null;

  const mergedUserData = {
    ...(userFallback || {}),
    ...(payload.userData || {}),
  };
  const amount = Number(payload.amount);

  if (!mergedUserData?.email || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  return {
    userData: {
      ...mergedUserData,
      name: mergedUserData.name || "Participant",
      role: mergedUserData.role || "Participant",
    },
    amount,
    events: Array.isArray(payload.events) ? payload.events.filter(Boolean) : [],
    source: payload.source || "registration",
    autoStart: Boolean(payload.autoStart),
  };
};

const buildCartPaymentPayload = (user, cart, totalPrice) => {
  if (!user?.email || !Array.isArray(cart) || cart.length === 0) {
    return null;
  }

  const amount = Number(totalPrice);
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  return {
    userData: {
      ...user,
      name: user.name || "Participant",
      role: user.role || "Participant",
    },
    amount,
    events: cart.filter(Boolean),
    source: "cart",
    autoStart: true,
  };
};

const getPaymentErrorMessage = (error, fallbackMessage) => {
  const status = Number(error?.response?.status || 0);
  const apiMessage = error?.response?.data?.error || error?.response?.data?.message;

  if (status === 429) {
    return apiMessage || "Too many requests were sent in a short time. Please wait a few seconds and try payment again.";
  }

  return apiMessage || error?.message || fallbackMessage;
};

const sleep = (ms) =>
  new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });

const loadRazorpayScript = () =>
  new Promise((resolve, reject) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const existingScript = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(true), { once: true });
      existingScript.addEventListener("error", () => reject(false), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => reject(false);
    document.body.appendChild(script);
  });

const Payment = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { clearCart, user, cart, totalPrice } = useConference();

  const [paymentData, setPaymentData] = useState(() =>
    buildPaymentPayload(location.state) || buildPaymentPayload(readPendingPayment())
  );
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [modalMessage, setModalMessage] = useState("");
  const autoLaunchTriggeredRef = useRef(false);
  const initiatePaymentRef = useRef(null);
  const paymentAttemptLockRef = useRef(false);

  useEffect(() => {
    const routePayload = buildPaymentPayload(location.state, user);
    if (routePayload) {
      writePendingPayment(routePayload);
      setPaymentData(routePayload);
      return;
    }

    const storedPayload = buildPaymentPayload(readPendingPayment(), user);
    if (storedPayload) {
      setPaymentData(storedPayload);
      return;
    }

    const cartPayload = buildCartPaymentPayload(user, cart, totalPrice);
    if (cartPayload) {
      writePendingPayment(cartPayload);
      setPaymentData(cartPayload);
      return;
    }

    writePendingPayment(null);

    if (user?.email) {
      navigate("/checkout", { replace: true });
      return;
    }

    navigate("/login", { replace: true });
  }, [location.state, user, cart, totalPrice, navigate]);

  const userData = paymentData?.userData || {};
  const amount = Number(paymentData?.amount || 0);
  const events = Array.isArray(paymentData?.events) ? paymentData.events : [];
  const shouldClearCartOnSuccess = paymentData?.source === "cart";

  const markPaymentFailed = async (orderId, paymentId = null, reason = "cancelled_by_user") => {
    if (!orderId) return;
    try {
      await axios.post(
        `${API_BASE_URL}/payment/failure`,
        {
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
          error: reason,
        },
        {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${getAuthToken()}`,
          },
        }
      );
    } catch (e) {
      console.warn("[Payment] Failed to mark payment as Failed:", e?.message || e);
    }
  };

  const reconcilePayment = async (orderId, paymentId, options = {}) => {
    const {
      attempts = 4,
      delayMs = 2500,
    } = options;

    let lastKnownStatus = "Pending";

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const { data } = await axios.post(
          `${API_BASE_URL}/payment/reconcile`,
          {
            razorpayOrderId: orderId,
            razorpayPaymentId: paymentId,
          },
          {
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${getAuthToken()}`,
            },
            timeout: 15000,
          }
        );

        const normalizedStatus = String(data?.status || "").trim() || "Pending";
        lastKnownStatus = normalizedStatus;

        if (normalizedStatus === "Paid") {
          return { recovered: true, status: "Paid" };
        }

        if (normalizedStatus === "Failed") {
          return { recovered: false, status: "Failed" };
        }
      } catch (recoveryError) {
        console.warn("[Payment] Reconciliation attempt failed:", recoveryError?.message || recoveryError);
      }

      if (attempt < attempts - 1) {
        await sleep(delayMs);
      }
    }

    return {
      recovered: false,
      status: lastKnownStatus,
    };
  };

  const handleRegistration = async (paymentDetails = {}) => {
    try {
      const eventNames = Array.isArray(events)
        ? events
            .map((ev) => (typeof ev === "string" ? ev : ev?.name || ev?.title || ev?.id || ""))
            .filter(Boolean)
        : [];

      const payload = {
        ...userData,
        email: userData?.email,
        paymentStatus: true,
        amount,
        transactionId: paymentDetails.transactionId || null,
        razorpayOrderId: paymentDetails.razorpayOrderId || null,
        razorpayPaymentId: paymentDetails.razorpayPaymentId || null,
        paymentDate: new Date().toISOString(),
        registrationDate: new Date().toISOString(),
        events: eventNames,
      };

      try {
        await axios.post(`${API_BASE_URL}/registration/register`, payload, {
          timeout: 5000,
          headers: { "Content-Type": "application/json" },
        });
      } catch (regErr) {
        console.warn("[Payment] Registration endpoint warning:", regErr.message);
      }

      writePendingPayment(null);
      if (shouldClearCartOnSuccess) {
        await clearCart();
      }

      navigate("/payment-success", {
        state: {
          events,
          amount,
          user: userData.email,
          paymentId: paymentDetails.razorpayPaymentId || paymentDetails.transactionId || null,
          orderId: paymentDetails.razorpayOrderId || null,
        },
      });
    } catch (err) {
      console.error("Registration error:", err);
      setError("Payment successful but registration encountered an issue");
      setModalMessage(
        "Payment succeeded, but registration processing had an issue. Contact support if confirmation is not received."
      );
      setShowModal(true);
    } finally {
      setProcessing(false);
    }
  };

  const initiateRazorpayPayment = async () => {
    if (paymentAttemptLockRef.current) return;

    try {
      paymentAttemptLockRef.current = true;
      setProcessing(true);
      setError("");
      setShowModal(false);
      setModalMessage("");

      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        throw new Error("Failed to load Razorpay. Please check your internet connection.");
      }

      const orderResponse = await axios.post(
        `${API_BASE_URL}/payment/create-order`,
        { userId: userData.email, events, amount },
        {
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${getAuthToken()}`,
          },
        }
      );

      const { keyId, orderId, amount: orderAmount, currency } = orderResponse.data;
      if (!keyId || !orderId) {
        throw new Error("Failed to create payment order. Please try again.");
      }

      let paymentCompleted = false;

      const options = {
        key: keyId,
        amount: orderAmount,
        currency: currency || "INR",
        name: "NEC Pre Conference 2026",
        description: `Registration - ${userData.name}`,
        order_id: orderId,
        handler: async (response) => {
          try {
            const verifyResponse = await axios.post(
              `${API_BASE_URL}/payment/verify`,
              {
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              },
              {
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${getAuthToken()}`,
                },
              }
            );

            if (verifyResponse.data.verified) {
              paymentCompleted = true;
              await handleRegistration({
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                transactionId: verifyResponse.data?.transactionId || response.razorpay_payment_id,
              });
            } else {
              throw new Error(verifyResponse.data.error || "Payment verification failed");
            }
          } catch (err) {
            const recoveryResult = await reconcilePayment(
              response.razorpay_order_id,
              response.razorpay_payment_id
            );

            if (recoveryResult.recovered) {
              paymentCompleted = true;
              await handleRegistration({
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                transactionId: response.razorpay_payment_id,
              });
              return;
            }

            const errorMessage =
              recoveryResult.status === "Failed"
                ? "Payment could not be completed. No successful capture was confirmed."
                : "Payment is taking longer to confirm. Do not pay again. Please wait a moment and check your registration status.";
            setError(errorMessage);
            setModalMessage(errorMessage);
            setShowModal(true);
          } finally {
            setProcessing(false);
          }
        },
        prefill: {
          name: userData.name || "",
          email: userData.email || "",
        },
        theme: { color: "#A855F7" },
        modal: {
          ondismiss: async () => {
            if (!paymentCompleted) {
              await markPaymentFailed(orderId, null, "cancelled_by_user");
            }
            setProcessing(false);
            setError("Payment cancelled. You can try again when you're ready.");
          },
        },
      };

      const razorpay = new window.Razorpay(options);
      razorpay.on("payment.failed", async (response) => {
        const paymentId = response?.error?.metadata?.payment_id || null;
        const failedOrderId = response?.error?.metadata?.order_id || orderId;
        await markPaymentFailed(failedOrderId, paymentId, response?.error?.description || "payment_failed");
        setProcessing(false);
        setError("Payment failed. Please try again.");
      });
      razorpay.open();
    } catch (err) {
      console.error("Razorpay initialization error:", err);
      const errorMessage = getPaymentErrorMessage(err, "Failed to initiate payment");
      setError(errorMessage);
      setModalMessage(errorMessage);
      setShowModal(true);
      setProcessing(false);
    } finally {
      paymentAttemptLockRef.current = false;
    }
  };

  initiatePaymentRef.current = initiateRazorpayPayment;

  useEffect(() => {
    if (!paymentData?.autoStart || !userData?.email || amount <= 0 || processing || autoLaunchTriggeredRef.current) {
      return;
    }

    autoLaunchTriggeredRef.current = true;
    void initiatePaymentRef.current?.();
  }, [paymentData, userData?.email, amount, processing]);

  return (
    <motion.div
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      className="min-h-screen flex flex-col items-center justify-center p-4 sm:p-8 bg-gradient-to-br from-[#1E0F2D] via-[#2A1B3D] to-[#14092A] text-purple-200"
    >
      <div className="absolute inset-0 bg-gradient-to-r from-purple-900/20 via-purple-600/10 to-purple-400/20 opacity-50 blur-3xl"></div>

      <div className="relative z-10 bg-[#2A1B3D] p-8 rounded-2xl shadow-2xl border border-purple-700/30 w-full max-w-lg">
        <div className="mb-6 border-b border-purple-700/50 pb-4 text-center">
          <h2 className="text-2xl font-bold text-white mb-2">Registration Summary</h2>
          <div className="bg-purple-900/40 rounded-lg p-3 text-sm">
            <p>
              <span className="text-purple-400">Name:</span> {userData.name}
            </p>
            <p>
              <span className="text-purple-400">Email:</span> {userData.email}
            </p>
            <p className="mt-2 text-xl font-bold text-white">Total Payable: Rs.{amount}</p>
          </div>
        </div>

        <h2 className="text-xl font-bold text-center text-purple-100 mb-4">Complete Payment</h2>

        <div className="mb-6 p-4 border border-purple-600/50 bg-purple-900/20 rounded-lg text-center">
          <p className="text-sm text-purple-300 mb-2">Secure payment powered by</p>
          <p className="text-lg font-bold text-white">Razorpay</p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-900/30 border border-red-500/50 rounded-lg">
            <p className="text-red-300 text-sm">{error}</p>
          </div>
        )}

        <div className="space-y-4 mb-6 p-4 bg-[#3B2A4F]/50 rounded-lg">
          <div className="flex justify-between items-center">
            <span className="text-purple-300">Amount</span>
            <span className="font-bold text-white">Rs.{amount}</span>
          </div>
          <div className="border-t border-purple-700/30"></div>
          <div className="flex justify-between items-center">
            <span className="text-purple-300">Total</span>
            <span className="text-lg font-bold text-white">Rs.{amount}</span>
          </div>
        </div>

        

        <div className="mt-8">
          <button
            onClick={initiateRazorpayPayment}
            id="razorpay-checkout-button"
            disabled={processing || !userData?.email}
            className="w-full bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white font-bold py-3 rounded-xl transition-all shadow-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {processing ? (
              <>
                <Loader className="w-5 h-5 animate-spin" />
                Processing...
              </>
            ) : (
              `Pay Rs.${amount} with Razorpay`
            )}
          </button>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 flex items-center justify-center bg-black bg-opacity-70 z-50 p-4">
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-[#1E0F2D] border border-purple-500/50 p-6 rounded-xl shadow-2xl max-w-sm w-full text-center"
          >
            <h3 className="text-xl font-bold mb-3 text-purple-200">Notice</h3>
            <p className="text-gray-300 mb-6 whitespace-pre-wrap">{modalMessage}</p>
            <button
              onClick={() => setShowModal(false)}
              className="bg-purple-600 hover:bg-purple-700 text-white px-6 py-2 rounded-lg font-semibold transition-colors w-full"
            >
              Close
            </button>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
};

export default Payment;
