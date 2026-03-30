import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import * as XLSX from 'xlsx';
import QrScannerPanel from '../components/QrScannerPanel';
import { useConference } from '../context/ConferenceContext';
import { 
  Download, Users, DollarSign, LogOut, CheckCircle, Clock, Loader2, 
  Shield, XCircle, BarChart3, TrendingUp, Eye, Filter, Menu, CalendarCheck, Check, X, Search, ChevronDown, ChevronLeft, ChevronRight,
  Database, QrCode
} from 'lucide-react';

const DEPARTMENT_LABELS = new Map([
  ['cse', 'CSE'],
  ['it', 'IT'],
  ['ece', 'ECE'],
  ['eee', 'EEE'],
  ['civil', 'CIVIL'],
  ['mech', 'MECH'],
  ['mechanical', 'MECH'],
  ['mechanical engineering', 'MECH'],
  ['ai ds', 'AI&DS'],
  ['ai and ds', 'AI&DS'],
  ['aids', 'AI&DS'],
  ['s h', 'S&H'],
  ['s and h', 'S&H'],
  ['sh', 'S&H'],
  ['science and humanities', 'S&H'],
  ['mba', 'MBA'],
]);

const CONFERENCE_EVENT_NAMES =[
  'Embedded Systems using Arduino & ESP32',
  'EV Technology and Battery Management Systems',
  'Digital Fabrication 4.0: Smart Manufacturing',
  'CAD to Cut: Wirecut EDM Workshop',
  'VR/XR in Mechanical Engineering Design',
  'Next-Gen Construction Planning 3.0',
  'Sustainable Solutions for Potable Water',
  'Predictive Analytics Using Machine Learning in IoT',
  'Predictive Analytics for Sustainable and Intelligent Systems',
  'From Arrays to Intelligence: Evolving Antenna Technologies - Massive MIMO, RIS, and Beyond',
  'Emerging Trends in Semiconductors & Embedded Systems',
  'Quantum Computing: From Qubits to Contemporary Applications (Virtual session)',
  'AR Unlocked: Creating Immersive Experiences with Vuforia & Unity',
  'AI in Earth Observation (EO): Deep Learning and Geospatial Intelligence',
  'Challenges of Emerging AI Agents in SaaS Platforms',
  'Innovative IoT Design Using Advanced Intelligent Simulation Tools',
  'Mathematics in the Age of AI',
  'AI for Placements: Vibe Coding & Interview Readiness',
  'ICoDSES-2026: International Conference on Deep Tech and Sustainable Engineering Solutions'
];

const normalizeEventName = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const EVENT_NAME_ALIASES = new Map();

const registerEventAliases = (canonicalName, aliases = []) => {
  [canonicalName, ...aliases].forEach((name) => {
    const key = normalizeEventName(name);
    if (key) EVENT_NAME_ALIASES.set(key, canonicalName);
  });
};

registerEventAliases('Embedded Systems using Arduino & ESP32', [
  'Code and Connect with Arduino and ESP32',
  'Embedded Systems using Arduino and ESP32',
]);
registerEventAliases('EV Technology and Battery Management Systems');
registerEventAliases('Digital Fabrication 4.0: Smart Manufacturing');
registerEventAliases('CAD to Cut: Wirecut EDM Workshop');
registerEventAliases('VR/XR in Mechanical Engineering Design', [
  'Application of VR and XR in Mechanical Engineering Design',
]);
registerEventAliases('Next-Gen Construction Planning 3.0');
registerEventAliases('Sustainable Solutions for Potable Water');
registerEventAliases('Predictive Analytics Using Machine Learning in IoT');
registerEventAliases('Predictive Analytics for Sustainable and Intelligent Systems');
registerEventAliases(
  'From Arrays to Intelligence: Evolving Antenna Technologies - Massive MIMO, RIS, and Beyond',
  ['From Arrays to Intelligence: Evolving Antenna Technologies']
);
registerEventAliases('Emerging Trends in Semiconductors & Embedded Systems');
registerEventAliases(
  'Quantum Computing: From Qubits to Contemporary Applications (Virtual session)',
  [
    'Quantum Computing: From Qubits to Contemporary Applications (Virtual Session)',
    'Quantum Computing: Concepts & Applications',
    'Quantum Computing: Concepts & Applications (Virtual Session )',
  ]
);
registerEventAliases('AR Unlocked: Creating Immersive Experiences with Vuforia & Unity', [
  'AR Unlocked: Creating Immersive Experiences with Vuforia and Unity',
  'Augmented Reality Systems',
]);
registerEventAliases(
  'AI in Earth Observation (EO): Deep Learning and Geospatial Intelligence',
  [
    'AI in Earth Observation: Deep Learning and Geospatial Intelligence',
    'Geospatial Applications in Computing',
  ]
);
registerEventAliases('Challenges of Emerging AI Agents in SaaS Platforms', [
  'Challenges of Emerging AI Agents in SaaS',
]);
registerEventAliases('Innovative IoT Design Using Advanced Intelligent Simulation Tools');
registerEventAliases('Mathematics in the Age of AI');
registerEventAliases('AI for Placements: Vibe Coding & Interview Readiness', [
  'AI for Placements: Vibe Coding and Interview Readiness',
  'AI for Sustainable Careers: Vibe Coding and Interview Readiness',
]);
registerEventAliases('ICoDSES-2026: International Conference on Deep Tech and Sustainable Engineering Solutions');

const EVENT_DEPARTMENT_BY_EVENT = new Map([
  ['Embedded Systems using Arduino & ESP32', 'EEE'],
  ['EV Technology and Battery Management Systems', 'EEE'],
  ['Digital Fabrication 4.0: Smart Manufacturing', 'MECHANICAL'],
  ['CAD to Cut: Wirecut EDM Workshop', 'MECHANICAL'],
  ['VR/XR in Mechanical Engineering Design', 'MECHANICAL'],
  ['Next-Gen Construction Planning 3.0', 'CIVIL'],
  ['Sustainable Solutions for Potable Water', 'CIVIL'],
  ['Predictive Analytics Using Machine Learning in IoT', 'IT'],
  ['Predictive Analytics for Sustainable and Intelligent Systems', 'IT'],
  ['From Arrays to Intelligence: Evolving Antenna Technologies - Massive MIMO, RIS, and Beyond', 'ECE'],
  ['Emerging Trends in Semiconductors & Embedded Systems', 'ECE'],
  ['Quantum Computing: From Qubits to Contemporary Applications (Virtual session)', 'CSE'],
  ['AR Unlocked: Creating Immersive Experiences with Vuforia & Unity', 'CSE'],
  ['AI in Earth Observation (EO): Deep Learning and Geospatial Intelligence', 'CSE'],
  ['Challenges of Emerging AI Agents in SaaS Platforms', 'AI & DS'],
  ['Innovative IoT Design Using Advanced Intelligent Simulation Tools', 'AI & DS'],
  ['Mathematics in the Age of AI', 'S&H'],
  ['AI for Placements: Vibe Coding & Interview Readiness', 'S&H'],
  ['ICoDSES-2026: International Conference on Deep Tech and Sustainable Engineering Solutions', 'ICoDSES - MAIN CONFERENCE'],
]);

const canonicalizeEventName = (value) => {
  const rawName = String(value || '').trim();
  if (!rawName) return '';
  return EVENT_NAME_ALIASES.get(normalizeEventName(rawName)) || rawName;
};

const EVENT_DEPARTMENT_ORDER = Array.from(new Set(EVENT_DEPARTMENT_BY_EVENT.values()));

const getEventDepartment = (eventName) =>
  EVENT_DEPARTMENT_BY_EVENT.get(canonicalizeEventName(eventName)) || '';

const getEventDepartmentsFromEvents = (events = []) =>
  Array.from(
    new Set(
      events
        .map((event) => getEventDepartment(typeof event === 'string' ? event : event?.name))
        .filter(Boolean)
    )
  );

const getEventDisplayName = (e) => {
  if (!e) return 'Unknown';
  const rawName =
    typeof e === 'string'
      ? e
      : typeof e === 'object'
      ? e.title || e.name || e.id || String(e)
      : String(e);
  return canonicalizeEventName(rawName) || 'Unknown';
};

const toEventArray = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
      return parsed ? [parsed] : [];
    } catch {
      return value.trim() ? [value] : [];
    }
  }
  return[];
};

const normalizeDepartmentKey = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const normalizeDepartment = (value) => {
  const department = String(value || '').trim();
  if (!department || department.toLowerCase() === 'unknown') return 'Industry';
  return DEPARTMENT_LABELS.get(normalizeDepartmentKey(department)) || department;
};

const formatInr = (value) =>
  `INR ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value || 0))}`;

const normalizeAccountStatus = (value) => {
  const normalized = String(value || '').trim().toLowerCase();
  return ['inactive', 'blocked', 'block', 'deleted', 'delete', 'disabled', 'removed', 'suspended'].includes(normalized)
    ? 'inactive'
    : 'active';
};

const toPaymentStatus = (value) => {
  const normalized = String(value || '').trim().toLowerCase();
  if (value === true || normalized === 'paid' || normalized === 'captured') return 'Paid';
  if (normalized === 'failed') return 'Failed';
  return 'Pending';
};

