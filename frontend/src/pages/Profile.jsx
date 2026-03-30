import React, { useEffect, useState } from "react";
import axios from "axios";
import { motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import {
  BadgeIndianRupee,
  Building2,
  CalendarDays,
  CircleCheckBig,
  Clock3,
  Download,
  GraduationCap,
  Mail,
  Phone,
  ReceiptText,
  ShieldCheck,
  UserCircle2,
} from "lucide-react";
import { useConference } from "../context/ConferenceContext";
import { downloadBillPdf } from "../utils/billPdf";

const PROFILE_API = `${import.meta.env.VITE_API_BASE_URL}/user/profile`;

const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(amount || 0));

const formatDateTime = (value) => {
  if (!value) return "Not available";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Not available";
  return parsed.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
};

const statusBadgeClass = (status) => {
  if (status === "Paid") return "border-emerald-400/40 bg-emerald-500/10 text-emerald-300";
  if (status === "Failed") return "border-red-400/40 bg-red-500/10 text-red-300";
  return "border-amber-400/40 bg-amber-500/10 text-amber-300";
};

const presentDaysCount = (attendance = {}) =>
  Object.values(attendance).filter(Boolean).length;

const summaryCards = (summary, profile) => [
  {
    title: "Total Spent",
    value: formatCurrency(summary?.totalSpent || 0),
    icon: <BadgeIndianRupee className="h-5 w-5 text-emerald-300" />,
  },
  {
    title: "Paid Bills",
    value: String(summary?.paidHistory || 0),
    icon: <ReceiptText className="h-5 w-5 text-cyan-300" />,
  },
  {
    title: "Pending Actions",
    value: String(summary?.pendingHistory || 0),
    icon: <Clock3 className="h-5 w-5 text-amber-300" />,
  },
  {
    title: "Attendance",
    value: `${presentDaysCount(profile?.attendance)}/3 Days`,
    icon: <CircleCheckBig className="h-5 w-5 text-pink-300" />,
  },
];

const detailRows = (profile) => [
  {
    label: "Participant ID",
    value: profile?.participantId || "-",
    icon: <ShieldCheck className="h-4 w-4 text-cyan-300" />,
  },
  {
    label: "Email",
    value: profile?.email || "-",
    icon: <Mail className="h-4 w-4 text-cyan-300" />,
  },
  {
    label: "Phone",
    value: profile?.phone || "-",
    icon: <Phone className="h-4 w-4 text-cyan-300" />,
  },
  {
    label: "Department",
    value: profile?.department || "Industry",
    icon: <GraduationCap className="h-4 w-4 text-cyan-300" />,
  },
  {
    label: "Institution",
    value: profile?.college || "-",
    icon: <Building2 className="h-4 w-4 text-cyan-300" />,
  },
  {
    label: "Last Login",
    value: formatDateTime(profile?.lastLogin),
    icon: <CalendarDays className="h-4 w-4 text-cyan-300" />,
  },
];

const attendanceRows = (attendance = {}) => [
  { label: "Day 1", value: attendance?.day1 },
  { label: "Day 2", value: attendance?.day2 },
  { label: "Day 3", value: attendance?.day3 },
];

const getBillKey = (item) => `${item?.id || "bill"}-${item?.sequence || "0"}`;