const toAttendance = (value) => {
  let source = value;

  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      source = {};
    }
  }

  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    source = {};
  }

  return {
    day1: Boolean(source.day1),
    day2: Boolean(source.day2),
    day3: Boolean(source.day3),
  };
};

const sameUserRecord = (left, right) => {
  const leftUserId = String(left?.userId || '').trim();
  const rightUserId = String(right?.userId || '').trim();
  if (leftUserId && rightUserId) return leftUserId === rightUserId;

  const leftEmail = String(left?.email || '').trim().toLowerCase();
  const rightEmail = String(right?.email || '').trim().toLowerCase();
  return Boolean(leftEmail && rightEmail && leftEmail === rightEmail);
};

const updateRowsWithAccountStatus = (rows, targetUser, status) =>
  rows.map((row) =>
    sameUserRecord(row, targetUser) ? { ...row, accountStatus: status } : row
  );

const getUserIdentityKey = (user) =>
  String(user?.userId || user?.email || user?.pid || user?._id || '')
    .trim()
    .toLowerCase();

const toAdminRow = (item) => {
  const userData = item?.userData || item?.user || {};
  const selectedEvents = Array.isArray(item?.selectedEvents)
    ? item.selectedEvents
    : toEventArray(item?.selectedEvents);
  const normalizedEvents = selectedEvents.map((event) => {
    const name = getEventDisplayName(event);
    return {
      name,
      department: getEventDepartment(name),
    };
  });
  const eventDepartments = getEventDepartmentsFromEvents(normalizedEvents);

  return {
    _id: item?._id || item?.id || undefined,
    userId: userData?.id || item?.userId || null,
    name:
      userData?.name ||
      userData?.fullName ||
      userData?.firstName ||
      (userData?.email ? String(userData.email).split('@')[0] : ''),
    pid: userData?.participantId || userData?.pid || item?.pid || '-',
    email: userData?.email || item?.contactEmail || '',
    phone:
      userData?.phone ||
      userData?.mobile ||
      item?.phone ||
      item?.contactPhone ||
      item?.mobile ||
      '',
    department: normalizeDepartment(userData?.department || userData?.dept || item?.department),
    year: userData?.year || item?.year || '',
    college: userData?.college || item?.college || '',
    eventDepartments,
    selectedEvents: normalizedEvents,
    paymentAmount: Number(item?.payment?.amount || item?.amount || item?.paymentAmount || 0),
    paymentStatus: toPaymentStatus(item?.payment?.paymentStatus || item?.payment?.status || item?.status),
    transactionId:
      item?.payment?.transactionId ||
      item?.payment?.paymentId ||
      item?.transactionId ||
      item?.razorpayPaymentId ||
      'N/A',
    attendance: toAttendance(item?.attendance),
    createdAt: item?.registeredOn || item?.createdAt || userData?.createdAt || null,
    accountStatus: normalizeAccountStatus(userData?.accountStatus || item?.accountStatus),
  };
};

const buildEventAnalyticsFromRows = (rows) => {
  const analytics = Object.fromEntries(
    CONFERENCE_EVENT_NAMES.map((eventName) => [
      eventName,
      {
        total: 0,
        paid: 0,
        pending: 0,
      },
    ])
  );

  rows.forEach((row) => {
    const uniqueEvents = Array.from(
      new Set(
        (row.selectedEvents || [])
          .map((event) => canonicalizeEventName(getEventDisplayName(event)))
          .filter((eventName) => CONFERENCE_EVENT_NAMES.includes(eventName))
      )
    );

    if (uniqueEvents.length === 0) return;

    const paymentStatus = toPaymentStatus(row.paymentStatus);

    uniqueEvents.forEach((eventName) => {
      analytics[eventName].total += 1;

      if (paymentStatus === 'Paid') {
        analytics[eventName].paid += 1;
      } else {
        analytics[eventName].pending += 1;
      }
    });
  });

  return analytics;
};

// --- Helper Components ---

const StatCard = ({ icon, label, value, color }) => {
  const themes = {
    blue: { bg: 'bg-blue-500/10', border: 'border-blue-500/20', text: 'text-blue-400' },
    green: { bg: 'bg-green-500/10', border: 'border-green-500/20', text: 'text-green-400' },
    pink: { bg: 'bg-pink-500/10', border: 'border-pink-500/20', text: 'text-pink-400' },
    purple: { bg: 'bg-purple-500/10', border: 'border-purple-500/20', text: 'text-purple-400' },
  };

  const theme = themes[color] || themes.blue;

  return (
    <div className="bg-[#1a1025]/80 backdrop-blur-md border border-purple-500/20 p-5 rounded-2xl flex items-center gap-4 shadow-lg hover:border-purple-500/40 transition-colors w-full">
      <div className={`p-3 rounded-xl border flex-shrink-0 ${theme.bg} ${theme.border}`}>
        {React.cloneElement(icon, { className: `w-5 h-5 ${theme.text}` })}
      </div>
      <div className="min-w-0">
        <p className="text-gray-400 text-[10px] uppercase tracking-wider font-bold font-orbitron truncate">{label}</p>
        <h3 className="text-xl sm:text-2xl font-bold text-white font-orbitron tracking-[0.2em] truncate">{value}</h3>
      </div>
    </div>
  );
};

const StatusCard = ({ label, value, color }) => {
  const colors = {
    yellow: 'bg-yellow-500/10 border-yellow-500/30 text-yellow-400',
    red: 'bg-red-500/10 border-red-500/30 text-red-400',
    green: 'bg-green-500/10 border-green-500/30 text-green-400',
  };

  return (
    <div className={`bg-[#1a1025]/80 border ${colors[color]} p-6 rounded-xl text-center w-full`}>
      <p className="text-gray-400 text-xs uppercase tracking-widest mb-2 truncate">{label}</p>
      <h3 className={`text-3xl sm:text-4xl font-bold ${colors[color].split(' ')[2]} truncate`}>{value}</h3>
    </div>
  );
};

const StatusBadge = ({ status }) => {
  let styleClass = "bg-gray-500/10 text-gray-400 border-gray-500/20";
  let Icon = Clock;

  if (status === 'Paid') {
    styleClass = "bg-green-500/10 text-green-400 border-green-500/20";
    Icon = CheckCircle;
  } else if (status === 'Pending') {
    styleClass = "bg-yellow-500/10 text-yellow-400 border-yellow-500/20";
    Icon = Clock;
  } else if (status === 'Failed') {
    styleClass = "bg-red-500/10 text-red-400 border-red-500/20";
    Icon = XCircle;
  }

  return (
    <span className={`px-2.5 py-1 rounded-full text-[10px] sm:text-xs font-bold inline-flex items-center gap-1.5 uppercase tracking-wide border whitespace-nowrap ${styleClass}`}>
      <Icon size={12} />
      {status}
    </span>
  );
};

const ADMIN_TABS =[
  { id: 'dashboard', label: 'Dashboard', icon: <BarChart3 size={18} />, description: 'KPIs plus reminder controls' },
  { id: 'analytics', label: 'Analytics', icon: <TrendingUp size={18} />, description: 'Department & event insights' },
  { id: 'db-status', label: 'Database Status', icon: <Database size={18} />, description: 'Toggle active/inactive and view every record' },
  { id: 'reports', label: 'Registrations', icon: <Download size={18} />, description: 'Filtered, export-ready registrations' },
  { id: 'qr-scanner', label: 'QR Scanner', icon: <QrCode size={18} />, description: 'Verify participants on the fly' },
  { id: 'attendance', label: 'Attendance', icon: <CalendarCheck size={18} />, description: 'Mark day-wise attendance' }
];

const AdminTabList = ({ activeTab, onSelectTab, onAfterSelect, className = '' }) => (
  <nav className={`space-y-3 ${className}`}>
    {ADMIN_TABS.map(tab => (
      <button
        key={tab.id}
        onClick={() => {
          onSelectTab(tab.id);
          onAfterSelect?.();
        }}
        className={`w-full flex items-center gap-3 rounded-2xl px-4 py-3 transition-all text-left ${
          activeTab === tab.id
            ? 'bg-purple-500/20 border border-purple-400 text-white shadow-[0_15px_40px_rgba(148,77,255,0.35)]'
            : 'text-gray-300 hover:text-white hover:bg-purple-500/10'
        }`}
      >
        <span className={`p-2 rounded-full flex-shrink-0 transition ${activeTab === tab.id ? 'bg-purple-500/30 text-white' : 'bg-white/5 text-purple-300'}`}>
          {tab.icon}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold leading-snug truncate">{tab.label}</p>
          <p className="text-[11px] text-gray-400 leading-tight truncate">{tab.description}</p>
        </div>
      </button>
    ))}
  </nav>
);

const TABLE_PAGE_SIZE = 30;

const paginateRows = (rows, currentPage, pageSize = TABLE_PAGE_SIZE) => {
  const totalItems = rows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(Math.max(currentPage, 1), totalPages);
  const startIndex = totalItems === 0 ? 0 : (page - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);

  return {
    rows: rows.slice(startIndex, endIndex),
    page,
    pageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
  };
};

const PaginationControls = ({ pagination, onPageChange, noun = 'records' }) => {
  if (!pagination || pagination.totalItems === 0) return null;

  const { page, totalPages, startIndex, endIndex, totalItems } = pagination;

  return (
    <div className="mt-4 flex flex-col gap-3 border-t border-purple-500/20 pt-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-gray-400">
        Showing <strong className="text-white">{startIndex + 1}</strong>-
        <strong className="text-white">{endIndex}</strong> of{' '}
        <strong className="text-white">{totalItems}</strong> {noun}
      </p>
      <div className="flex items-center gap-2 self-start sm:self-auto">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page === 1}
          className="inline-flex items-center gap-2 rounded-lg border border-purple-500/30 bg-[#0a0412] px-3 py-2 text-xs font-semibold text-white transition hover:border-purple-400 hover:bg-purple-500/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft size={14} />
          Prev
        </button>
        <span className="rounded-lg border border-purple-500/20 bg-[#0a0412] px-3 py-2 text-xs font-semibold text-purple-200">
          Page {page} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          className="inline-flex items-center gap-2 rounded-lg border border-purple-500/30 bg-[#0a0412] px-3 py-2 text-xs font-semibold text-white transition hover:border-purple-400 hover:bg-purple-500/10 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
};

const ADMIN_DASHBOARD_CACHE_KEY = 'necAdminDashboardSnapshot';
const ADMIN_DASHBOARD_SUMMARY_CACHE_KEY = 'necAdminDashboardSummary';

const readDashboardCache = (cacheKey) => {
  try {
    const raw = sessionStorage.getItem(cacheKey);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    return parsed?.data ? parsed : null;
  } catch {
    return null;
  }
};

const writeDashboardCache = (cacheKey, data) => {
  try {
    sessionStorage.setItem(
      cacheKey,
      JSON.stringify({
        savedAt: Date.now(),
        data,
      })
    );
  } catch {
    // Ignore cache write failures such as storage quota issues.
  }
};

const readAdminDashboardCache = () => readDashboardCache(ADMIN_DASHBOARD_CACHE_KEY);
const writeAdminDashboardCache = (data) => writeDashboardCache(ADMIN_DASHBOARD_CACHE_KEY, data);
const readAdminDashboardSummaryCache = () => readDashboardCache(ADMIN_DASHBOARD_SUMMARY_CACHE_KEY);
const writeAdminDashboardSummaryCache = (data) =>
  writeDashboardCache(ADMIN_DASHBOARD_SUMMARY_CACHE_KEY, data);
const API_BASE_URL = (
  import.meta.env.VITE_CONFERENCE_API ||
  import.meta.env.VITE_API_BASE ||
  import.meta.env.VITE_API_BASE_URL ||
  'https://nec.edu.in/preconf'
).replace(/\/$/, '');
const ADMIN_API_BASE = `${API_BASE_URL}/admin`;