const Profile = () => {
  const { user } = useConference();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [downloadingBillKey, setDownloadingBillKey] = useState("");
  const [profile, setProfile] = useState(null);
  const [summary, setSummary] = useState(null);
  const [history, setHistory] = useState([]);
  const latestHistoryItem = history[0] || null;
  const latestBillItem = history.find((item) => item.billEligible) || null;
  const featuredBillItem = latestBillItem || latestHistoryItem;
  const featuredBillKey = featuredBillItem ? getBillKey(featuredBillItem) : "";
  const isFeaturedBillDownloading =
    featuredBillKey && downloadingBillKey === featuredBillKey;

  useEffect(() => {
    if (!user?.email) {
      navigate("/login");
      return;
    }

    let active = true;

    const loadProfile = async () => {
      setLoading(true);
      setError("");

      try {
        const { data } = await axios.get(PROFILE_API, {
          params: {
            email: user.email,
            userId: user.id || user._id || undefined,
          },
        });

        if (!active) return;

        setProfile(data?.profile || null);
        setSummary(data?.summary || null);
        setHistory(Array.isArray(data?.history) ? data.history : []);
      } catch (fetchError) {
        if (!active) return;
        console.error("Profile history load failed:", fetchError);
        setError(fetchError.response?.data?.message || "Unable to load your profile history");
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadProfile();

    return () => {
      active = false;
    };
  }, [navigate, user?.email, user?.id, user?._id]);

  const handleBillDownload = async (item) => {
    const key = getBillKey(item);

    try {
      setDownloadError("");
      setDownloadingBillKey(key);
      await downloadBillPdf({ profile, historyItem: item });
    } catch (downloadErr) {
      console.error("Bill download failed:", downloadErr);
      setDownloadError(downloadErr.message || "Unable to download the bill right now");
    } finally {
      setDownloadingBillKey("");
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen px-4 pb-20 pt-32 text-white">
        <div className="mx-auto max-w-6xl rounded-[32px] border border-cyan-500/20 bg-slate-950/80 p-10 text-center shadow-[0_0_60px_rgba(14,165,233,0.12)]">
          <div className="mx-auto mb-5 h-14 w-14 animate-spin rounded-full border-4 border-cyan-400/20 border-t-cyan-300" />
          <p className="font-['Orbitron'] text-lg tracking-[0.25em] text-cyan-200">
            Loading Profile History
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,#0f2740_0%,#050814_50%,#02040a_100%)] px-4 pb-20 pt-32 text-white">
      <div className="mx-auto max-w-6xl space-y-8">
        <motion.section
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          className="relative overflow-hidden rounded-[32px] border border-cyan-500/20 bg-slate-950/80 p-8 shadow-[0_0_70px_rgba(6,182,212,0.15)]"
        >
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(34,211,238,0.18),transparent_40%),radial-gradient(circle_at_bottom_left,rgba(236,72,153,0.12),transparent_35%)]" />
          <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-4 py-2 text-xs font-bold uppercase tracking-[0.35em] text-cyan-200">
                <UserCircle2 className="h-4 w-4" />
                Participant Profile
              </div>
              <div>
                <h1 className="font-['Orbitron'] text-3xl text-white sm:text-4xl">
                  {profile?.name || user?.name || "Participant"}
                </h1>
                <p className="mt-2 max-w-2xl text-sm text-slate-300 sm:text-base">
                  Your profile now shows DB-backed registration and payment history, including completed bills you can download anytime.
                </p>
              </div>
            </div>

            <div className="rounded-3xl border border-cyan-400/20 bg-slate-900/70 px-5 py-4 text-sm text-slate-200">
              <div className="text-xs uppercase tracking-[0.3em] text-cyan-300">Account</div>
              <div className="mt-2 text-lg font-semibold capitalize text-white">
                {profile?.accountStatus || "active"}
              </div>
              <div className="mt-1 text-slate-400">{profile?.role || user?.role || "Participant"}</div>
            </div>
          </div>
        </motion.section>

        {error ? (
          <div className="rounded-[28px] border border-red-500/30 bg-red-950/40 p-6 text-red-200">
            {error}
          </div>
        ) : null}

        {!error && downloadError ? (
          <div className="rounded-[28px] border border-amber-500/30 bg-amber-950/40 p-6 text-amber-200">
            {downloadError}
          </div>
        ) : null}

        {!error && profile ? (
          <>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {summaryCards(summary, profile).map((card) => (
                <motion.div
                  key={card.title}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-[28px] border border-white/10 bg-slate-950/75 p-6 shadow-[0_0_40px_rgba(15,23,42,0.45)]"
                >
                  <div className="mb-4 inline-flex rounded-2xl border border-white/10 bg-white/5 p-3">
                    {card.icon}
                  </div>
                  <div className="text-sm uppercase tracking-[0.25em] text-slate-400">
                    {card.title}
                  </div>
                  <div className="mt-2 text-2xl font-semibold text-white">{card.value}</div>
                </motion.div>
              ))}
            </section>

            <section className="grid gap-6 lg:grid-cols-[1.35fr_0.9fr]">
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-[30px] border border-white/10 bg-slate-950/80 p-7"
              >
                <div className="mb-6 flex items-center gap-3">
                  <div className="rounded-2xl border border-cyan-400/20 bg-cyan-400/10 p-3">
                    <UserCircle2 className="h-5 w-5 text-cyan-300" />
                  </div>
                  <div>
                    <h2 className="font-['Orbitron'] text-xl text-white">Essential Details</h2>
                    <p className="text-sm text-slate-400">Loaded from your current participant record.</p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  {detailRows(profile).map((row) => (
                    <div
                      key={row.label}
                      className="rounded-2xl border border-white/10 bg-white/5 p-4"
                    >
                      <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-slate-400">
                        {row.icon}
                        {row.label}
                      </div>
                      <div className="text-sm font-medium text-white">{row.value}</div>
                    </div>
                  ))}
                </div>

                <div className="mt-6">
                  <div className="mb-3 text-xs uppercase tracking-[0.25em] text-slate-400">
                    Registered Events
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(profile?.registeredEvents || []).length > 0 ? (
                      profile.registeredEvents.map((eventName) => (
                        <span
                          key={eventName}
                          className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-xs font-semibold text-cyan-200"
                        >
                          {eventName}
                        </span>
                      ))
                    ) : (
                      <span className="text-sm text-slate-400">No events recorded yet.</span>
                    )}
                  </div>
                </div>
              </motion.div>

              <div className="space-y-6">
                <motion.div
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-[30px] border border-white/10 bg-slate-950/80 p-7"
                >
                  <div className="mb-6 flex items-center gap-3">
                    <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-3">
                      <ReceiptText className="h-5 w-5 text-emerald-300" />
                    </div>
                    <div>
                      <h2 className="font-['Orbitron'] text-xl text-white">Payment Bill</h2>
                      <p className="text-sm text-slate-400">
                        Bill download is enabled here when a payment record is marked paid.
                      </p>
                    </div>
                  </div>

                  {featuredBillItem ? (
                    <>
                      <div className="mb-4 flex flex-wrap items-center gap-3">
                        <span
                          className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.25em] ${statusBadgeClass(
                            featuredBillItem.status
                          )}`}
                        >
                          {featuredBillItem.status}
                        </span>
                        <span className="text-sm text-slate-400">
                          {formatDateTime(
                            featuredBillItem.paymentDate ||
                              featuredBillItem.updatedAt ||
                              featuredBillItem.createdAt
                          )}
                        </span>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                          <div className="text-xs uppercase tracking-[0.2em] text-slate-500">
                            Amount
                          </div>
                          <div className="mt-2 text-lg font-semibold text-white">
                            {formatCurrency(featuredBillItem.amount)}
                          </div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                          <div className="text-xs uppercase tracking-[0.2em] text-slate-500">
                            Transaction ID
                          </div>
                          <div className="mt-2 break-all text-sm text-white">
                            {featuredBillItem.transactionId || featuredBillItem.paymentId || "-"}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleBillDownload(featuredBillItem)}
                        disabled={!featuredBillItem.billEligible || isFeaturedBillDownloading}
                        className={`mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold transition ${
                          featuredBillItem.billEligible && !isFeaturedBillDownloading
                            ? "border border-emerald-400/30 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                            : "cursor-not-allowed border border-slate-700 bg-slate-900/80 text-slate-500"
                        }`}
                      >
                        <Download className="h-4 w-4" />
                        {isFeaturedBillDownloading
                          ? "Preparing Bill..."
                          : featuredBillItem.billEligible
                            ? "Download Latest Bill"
                            : "Bill Available After Payment"}
                      </button>

                      <p className="mt-3 text-sm text-slate-400">
                        {featuredBillItem.billEligible
                          ? "The PDF includes the participant and payment details shown in your profile."
                          : "Once this payment status becomes Paid, the bill download option will be enabled here."}
                      </p>
                    </>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-white/10 bg-white/5 p-5 text-sm text-slate-400">
                      No payment details are available in your profile yet.
                    </div>
                  )}
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-[30px] border border-white/10 bg-slate-950/80 p-7"
                >
                  <div className="mb-6 flex items-center gap-3">
                    <div className="rounded-2xl border border-pink-400/20 bg-pink-400/10 p-3">
                      <CircleCheckBig className="h-5 w-5 text-pink-300" />
                    </div>
                    <div>
                      <h2 className="font-['Orbitron'] text-xl text-white">Attendance</h2>
                      <p className="text-sm text-slate-400">This stays visible after login and logout.</p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {attendanceRows(profile?.attendance).map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3"
                      >
                        <span className="text-sm text-slate-300">{row.label}</span>
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold ${
                            row.value
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-slate-700/50 text-slate-300"
                          }`}
                        >
                          {row.value ? "Present" : "Not Marked"}
                        </span>
                      </div>
                    ))}
                  </div>
                </motion.div>
              </div>
            </section>

            <section className="rounded-[32px] border border-white/10 bg-slate-950/80 p-7">
              <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="font-['Orbitron'] text-2xl text-white">Payment History</h2>
                  <p className="mt-1 text-sm text-slate-400">
                    Each record is loaded from the database with the latest clean status and bill availability.
                  </p>
                </div>
                <div className="text-xs uppercase tracking-[0.25em] text-slate-500">
                  {history.length} records
                </div>
              </div>

              {history.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-white/15 bg-white/5 p-8 text-center text-slate-400">
                  No payment history is available yet.
                </div>
              ) : (
                <div className="space-y-5">
                  {history.map((item) => {
                    const billKey = getBillKey(item);
                    const isDownloading = downloadingBillKey === billKey;

                    return (
                    <motion.article
                      key={billKey}
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="rounded-[28px] border border-white/10 bg-[linear-gradient(135deg,rgba(15,23,42,0.98),rgba(7,12,24,0.92))] p-6"
                    >
                      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center gap-3">
                            <span
                              className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.25em] ${statusBadgeClass(item.status)}`}
                            >
                              {item.status}
                            </span>
                            <span className="text-sm text-slate-400">
                              {formatDateTime(item.paymentDate || item.updatedAt || item.createdAt)}
                            </span>
                          </div>

                          <div>
                            <div className="text-xs uppercase tracking-[0.25em] text-slate-500">
                              Amount
                            </div>
                            <div className="mt-1 text-3xl font-semibold text-white">
                              {formatCurrency(item.amount)}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {(item.events || []).length > 0 ? (
                              item.events.map((eventName) => (
                                <span
                                  key={`${item.id}-${eventName}`}
                                  className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-xs font-semibold text-cyan-200"
                                >
                                  {eventName}
                                </span>
                              ))
                            ) : (
                              <span className="text-sm text-slate-400">No event details recorded.</span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
                          <button
                            type="button"
                            onClick={() => handleBillDownload(item)}
                            disabled={!item.billEligible || isDownloading}
                            className={`inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold transition ${
                              item.billEligible && !isDownloading
                                ? "border border-emerald-400/30 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                                : "cursor-not-allowed border border-slate-700 bg-slate-900/80 text-slate-500"
                            }`}
                          >
                            <Download className="h-4 w-4" />
                            {isDownloading
                              ? "Preparing Bill..."
                              : item.billEligible
                                ? "Download Bill"
                                : "Bill After Payment"}
                          </button>
                        </div>
                      </div>

                      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                          <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Order ID</div>
                          <div className="mt-2 break-all text-sm text-white">{item.orderId || "-"}</div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                          <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Payment ID</div>
                          <div className="mt-2 break-all text-sm text-white">{item.paymentId || "-"}</div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                          <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Transaction ID</div>
                          <div className="mt-2 break-all text-sm text-white">{item.transactionId || "-"}</div>
                        </div>
                        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                          <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Attendance Snapshot</div>
                          <div className="mt-2 text-sm text-white">
                            {presentDaysCount(item.attendance)}/3 days present
                          </div>
                        </div>
                      </div>
                    </motion.article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
};

export default Profile;