// --- Main Component ---
const AdminDashboard = () => {
  const navigate = useNavigate();
  const { logout } = useConference();

  // State
  const [attendees, setAttendees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [dashboardStats, setDashboardStats] = useState(null);
  const [hasDetailedData, setHasDetailedData] = useState(false);
  
  // Filter States
  const[selectedDept, setSelectedDept] = useState('All');
  const [selectedStatus, setSelectedStatus] = useState('All'); 
  const [selectedEvents, setSelectedEvents] = useState(['All']);
  const[selectedEventCount, setSelectedEventCount] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const[eventSearchTerm, setEventSearchTerm] = useState('');
  const [reportsPage, setReportsPage] = useState(1);
  const [attendancePage, setAttendancePage] = useState(1);
  const [dbStatusPage, setDbStatusPage] = useState(1);
  
  const [departments, setDepartments] = useState(EVENT_DEPARTMENT_ORDER);
  const [events, setEvents] = useState(CONFERENCE_EVENT_NAMES);
  const [dbSearchTerm, setDbSearchTerm] = useState('');
  const[dbStatusFilter, setDbStatusFilter] = useState('All');
  
  const [eventsOpen, setEventsOpen] = useState(false);
  const[isSidebarOpen, setIsSidebarOpen] = useState(false);
  const eventsRef = useRef(null);
  const isLoggingOut = useRef(false);
  const isFetchingDashboard = useRef(false);
  const isFetchingDashboardDetails = useRef(false);
  const hasCompletedInitialFetch = useRef(false);
  const [attendanceRows, setAttendanceRows] = useState([]);
  const [dashboardNotice, setDashboardNotice] = useState(null);

  const getUserStatusValue = (user) => normalizeAccountStatus(user?.accountStatus);

  const isUserActive = (user) => getUserStatusValue(user) === 'active';

  const applyDashboardSummary = (payload) => {
    const nextStats =
      payload?.stats && typeof payload.stats === 'object'
        ? payload.stats
        : null;

    setDashboardStats(nextStats);
  };

  const applyDashboardSnapshot = (payload) => {
    applyDashboardSummary(payload);
    const registrationRows = payload?.registrations || [];

    const attendeeRows = Array.from(
      new Map(
        registrationRows
          .map(toAdminRow)
          .filter((row) => row.email || row.userId || row._id)
          .map((row) => [getUserIdentityKey(row), row])
      ).values()
    );

    const attendanceData = attendeeRows.filter(
      (row) => row._id && !String(row._id).startsWith('temp_')
    );

    setAttendees(attendeeRows);
    setAttendanceRows(attendanceData);
    setDepartments(EVENT_DEPARTMENT_ORDER);
    setEvents(CONFERENCE_EVENT_NAMES);
    setHasDetailedData(true);
  };

  const restoreCachedDashboard = (noticeText) => {
    const cached = readAdminDashboardCache();
    if (!cached?.data) return false;

    applyDashboardSnapshot(cached.data);
    const savedAtLabel = cached.savedAt
      ? new Date(cached.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : null;

    setDashboardNotice({
      type: 'warning',
      text: savedAtLabel
        ? `${noticeText} Showing last synced data from ${savedAtLabel}.`
        : `${noticeText} Showing the last synced dashboard data.`,
    });
    return true;
  };

  const restoreCachedDashboardSummary = (noticeText) => {
    const cachedSummary = readAdminDashboardSummaryCache();
    const cachedFullSnapshot = readAdminDashboardCache();
    const source = cachedSummary?.data || cachedFullSnapshot?.data;
    const savedAt = cachedSummary?.savedAt || cachedFullSnapshot?.savedAt || null;

    if (!source?.stats) return false;

    applyDashboardSummary(source);
    const savedAtLabel = savedAt
      ? new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : null;

    setDashboardNotice({
      type: 'warning',
      text: savedAtLabel
        ? `${noticeText} Showing last synced summary from ${savedAtLabel}.`
        : `${noticeText} Showing the last synced dashboard summary.`,
    });
    return true;
  };

  const fetchDashboardDetails = async (token, { quiet = false, restoreOnFailure = !quiet } = {}) => {
    if (isFetchingDashboardDetails.current) return false;

    isFetchingDashboardDetails.current = true;

    try {
      const mainRes = await axios.get(`${ADMIN_API_BASE}/registrations`, {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 30000,
      });

      applyDashboardSnapshot(mainRes.data);
      writeAdminDashboardCache(mainRes.data);
      writeAdminDashboardSummaryCache({
        stats: mainRes.data?.stats || null,
        total: mainRes.data?.total ?? 0,
      });

      if (!quiet) {
        setDashboardNotice(null);
      }
      return true;
    } catch (error) {
      console.error('Error fetching detailed admin data', error);

      if (restoreOnFailure) {
        const restored = restoreCachedDashboard('Detailed dashboard data refresh failed.');
        if (!restored) {
          setDashboardNotice({
            type: 'warning',
            text: 'Detailed registration data is still syncing. Please wait a moment and try again.',
          });
        }
      }
      return false;
    } finally {
      isFetchingDashboardDetails.current = false;
    }
  };

  const toggleUserStatus = async (user) => {
    const token = localStorage.getItem('adminToken');
    const currentStatus = getUserStatusValue(user);
    const nextStatus = currentStatus === 'inactive' ? 'active' : 'inactive';
    const payload = {
      status: nextStatus,
      ...(user.userId ? { userId: user.userId } : {}),
      ...(user.email ? { email: user.email } : {})
    };

    if (!payload.userId && !payload.email) return;

    setAttendees((prev) => updateRowsWithAccountStatus(prev, user, nextStatus));
    setAttendanceRows((prev) => updateRowsWithAccountStatus(prev, user, nextStatus));

    try {
      const { data } = await axios.patch(
        `${ADMIN_API_BASE}/account-status`,
        payload,
        { headers: { Authorization: `Bearer ${token}` } }
      );

      const persistedStatus = normalizeAccountStatus(data?.status || nextStatus);
      setAttendees((prev) => updateRowsWithAccountStatus(prev, user, persistedStatus));
      setAttendanceRows((prev) => updateRowsWithAccountStatus(prev, user, persistedStatus));
    } catch (error) {
      console.error('Failed to update account status', error);
      setAttendees((prev) => updateRowsWithAccountStatus(prev, user, currentStatus));
      setAttendanceRows((prev) => updateRowsWithAccountStatus(prev, user, currentStatus));
    }
  };

  useEffect(() => {
    const onDocClick = (e) => {
      if (eventsRef.current && !eventsRef.current.contains(e.target)) {
        setEventsOpen(false);
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  },[]);

  useEffect(() => {
    if (!isSidebarOpen) return undefined;
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setIsSidebarOpen(false);
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  },[isSidebarOpen]);

  useEffect(() => {
    const checkAuthAndFetch = async () => {
      if (isLoggingOut.current || isFetchingDashboard.current) return;

      const isAdmin =
        sessionStorage.getItem('isAdmin') === 'true' ||
        localStorage.getItem('isAdmin') === 'true';
      const token = localStorage.getItem('adminToken');
      
      if (!isAdmin || !token) {
        sessionStorage.removeItem('isAdmin');
        localStorage.removeItem('adminToken');
        localStorage.removeItem('isAdmin');
        if (!isLoggingOut.current) {
          navigate('/admin', { replace: true });
        }
        return;
      }

      if (document.visibilityState === 'hidden' && hasCompletedInitialFetch.current) return;

      isFetchingDashboard.current = true;

      try {
        setDashboardNotice(null);
        const summaryRes = await axios.get(`${ADMIN_API_BASE}/dashboard-summary`, {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 15000,
        });

        applyDashboardSummary(summaryRes.data);
        writeAdminDashboardSummaryCache(summaryRes.data);

        if (!hasDetailedData) {
          void fetchDashboardDetails(token, { quiet: true });
        }

      } catch (error) {
        console.error("Error fetching admin data", error);
        if ([401, 403].includes(Number(error?.response?.status))) {
          sessionStorage.removeItem('isAdmin');
          localStorage.removeItem('adminToken');
          localStorage.removeItem('isAdmin');
          navigate('/admin', { replace: true });
          return;
        }

        const isRateLimited = Number(error?.response?.status) === 429;
        const recoveredFromDetails = await fetchDashboardDetails(token, {
          quiet: true,
          restoreOnFailure: false,
        });

        if (recoveredFromDetails) {
          setDashboardNotice(null);
          return;
        }

        const restored =
          restoreCachedDashboardSummary(
            isRateLimited
              ? 'Dashboard refresh is temporarily rate limited.'
              : 'Dashboard refresh failed.'
          ) ||
          restoreCachedDashboard(
          isRateLimited
            ? 'Dashboard refresh is temporarily rate limited.'
            : 'Dashboard refresh failed.'
          );

        if (!restored) {
          setDashboardNotice({
            type: 'error',
            text: isRateLimited
              ? 'Dashboard refresh is temporarily rate limited. Please wait a moment and try again.'
              : 'Unable to load dashboard data right now. Please refresh and try again.',
          });
        }
      } finally {
        setLoading(false);
        isFetchingDashboard.current = false;
        hasCompletedInitialFetch.current = true;
      }
    };

    checkAuthAndFetch();
    const interval = setInterval(checkAuthAndFetch, 60000);
    return () => clearInterval(interval);
  }, [navigate, hasDetailedData]);

  useEffect(() => {
    if (activeTab === 'dashboard' || hasDetailedData) return;

    const isAdmin =
      sessionStorage.getItem('isAdmin') === 'true' ||
      localStorage.getItem('isAdmin') === 'true';
    const token = localStorage.getItem('adminToken');

    if (!isAdmin || !token) return;

    void fetchDashboardDetails(token);
  }, [activeTab, hasDetailedData]);

  // Filtering Logic
  const getFilteredDataFrom = (input, options = {}) => {
    const { hideInactive = false } = options;
    let data = input;

    if (searchTerm) {
      const lowerSearch = searchTerm.toLowerCase();
      data = data.filter(user =>
        (user.name && user.name.toLowerCase().includes(lowerSearch)) ||
        (user.email && user.email.toLowerCase().includes(lowerSearch)) ||
        (user.phone && String(user.phone).toLowerCase().includes(lowerSearch)) ||
        (user.pid && user.pid.toLowerCase().includes(lowerSearch)) ||
        (user.transactionId && user.transactionId.toLowerCase().includes(lowerSearch))
      );
    }

    if (selectedDept !== 'All') {
      data = data.filter(user => (user.eventDepartments || []).includes(selectedDept));
    }
    if (selectedStatus !== 'All') data = data.filter(user => user.paymentStatus === selectedStatus);
    
    if (!selectedEvents.includes('All') && selectedEvents.length > 0) {
      const selectedEventKeys = selectedEvents.map(normalizeEventName);
      data = data.filter(user => 
        user.selectedEvents?.some(e => selectedEventKeys.includes(normalizeEventName(e.name)))
      );
    }

    if (selectedEventCount !== 'All') {
      if (selectedEventCount === 'none') {
        data = data.filter(user => !user.selectedEvents || user.selectedEvents.length === 0);
      } else {
        const count = parseInt(selectedEventCount);
        data = data.filter(user => user.selectedEvents?.length === count);
      }
    }

    if (hideInactive) data = data.filter(user => isUserActive(user));
    return data;
  };

  const displayData = getFilteredDataFrom(attendees, { hideInactive: true });
  const attendanceDisplayData = getFilteredDataFrom(attendanceRows, { hideInactive: true });
  const allUsersByIdentity = new Map(
    attendees
      .map((user) => [getUserIdentityKey(user), user])
      .filter(([key]) => Boolean(key))
  );
  const allUniqueUsers = Array.from(allUsersByIdentity.values());
  const activeAttendeeRows = attendees.filter(isUserActive);
  const activeUsersByIdentity = new Map(
    activeAttendeeRows
      .map((user) => [getUserIdentityKey(user), user])
      .filter(([key]) => Boolean(key))
  );
  const activeUniqueUsers = Array.from(activeUsersByIdentity.values());
  const activePaidRows = activeAttendeeRows.filter(user => user.paymentStatus === 'Paid');
  const activeUsersCount = activeUniqueUsers.length;
  const eventAnalytics = buildEventAnalyticsFromRows(activeAttendeeRows);
  const eventAnalyticsRows = CONFERENCE_EVENT_NAMES.map((eventName) => ({
    eventName,
    ...(eventAnalytics[eventName] || { total: 0, paid: 0, pending: 0 }),
  }));

  const filteredDropdownEvents = events.filter(ev => {
    if (!ev || typeof ev !== 'string') return false; 
    const term = eventSearchTerm ? eventSearchTerm.toLowerCase() : '';
    return ev.toLowerCase().includes(term);
  });

  const dbStatusRows = attendees.map(user => ({
    ...user,
    status: getUserStatusValue(user)
  }));

  const dbStatusDisplayData = dbStatusRows.filter(user => {
    if (dbStatusFilter !== 'All' && user.status.toLowerCase() !== dbStatusFilter.toLowerCase()) return false;
    if (!dbSearchTerm) return true;
    const lower = dbSearchTerm.toLowerCase();
    return (
      (user.name && user.name.toLowerCase().includes(lower)) ||
      (user.email && user.email.toLowerCase().includes(lower)) ||
      (user.phone && String(user.phone).toLowerCase().includes(lower)) ||
      (user.department && user.department.toLowerCase().includes(lower))
    );
  });

  const dbStatusSummary = {
    active: dbStatusRows.filter(user => user.status === 'active').length,
    inactive: dbStatusRows.filter(user => user.status === 'inactive').length,
  };

  const reportsPagination = paginateRows(displayData, reportsPage);
  const attendancePagination = paginateRows(attendanceDisplayData, attendancePage);
  const dbStatusPagination = paginateRows(dbStatusDisplayData, dbStatusPage);

  useEffect(() => {
    setReportsPage(1);
  }, [searchTerm, selectedDept, selectedStatus, selectedEventCount, selectedEvents]);

  useEffect(() => {
    setAttendancePage(1);
  }, [searchTerm, selectedDept, selectedStatus, selectedEventCount, selectedEvents]);

  useEffect(() => {
    setDbStatusPage(1);
  }, [dbSearchTerm, dbStatusFilter]);

  useEffect(() => {
    if (reportsPage !== reportsPagination.page) {
      setReportsPage(reportsPagination.page);
    }
  }, [reportsPage, reportsPagination.page]);

  useEffect(() => {
    if (attendancePage !== attendancePagination.page) {
      setAttendancePage(attendancePagination.page);
    }
  }, [attendancePage, attendancePagination.page]);

  useEffect(() => {
    if (dbStatusPage !== dbStatusPagination.page) {
      setDbStatusPage(dbStatusPagination.page);
    }
  }, [dbStatusPage, dbStatusPagination.page]);

  // Actions
  const handleAttendanceToggle = (userId, day) => {
    const updatedAttendees = attendanceRows.map(att => {
        if (att._id === userId) {
            const currentStatus = att.attendance?.[day] || false;
            return { ...att, attendance: { ...att.attendance, [day]: !currentStatus } };
        }
        return att;
    });
    setAttendanceRows(updatedAttendees);
  };

  const handleSaveAttendance = async () => {
    try {
      const token = localStorage.getItem('adminToken');
      const updates = attendanceRows
        .filter((user) => user._id && !String(user._id).startsWith('temp_'))
        .map(u => ({
        registrationId: u._id,
        attendance: u.attendance || { day1: false, day2: false, day3: false }
      }));
      await axios.post(`${ADMIN_API_BASE}/attendance/bulk`,
        { updates },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      alert('Attendance saved successfully');
    } catch (err) {
      console.error('Bulk save attendance failed', err);
      alert('Failed to save attendance');
    }
  };

  const handleExportAttendance = () => {
    const dataToExport = attendanceDisplayData.map(user => ({
      "Name": user.name,
      "Email": user.email,
      "Department": user.department,
      "Phone": user.phone,
      "Events Registered": user.selectedEvents?.length || 0,
      "Day 1 (Mar 25)": user.attendance?.day1 ? 'Present' : 'Absent',
      "Day 2 (Mar 26)": user.attendance?.day2 ? 'Present' : 'Absent',
      "Day 3 (Mar 27)": user.attendance?.day3 ? 'Present' : 'Absent',
    }));
    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Attendance Report");
    XLSX.writeFile(workbook, `NEC_Attendance_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const handleExport = async () => {
    let dataToExport = displayData;
    const formattedExport = dataToExport.map(user => ({
      "Name": user.name,
      "PID": user.pid || '-',
      "Email": user.email,
      "Phone": user.phone,
      "Participant Department": user.department,
      "Event Departments": (user.eventDepartments || []).join(', ') || 'None',
      "Year": user.year,
      "College": user.college,
      "Events": user.selectedEvents?.map(e => e.name).join(', ') || 'None',
      "Amount (INR)": Number(user.paymentAmount || 0),
      "Status": user.paymentStatus,
      "Transaction ID": user.transactionId || 'N/A',
      "Registered On": user.createdAt ? new Date(user.createdAt).toLocaleString() : 'N/A'
    }));
    const worksheet = XLSX.utils.json_to_sheet(formattedExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Registrations");
    XLSX.writeFile(workbook, `NEC_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const handleExportAnalytics = () => {
    const workbook = XLSX.utils.book_new();
    const exportedAt = new Date();

    const summarySheet = XLSX.utils.json_to_sheet([
      {
        'Exported At': exportedAt.toLocaleString(),
        'Active Participants': activeUsersCount,
        'Paid Registrations': paidCount,
        'Pending Payments': pendingPayment,
        'Total Revenue (INR)': Number(totalRevenue || 0),
        'Tracked Events': CONFERENCE_EVENT_NAMES.length,
      },
    ]);

    const eventSheet = XLSX.utils.json_to_sheet(
      eventAnalyticsRows.map((row) => ({
        Event: row.eventName,
        Paid: row.paid,
        Pending: row.pending,
        Registrations: row.total,
      }))
    );

    XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');
    XLSX.utils.book_append_sheet(workbook, eventSheet, 'Event Analytics');

    XLSX.writeFile(workbook, `NEC_Analytics_${exportedAt.toISOString().split('T')[0]}.xlsx`);
  };

  const handleLogout = async () => {
    isLoggingOut.current = true;
    await logout();
    sessionStorage.clear();
    localStorage.removeItem('adminToken');
    localStorage.removeItem('token');
    localStorage.removeItem('isAdmin');
    navigate('/', { replace: true });
  };

  const totalUsersCount = allUniqueUsers.length;
  const totalRevenue = activePaidRows.reduce((sum, user) => sum + Number(user.paymentAmount || 0), 0);
  const paidCount = activePaidRows.length;
  const pendingPayment = activeAttendeeRows.filter(user => user.paymentStatus === 'Pending').length;
  const totalUsersValue = dashboardStats?.totalUsers ?? totalUsersCount;
  const activeUsersValue = dashboardStats?.activeUsers ?? dashboardStats?.activeNow ?? activeUsersCount;
  const paidCountValue = hasDetailedData
    ? paidCount
    : (dashboardStats?.registered ?? paidCount);
  const totalRevenueValue = dashboardStats?.totalRevenue ?? totalRevenue;
  const statsUnavailable = !dashboardStats && dashboardNotice?.type === 'error';
  const totalUsersDisplay = statsUnavailable ? 'N/A' : totalUsersValue;
  const activeUsersDisplay = statsUnavailable ? 'N/A' : activeUsersValue;
  const paidCountDisplay = statsUnavailable ? 'N/A' : paidCountValue;
  const totalRevenueDisplay = statsUnavailable ? 'N/A' : formatInr(totalRevenueValue);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#05020a] text-white flex items-center justify-center font-['Orbitron']">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin mx-auto mb-4 text-purple-400" />
          <p className="text-purple-300">Loading Dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#05020a] text-white pt-10 pb-12 px-4 sm:px-6 font-['Orbitron'] relative overflow-x-hidden text-sm sm:text-base">
      
      {/* Background Glow */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-[-20%] left-[20%] w-[500px] h-[500px] bg-purple-900/20 rounded-full blur-[120px] hidden md:block" />
        <div className="absolute bottom-[-10%] right-[10%] w-[400px] h-[400px] bg-pink-900/10 rounded-full blur-[100px]" />
      </div>

      {/* Header */}
      <div className="relative z-10 w-full flex flex-col md:flex-row justify-between items-center mb-10 gap-6 border-b border-purple-500/20 pb-6 px-4 lg:px-8">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-purple-500/10 rounded-xl border border-purple-500/30 shadow-[0_0_15px_rgba(168,85,247,0.3)]">
            <Shield className="text-purple-400 w-8 h-8" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-400 mb-1 tracking-wider">
              ADMIN DASHBOARD
            </h1>
            <p className="text-purple-300 text-xs tracking-widest uppercase">
              Conference Management System
            </p>
          </div>
        </div>

        <button
          onClick={handleLogout}
          className="flex items-center gap-2 bg-red-500/10 text-red-400 border border-red-500/30 px-5 py-2 rounded-full hover:bg-red-500/20 transition-all font-bold text-xs tracking-wider shadow-lg hover:shadow-red-900/20 whitespace-nowrap"
        >
          <LogOut size={15} /> LOGOUT
        </button>
      </div>

      {/* Top Stats Cards */}
      <div className="hidden">
        <StatCard icon={<Users className="w-6 h-6" />} label="Total Users" value={totalUsersDisplay} color="blue" />
        <StatCard icon={<Eye className="w-6 h-6" />} label="Active Users" value={activeUsersDisplay} color="green" />
        <StatCard icon={<CheckCircle className="w-6 h-6" />} label="Paid" value={paidCountDisplay} color="pink" />
        <StatCard icon={<DollarSign className="w-6 h-6" />} label="Revenue" value={totalRevenueDisplay} color="purple" />
      </div>

      {/* Main Layout Area */}
      <div className="relative z-10 w-full px-4 lg:px-8">
        <div className="flex flex-col lg:flex-row gap-6 w-full max-w-full">
          
          {/* SIDEBAR NAVIGATION */}
          <div className="flex-shrink-0 w-full lg:w-72">
            <div className="flex items-center justify-between mb-3 lg:hidden">
              <p className="text-xs font-semibold uppercase tracking-[0.4em] text-purple-300">Menu</p>
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className="p-2 rounded-lg border border-purple-500/30 bg-white/5 text-white hover:bg-white/10 transition-all"
              >
                <Menu size={20} />
                <span className="sr-only">Open admin menu</span>
              </button>
            </div>
            <div className="hidden lg:block">
              <div className="max-h-[calc(100vh-5rem)] overflow-y-auto custom-scrollbar pb-4 pr-1">
                <AdminTabList
                  activeTab={activeTab}
                  onSelectTab={setActiveTab}
                  className="w-full bg-[#12051f]/80 border border-purple-500/20 rounded-2xl p-4 shadow-2xl sticky lg:top-24"
                />
              </div>
            </div>
          </div>

          {/* MAIN TAB CONTENT */}
          {/* CRITICAL FIX: min-w-0 prevents this flex child from blowing past the screen bounds */}
          <div className="flex-1 min-w-0 space-y-8 pb-10">
            {dashboardNotice && (
              <div
                className={`rounded-xl border px-4 py-3 text-sm ${
                  dashboardNotice.type === 'error'
                    ? 'border-red-500/30 bg-red-500/10 text-red-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                }`}
              >
                <p className="font-semibold">{dashboardNotice.text}</p>
              </div>
            )}

            {/* DASHBOARD TAB */}
            {activeTab === 'dashboard' && (
              <div className="w-full max-w-full overflow-x-hidden">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 [&>*:nth-child(4)]:hidden [&>*:nth-child(5)]:hidden">
                  <StatCard icon={<Users className="w-6 h-6" />} label="Total Users" value={totalUsersDisplay} color="blue" />
                  <StatCard icon={<Eye className="w-6 h-6" />} label="Active Users" value={activeUsersDisplay} color="green" />
                  <StatCard icon={<CheckCircle className="w-6 h-6" />} label="Paid" value={paidCountDisplay} color="pink" />
        <StatCard icon={<DollarSign className="w-6 h-6" />} label="Revenue" value={totalRevenueDisplay} color="purple" />
                  <StatusCard label="Paid ✓" value={paidCountDisplay} color="green" />
                  <StatCard icon={<DollarSign className="w-6 h-6" />} label="Revenue" value={totalRevenueDisplay} color="purple" />
                </div>

              </div>
            )}

            {/* ANALYTICS TAB */}
            {activeTab === 'analytics' && (
              <div className="w-full space-y-8">
                <div className="bg-[#130720]/80 backdrop-blur-xl border border-purple-500/20 p-6 rounded-2xl shadow-2xl flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <h2 className="text-2xl font-bold text-white">Analytics Overview</h2>
                    <p className="text-sm text-purple-200 mt-2">
                      Event analytics below include only active participants.
                    </p>
                    <p className="text-xs text-gray-400 mt-2">
                      Official conference event count: {CONFERENCE_EVENT_NAMES.length}
                    </p>
                  </div>
                  <button
                    onClick={handleExportAnalytics}
                    className="w-full lg:w-auto bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold py-3 px-5 rounded-xl shadow-lg flex items-center justify-center gap-2 transition-all"
                  >
                    <Download size={18} /> Download Analytics
                  </button>
                </div>

                <div className="bg-[#130720]/80 backdrop-blur-xl border border-purple-500/20 p-6 rounded-2xl shadow-2xl">
                  <h2 className="text-xl font-bold mb-6 text-white">Event-wise Analytics</h2>
                  <div className="w-full overflow-x-auto rounded-lg border border-purple-500/30 custom-scrollbar">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead className="border-b border-purple-500/30 bg-[#0a0412]">
                        <tr className="text-purple-300 whitespace-nowrap">
                          <th className="text-left py-4 px-4 font-bold tracking-wider">Event</th>
                          <th className="text-center py-4 px-4 font-bold tracking-wider">Paid</th>
                          <th className="text-center py-4 px-4 font-bold tracking-wider">Pending</th>
                          <th className="text-center py-4 px-4 font-bold tracking-wider">Registrations</th>
                        </tr>
                      </thead>
                      <tbody>
                        {eventAnalyticsRows.map((row) => (
                          <tr key={row.eventName} className="border-b border-purple-500/10 hover:bg-purple-500/5 transition-colors">
                            <td className="py-3 px-4 font-medium text-white max-w-sm truncate" title={row.eventName}>{row.eventName}</td>
                            <td className="py-3 px-4 text-center text-green-400 font-bold">{row.paid}</td>
                            <td className="py-3 px-4 text-center text-yellow-400">{row.pending}</td>
                            <td className="py-3 px-4 text-center text-gray-300">{row.total}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* DATABASE STATUS TAB */}
            {activeTab === 'db-status' && (
              <div className="w-full space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <StatusCard label="Active Records" value={dbStatusSummary.active} color="green" />
                  <StatusCard label="Inactive Records" value={dbStatusSummary.inactive} color="red" />
                  <StatCard icon={<Users className="w-6 h-6" />} label="Total Database" value={dbStatusRows.length} color="pink" />
                </div>

                <div className="bg-[#130720]/80 backdrop-blur-xl border border-purple-500/20 p-6 rounded-2xl shadow-2xl w-full">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
                    <div className="flex-1 min-w-0">
                      <label className="text-[11px] text-purple-200 uppercase tracking-widest block mb-1">Search Records</label>
                      <input
                        type="text"
                        placeholder="Name, email, phone, department..."
                        className="w-full bg-[#0a0412] border border-purple-500/30 text-white px-3 py-2.5 rounded-lg focus:outline-none focus:border-pink-500 text-sm"
                        value={dbSearchTerm}
                        onChange={(e) => setDbSearchTerm(e.target.value)}
                      />
                    </div>
                    <div className="sm:w-48 flex-shrink-0">
                      <label className="text-[11px] text-purple-200 uppercase tracking-widest block mb-1">Status View</label>
                      <select
                        value={dbStatusFilter}
                        onChange={(e) => setDbStatusFilter(e.target.value)}
                        className="w-full bg-[#0a0412] border border-purple-500/30 text-white px-3 py-2.5 rounded-lg focus:border-pink-500 outline-none text-sm cursor-pointer"
                      >
                        <option value="All">All</option>
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                      </select>
                    </div>
                  </div>
                  <p className="text-xs text-gray-400 mt-3">
                    Viewing <strong className="text-white">{dbStatusDisplayData.length}</strong> of <strong className="text-white">{dbStatusRows.length}</strong> records.
                  </p>
                </div>

                <div className="bg-[#130720]/80 backdrop-blur-xl border border-purple-500/20 p-4 sm:p-6 rounded-2xl shadow-2xl w-full flex flex-col">
                  <h3 className="text-lg font-bold mb-4 text-purple-200">Database Content</h3>
                  
                  {/* CRITICAL FIX: Overflow container directly bounding the table */}
                  <div className="w-full max-h-[70vh] overflow-auto rounded-lg border border-purple-500/30 bg-[#0a0412] shadow-inner custom-scrollbar relative">
                   <div className="w-full overflow-x-auto">
                   <table className="w-full min-w-[1280px] text-[11px] sm:text-xs">
                      <thead className="text-purple-200 border-b border-purple-500/30 bg-[#05020a] sticky top-0 z-10">
                        <tr>
                          <th className="text-left py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em]">Name</th>
                          <th className="text-left py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em]">PID</th>
                          <th className="text-left py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em]">Email</th>
                          <th className="text-left py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em] whitespace-nowrap">Phone</th>
                          <th className="text-left py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em]">Dept</th>
                          <th className="text-center py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em]">Count</th>
                          <th className="text-left py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em] min-w-[300px]">Events Registered</th>
                          <th className="text-center py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em]">Amount</th>
                          <th className="text-center py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em]">Payment</th>
                          <th className="text-center py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em]">DB Status</th>
                          <th className="text-center py-4 px-4 font-orbitron uppercase text-[10px] sm:text-[11px] tracking-[0.1em]">Action</th>
                        </tr>
                      </thead>
                      <tbody className="bg-[#0a0412]/80">
                        {dbStatusPagination.rows.map((user, idx) => (
                          <tr
                            key={`${user._id || user.email || 'status'}-${idx}`}
                            className="border-b border-purple-500/10 hover:bg-white/5 transition-colors"
                          >
                            <td className="py-4 px-4 font-orbitron font-semibold text-white tracking-[0.1em] align-top">{user.name || 'Unknown'}</td>
                            <td className="py-4 px-4 font-mono text-cyan-200 tracking-[0.1em] align-top whitespace-nowrap">{user.pid || '—'}</td>
                            <td className="py-4 px-4 font-mono text-cyan-300 align-top whitespace-nowrap">{user.email || '-'}</td>
                            <td className="py-4 px-4 font-mono text-cyan-200 align-top whitespace-nowrap">{user.phone || '-'}</td>
                            <td className="py-4 px-4 font-orbitron text-purple-200 tracking-[0.1em] align-top">{user.department}</td>
                            <td className="py-4 px-4 text-center align-top">
                              <span className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-blue-500/40 text-blue-200 font-orbitron text-xs">
                                {(user.selectedEvents ||[]).length}
                              </span>
                            </td>
                            
                            {/* Flex wrap to keep height reasonable */}
                            <td className="py-4 px-4 align-top">
                              <div className="flex flex-wrap gap-2 w-full">
                                {(user.selectedEvents ||[]).map((evt, evIdx) => (
                                  <span
                                    key={evIdx}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-purple-500/40 bg-purple-900/30 text-[10px] sm:text-[11px] text-purple-100 font-orbitron tracking-wide"
                                  >
                                    <span className="h-1.5 w-1.5 rounded-full bg-pink-400 shrink-0" />
                                    {evt.name}
                                  </span>
                                ))}
                                {(user.selectedEvents ||[]).length === 0 && (
                                  <span className="text-red-400 text-xs italic">No events selected</span>
                                )}
                              </div>
                            </td>
                            
                            <td className="py-4 px-4 text-center align-top whitespace-nowrap">
                              <span className="text-[11px] font-orbitron font-semibold px-3 py-1.5 rounded-full border border-purple-500 text-purple-200 bg-purple-500/5">
                                ₹{user.paymentAmount || 0}
                              </span>
                            </td>
                            <td className="py-4 px-4 text-center align-top whitespace-nowrap">
                              <span className={`text-[11px] font-orbitron font-semibold px-3 py-1.5 rounded-full border ${
                                user.paymentStatus === 'Paid'
                                  ? 'border-green-400 text-green-300 bg-green-500/10'
                                  : user.paymentStatus === 'Failed'
                                    ? 'border-red-400 text-red-300 bg-red-500/10'
                                    : 'border-yellow-400 text-yellow-300 bg-yellow-500/10'
                              }`}>
                                {user.paymentStatus || 'Pending'}
                              </span>
                            </td>
                            <td className="py-4 px-4 text-center align-top whitespace-nowrap">
                              <span className={`text-[11px] font-orbitron font-semibold px-3 py-1.5 rounded-full border ${
                                user.status === 'active'
                                  ? 'border-green-400 text-green-300 bg-green-500/10'
                                  : 'border-red-400 text-red-300 bg-red-500/10'
                              }`}>
                                {user.status === 'active' ? 'Active' : 'Inactive'}
                              </span>
                            </td>
                            <td className="py-4 px-4 text-center align-top">
                              <button
                                onClick={() => toggleUserStatus(user)}
                                className={`text-[10px] sm:text-[11px] font-semibold tracking-widest px-3 py-1.5 rounded-full border transition whitespace-nowrap ${
                                  user.status === 'active'
                                    ? 'text-red-300 border-red-400 hover:bg-red-500/20 hover:border-red-300'
                                    : 'text-green-300 border-green-400 hover:bg-green-500/20 hover:border-green-300'
                                }`}
                              >
                                {user.status === 'active' ? 'Mark Inactive' : 'Reactivate'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  </div>
                  <PaginationControls
                    pagination={dbStatusPagination}
                    onPageChange={setDbStatusPage}
                    noun="records"
                  />
                  {dbStatusDisplayData.length === 0 && (
                    <div className="text-center py-10 text-gray-500 italic border border-purple-500/30 rounded-lg mt-2">No records match the current filters.</div>
                  )}
                </div>
              </div>
            )}

            {/* REGISTRATIONS TAB (REPORTS) */}
            {activeTab === 'reports' && (
              <div className="w-full space-y-8">
                
                {/* Export & Filter Options Card */}
                <div className="bg-[#130720]/80 backdrop-blur-xl border border-purple-500/20 p-6 rounded-2xl shadow-2xl relative z-50">
                  <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-white">
                    <Filter size={20} className="text-purple-400" /> Export & Filter Options
                  </h3>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                    <div className="md:col-span-3 lg:col-span-2">
                      <label className="text-xs text-purple-300 uppercase tracking-widest block mb-2 font-bold">Search</label>
                      <input
                        type="text"
                        placeholder="Name, email, phone, PID..."
                        className="w-full bg-[#0a0412] border border-purple-500/30 text-white px-3 py-2.5 rounded-lg focus:outline-none focus:border-pink-500 text-sm"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="text-xs text-purple-300 uppercase tracking-widest block mb-2 font-bold">Event Department</label>
                      <select
                        className="w-full bg-[#0a0412] border border-purple-500/30 text-white px-3 py-2.5 rounded-lg focus:border-pink-500 outline-none text-sm cursor-pointer"
                        value={selectedDept}
                        onChange={(e) => setSelectedDept(e.target.value)}
                      >
                        <option value="All">All</option>
                        {departments.map(d => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs text-purple-300 uppercase tracking-widest block mb-2 font-bold">Status</label>
                      <select
                        className="w-full bg-[#0a0412] border border-purple-500/30 text-white px-3 py-2.5 rounded-lg focus:border-pink-500 outline-none text-sm cursor-pointer"
                        value={selectedStatus}
                        onChange={(e) => setSelectedStatus(e.target.value)}
                      >
                        <option value="All">All</option>
                        <option value="Paid">Paid</option>
                        <option value="Pending">Pending</option>
                        <option value="Failed">Failed</option>
                      </select>
                    </div>

                    <div className="relative" ref={eventsRef}>
                      <label className="text-xs text-purple-300 uppercase tracking-widest block mb-2 font-bold">
                        Filter by Events
                      </label>
                      <button
                        type="button"
                        onClick={() => setEventsOpen(prev => !prev)}
                        className="w-full text-left bg-[#0a0412] border border-purple-500/30 hover:border-purple-500/60 text-white px-3 py-2.5 rounded-lg focus:border-pink-500 outline-none text-sm cursor-pointer flex items-center justify-between transition-all shadow-sm"
                      >
                        <span className="truncate font-medium text-white block w-full pr-2 text-sm">
                          {selectedEvents.includes('All') 
                            ? 'All Events Selected' 
                            : `${selectedEvents.length} Selected`}
                        </span>
                        <span className={`text-purple-400 text-xs ml-auto transition-transform duration-200 ${eventsOpen ? 'rotate-180' : ''}`}>
                          <ChevronDown size={14} />
                        </span>
                      </button>

                      {eventsOpen && (
                        <div className="absolute z-[100] mt-1 left-0 sm:left-auto sm:right-0 w-[300px] bg-[#0a0412] border border-purple-500/50 rounded-lg shadow-2xl flex flex-col max-h-[300px] overflow-hidden">
                          <div className="p-2 border-b border-purple-500/20 bg-[#1a0b2e]">
                            <div className="relative">
                              <Search className="absolute left-2 top-2 text-gray-400 w-3 h-3" />
                              <input
                                type="text"
                                placeholder="Find event..."
                                className="w-full bg-[#05020a] border border-purple-500/30 text-white pl-7 pr-2 py-1.5 rounded text-xs focus:border-pink-500 outline-none"
                                onClick={(e) => e.stopPropagation()} 
                                value={eventSearchTerm}
                                onChange={(e) => setEventSearchTerm(e.target.value)}
                              />
                            </div>
                          </div>
                          <div className="overflow-y-auto custom-scrollbar p-1">
                            <label className="flex items-center gap-2 px-2 py-2 hover:bg-purple-600/20 rounded cursor-pointer transition-colors mb-1">
                              <div className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${selectedEvents.includes('All') ? 'bg-pink-600 border-pink-600' : 'border-gray-600'}`}>
                                {selectedEvents.includes('All') && <Check size={12} className="text-white" />}
                              </div>
                              <input
                                type="checkbox"
                                checked={selectedEvents.includes('All')}
                                onChange={() => setSelectedEvents(['All'])}
                                className="hidden"
                              />
                              <span className="text-xs font-bold text-white">Select All Events</span>
                            </label>
                            <div className="h-[1px] bg-purple-500/20 my-1 mx-2"></div>
                            {filteredDropdownEvents.map((ev) => (
                              <label key={ev} className="flex items-start gap-2 px-2 py-2 hover:bg-purple-600/10 rounded cursor-pointer transition-colors group">
                                <div className={`mt-0.5 w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-all ${
                                  selectedEvents.includes(ev) 
                                    ? 'bg-purple-600 border-purple-600 group-hover:bg-purple-500' 
                                    : 'border-gray-600 group-hover:border-purple-400'
                                }`}>
                                  {selectedEvents.includes(ev) && <Check size={12} className="text-white" />}
                                </div>
                                <input
                                  type="checkbox"
                                  checked={selectedEvents.includes(ev)}
                                  onChange={() => {
                                    setSelectedEvents(prev => {
                                      if (prev.includes('All')) return [ev];
                                      if (prev.includes(ev)) {
                                        const next = prev.filter(x => x !== ev);
                                        return next.length === 0 ? ['All'] : next;
                                      }
                                      return [...prev, ev];
                                    });
                                  }}
                                  className="hidden"
                                />
                                <span className={`text-xs leading-snug break-words w-full ${selectedEvents.includes(ev) ? 'text-white font-medium' : 'text-gray-400'}`}>
                                  {ev}
                                </span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="text-xs text-purple-300 uppercase tracking-widest block mb-2 font-bold">Count</label>
                      <select
                        className="w-full bg-[#0a0412] border border-purple-500/30 text-white px-3 py-2.5 rounded-lg focus:border-pink-500 outline-none text-sm cursor-pointer"
                        value={selectedEventCount}
                        onChange={(e) => setSelectedEventCount(e.target.value)}
                      >
                        <option value="All">All</option>
                        <option value="none">0</option>
                        {Array.from({ length: 19 }, (_, i) => i + 1).map(num => (
                          <option key={num} value={num}>{num}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  
                  <div className="mt-5 pt-4 border-t border-purple-500/20 flex flex-col sm:flex-row justify-between items-center gap-4">
                    <p className="text-xs text-gray-400 flex items-center gap-2">
                      <span>📊 Records Found: <strong className="text-white">{displayData.length}</strong></span>
                    </p>
                    <button
                      onClick={handleExport}
                      className="w-full sm:w-auto bg-gradient-to-r from-green-600 to-green-700 hover:from-green-500 hover:to-green-600 text-white font-bold py-2.5 px-6 rounded-lg shadow-lg flex items-center justify-center gap-2 transition-all transform hover:scale-[1.02] text-sm tracking-wide whitespace-nowrap"
                    >
                      <Download size={16} /> EXPORT DATA
                    </button>
                  </div>
                </div>

                {/* Registrations Table */}
                <div className="bg-[#130720]/80 backdrop-blur-xl border border-purple-500/20 p-4 sm:p-6 rounded-2xl shadow-2xl relative z-0 flex flex-col w-full">
                  <h3 className="text-lg font-bold mb-4 text-purple-200">Registrations List</h3>
                  
                  {/* CRITICAL FIX: Overflow container directly bounding the table */}
                  <div className="w-full overflow-x-auto rounded-lg border border-purple-500/30 bg-[#0a0412] custom-scrollbar pb-1">
                    <table className="w-full min-w-[1420px] text-xs md:text-sm table-auto">
                      <thead className="border-b border-purple-500/30 bg-[#05020a]">
                        <tr className="text-purple-300">
                          <th className="text-left py-4 px-4 font-bold tracking-wider">Name</th>
                          <th className="text-left py-4 px-4 font-bold tracking-wider">PID</th>
                          <th className="text-left py-4 px-4 font-bold tracking-wider">Email</th>
                          <th className="text-left py-4 px-4 font-bold tracking-wider whitespace-nowrap">Phone</th>
                          <th className="text-left py-4 px-4 font-bold tracking-wider">Participant Dept</th>
                          <th className="text-left py-4 px-4 font-bold tracking-wider">Event Dept(s)</th>
                          <th className="text-center py-4 px-4 font-bold tracking-wider">Count</th>
                          <th className="text-left py-4 px-4 font-bold tracking-wider min-w-[350px]">Events Registered</th>
                          <th className="text-center py-4 px-4 font-bold tracking-wider">Amount</th>
                          <th className="text-center py-4 px-4 font-bold tracking-wider">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportsPagination.rows.map((user, idx) => {
                          const eventCount = user.selectedEvents?.length || 0;
                          return (
                            <tr
                              key={`${user._id || user.email || user.pid || 'reg'}-${idx}`}
                              className="border-b border-purple-500/10 hover:bg-purple-500/5 transition-colors"
                            >
                              <td className="py-4 px-4 font-medium text-white align-top">{user.name}</td>
                              <td className="py-4 px-4 text-cyan-300 font-mono align-top whitespace-nowrap">{user.pid || '-'}</td>
                              <td className="py-4 px-4 text-gray-300 align-top">{user.email}</td>
                              <td className="py-4 px-4 text-cyan-200 font-mono align-top whitespace-nowrap">{user.phone || '-'}</td>
                              <td className="py-4 px-4 text-gray-400 align-top">{user.department}</td>
                              <td className="py-4 px-4 align-top">
                                <div className="flex flex-wrap gap-2">
                                  {(user.eventDepartments || []).length > 0 ? (
                                    (user.eventDepartments || []).map((dept) => (
                                      <span
                                        key={`${user._id || user.email || user.pid}-${dept}`}
                                        className="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-200"
                                      >
                                        {dept}
                                      </span>
                                    ))
                                  ) : (
                                    <span className="text-red-400 text-xs italic">No mapped dept</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-4 px-4 text-center align-top">
                                <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full font-bold text-xs border ${
                                  eventCount === 0 
                                    ? 'bg-red-500/10 border-red-500/50 text-red-400' 
                                    : 'bg-blue-500/10 border-blue-500/50 text-blue-400'
                                }`}>
                                  {eventCount}
                                </span>
                              </td>
                              <td className="py-4 px-4 align-top">
                                <div className="flex flex-wrap gap-2 w-full">
                                  {user.selectedEvents && user.selectedEvents.length > 0 ? (
                                    user.selectedEvents.map((e, idx) => (
                                      <div 
                                        key={idx} 
                                        className="bg-[#2a1b3d] border border-purple-500/30 text-purple-100 px-2.5 py-1.5 rounded-lg text-xs shadow-sm flex items-center gap-2 hover:bg-[#35224d] transition-colors"
                                      >
                                        <span className="w-1.5 h-1.5 rounded-full bg-purple-500 shrink-0"></span>
                                        <span className="leading-snug">{e.name}</span>
                                      </div>
                                    ))
                                  ) : (
                                    <span className="text-red-400 text-xs italic">No events selected</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-4 px-4 text-center text-purple-300 font-mono align-top whitespace-nowrap">
                                ₹{user.paymentAmount || 0}
                              </td>
                              <td className="py-4 px-4 text-center align-top whitespace-nowrap">
                                <StatusBadge status={user.paymentStatus} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <PaginationControls
                    pagination={reportsPagination}
                    onPageChange={setReportsPage}
                    noun="registrations"
                  />
                  
                  {displayData.length === 0 && (
                      <div className="text-center py-10 text-gray-500 italic border border-purple-500/30 rounded-lg mt-2">No registrations found matching the current filters.</div>
                  )}
                </div>
              </div>
            )}

            {/* QR SCANNER TAB */}
            {activeTab === 'qr-scanner' && <QrScannerPanel />}

            {/* --- ATTENDANCE TAB --- */}
            {activeTab === 'attendance' && (
              <div className="w-full space-y-6">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-[#130720]/80 border border-purple-500/20 p-5 rounded-2xl">
                  <h3 className="text-xl font-bold flex items-center gap-2 text-white">
                    <CalendarCheck className="text-green-400" /> Attendance Marking
                  </h3>
                  <div className="flex flex-wrap gap-3 items-center w-full sm:w-auto">
                    <input
                      type="text"
                      placeholder="Filter name/email..."
                      className="bg-[#0a0412] border border-purple-500/30 text-white px-4 py-2.5 rounded-lg focus:outline-none focus:border-pink-500 text-sm w-full sm:w-auto max-w-xs flex-1"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                    <button
                      onClick={handleExportAttendance}
                      className="bg-green-600 hover:bg-green-700 text-white font-bold px-4 py-2.5 rounded-lg flex items-center justify-center gap-2 text-sm shadow-lg w-full sm:w-auto whitespace-nowrap transition"
                    >
                      <Download size={16} /> Export
                    </button>
                    <button
                      onClick={handleSaveAttendance}
                      className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2.5 rounded-lg flex items-center justify-center gap-2 text-sm shadow-lg w-full sm:w-auto whitespace-nowrap transition"
                    >
                      Save Attendance
                    </button>
                  </div>
                </div>

                <div className="bg-[#130720]/80 backdrop-blur-xl border border-purple-500/20 p-6 rounded-2xl shadow-2xl overflow-hidden">
                  <div className="w-full overflow-x-auto rounded-lg border border-purple-500/30 custom-scrollbar">
                    <table className="w-full min-w-[800px] text-sm">
                      <thead className="border-b border-purple-500/30 bg-[#0a0412]">
                        <tr className="text-purple-300">
                          <th className="text-left py-4 px-4 font-bold tracking-wider">Name & Email</th>
                          <th className="text-left py-4 px-4 font-bold tracking-wider">Dept</th>
                          <th className="text-center py-4 px-4 font-bold tracking-wider">Day 1 <br/><span className="text-[10px] text-gray-400 font-normal">Mar 25 (Pre)</span></th>
                          <th className="text-center py-4 px-4 font-bold tracking-wider">Day 2 <br/><span className="text-[10px] text-gray-400 font-normal">Mar 26 (Main)</span></th>
                          <th className="text-center py-4 px-4 font-bold tracking-wider">Day 3 <br/><span className="text-[10px] text-gray-400 font-normal">Mar 27 (Main)</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {attendancePagination.rows.map((user, idx) => (
                          <tr key={idx} className="border-b border-purple-500/10 hover:bg-purple-500/5 transition-colors">
                            <td className="py-3 px-4">
                              <div className="font-medium text-white">{user.name}</div>
                              <div className="text-xs text-gray-400">{user.email}</div>
                            </td>
                            <td className="py-3 px-4 text-gray-300">{user.department}</td>
                            
                            {['day1', 'day2', 'day3'].map(day => (
                              <td key={day} className="py-3 px-4 text-center">
                                <button
                                  onClick={() => handleAttendanceToggle(user._id, day)}
                                  className={`p-2 rounded-lg transition-all shadow-md flex items-center justify-center mx-auto w-10 h-10 border ${
                                    user.attendance?.[day]
                                      ? 'bg-green-500/20 border-green-500 text-green-400 hover:bg-green-500/30 scale-105'
                                      : 'bg-gray-800/50 border-gray-600 text-gray-500 hover:bg-gray-700'
                                  }`}
                                  title={`Toggle ${day}`}
                                >
                                  {user.attendance?.[day] ? <Check size={18} strokeWidth={3} /> : <X size={18} />}
                                </button>
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <PaginationControls
                    pagination={attendancePagination}
                    onPageChange={setAttendancePage}
                    noun="attendees"
                  />
                  {attendanceDisplayData.length === 0 && (
                      <div className="text-center py-10 text-gray-500 border border-purple-500/30 rounded-lg mt-2">No attendees match your search.</div>
                  )}
                </div>
              </div>
            )}
            
          </div> 
        </div> 
      </div>

      {/* MOBILE MENU DRAWER */}
      {isSidebarOpen && (
        <div className="fixed inset-0 z-[1050] flex lg:hidden">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity" onClick={() => setIsSidebarOpen(false)} />
          <div className="relative z-[1060] h-full w-[260px] bg-gradient-to-b from-[#1c082e] to-[#0a0412] shadow-2xl border-l border-white/10 flex flex-col transform transition-transform">
            <div className="px-5 py-6 border-b border-white/10 text-white flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.5em] text-white/70">Menu</p>
                <h3 className="text-xl font-bold tracking-wide leading-tight mt-1 text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-400">NEC Admin</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSidebarOpen(false)}
                className="text-white/60 hover:text-white transition-colors p-1"
              >
                <X size={24} />
                <span className="sr-only">Close admin menu</span>
              </button>
            </div>
            
            <div className="px-5 py-6 space-y-3 flex-1 overflow-y-auto custom-scrollbar">
              <AdminTabList
                activeTab={activeTab}
                onSelectTab={setActiveTab}
                onAfterSelect={() => setIsSidebarOpen(false)}
                className="space-y-3"
              />
            </div>
            
            <div className="px-5 pb-8 pt-4 border-t border-white/10">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex justify-center items-center gap-2 rounded-xl bg-red-500/20 text-red-400 border border-red-500/30 text-sm font-semibold uppercase tracking-widest py-3 hover:bg-red-500/30 transition"
              >
                <LogOut size={16} /> Logout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Adding custom scrollbar style globally (can also be done in index.css) */}
      <style dangerouslySetInnerHTML={{__html: `
        .custom-scrollbar::-webkit-scrollbar {
          height: 8px;
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(147, 51, 234, 0.1); 
          border-radius: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(147, 51, 234, 0.5); 
          border-radius: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(147, 51, 234, 0.8); 
        }
      `}} />
    </div>
  );
};

export default AdminDashboard;
