import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OverviewTab from "./components/OverviewTab";
import MembersTab from "./components/MembersTab";
import DepartmentsTab from "./components/DepartmentsTab";
import EventsTab from "./components/EventsTab";
import ContributionsTab from "./components/ContributionsTab";
import FinanceTab, { formatMoney } from "./components/FinanceTab";
import ExpensesTab from "./components/ExpensesTab";
import AssetsTab from "./components/AssetsTab";
import SecurityTab from "./components/SecurityTab";
import PushNotificationToggle from "./components/PushNotificationToggle";
import PlatformAdminConsole from "./components/PlatformAdminConsole";
import PublicAuthViews from "./components/PublicAuthViews";
import { listenForPushSubscriptionChanges } from "./pushNotifications";
import {
  MyProfileTab,
  MyContributionsTab,
  WelfareTab,
  BranchesTab,
  ReportsTab,
  AnnouncementsTab,
  RolesTab,
  WELLBEING_STATUS_LABELS,
} from "./components/PortalSecondaryTabs";
import {
  bulkPrintMemberPassesWindow,
  printMemberPassWindow,
} from "./utils/qrPrint";
import {
  filterVisibleEvents,
  sortEventsNewestFirst,
} from "./utils/eventFilters";
import { hasEventElapsed } from "./utils/formatters";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";
const IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour of inactivity
const LAST_CHURCH_SLUG_KEY = "vineyard_last_church_slug";

const VINEYARD_BG_URL =
  "https://images.unsplash.com/photo-1506377247377-2a5b3b417ebb?auto=format&fit=crop&w=1800&q=80";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const WELLBEING_STATUS_OPTIONS = Object.entries(WELLBEING_STATUS_LABELS).map(
  ([value, label]) => ({ value, label })
);

function formatApiErrorDetail(detail, status) {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    return detail
      .map((item) => {
        if (typeof item === "string") return item;
        const field = Array.isArray(item?.loc) ? item.loc.slice(1).join(".") : "";
        const msg = item?.msg || "Invalid value";
        return field ? `${field}: ${msg}` : msg;
      })
      .join("; ");
  }
  if (detail && typeof detail === "object") {
    if (typeof detail.msg === "string" && detail.msg.trim()) return detail.msg;
    try {
      return JSON.stringify(detail);
    } catch {
      return `Request failed (${status})`;
    }
  }
  return `Request failed (${status})`;
}

function syncLastChurchSlug(slug) {
  try {
    const normalized = String(slug || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (normalized) {
      localStorage.setItem(LAST_CHURCH_SLUG_KEY, normalized);
    }
    return normalized;
  } catch {
    return "";
  }
}

function normalizeIdArg(val) {
  if (typeof val === "string" || typeof val === "number") {
    return String(val).trim();
  }
  return "";
}

function pickFirstCreatedBranch(branchList) {
  if (!Array.isArray(branchList) || branchList.length === 0) return "";
  const sorted = [...branchList].sort((a, b) => {
    if (Boolean(a?.is_main) !== Boolean(b?.is_main)) {
      return a?.is_main ? -1 : 1;
    }
    const timeA = a?.created_at ? new Date(a.created_at).getTime() : Number.MAX_SAFE_INTEGER;
    const timeB = b?.created_at ? new Date(b.created_at).getTime() : Number.MAX_SAFE_INTEGER;
    if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
      return timeA - timeB;
    }
    return String(a?.name || "").localeCompare(String(b?.name || ""));
  });
  return sorted[0]?.id ? String(sorted[0].id) : "";
}

const ALL_PERMISSIONS = [
  "dashboard.view",
  "reports.view",
  "exports.download",
  "members.view",
  "members.write",
  "departments.view",
  "departments.write",
  "departments.assign_roles",
  "contributions.view",
  "contributions.write",
  "contributions.void",
  "expenses.view",
  "expenses.write",
  "expenses.void",
  "budgets.view",
  "budgets.write",
  "assets.view",
  "assets.write",
  "receipts.view",
  "events.view",
  "events.write",
  "attendance.checkin",
  "welfare.view",
  "welfare.escalate",
  "announcements.write",
  "users.manage",
  "roles.manage",
  "branches.manage",
  "categories.manage",
  "audit.view",
];

const FALLBACK_PERMS_BY_ROLE = {
  super_admin: ALL_PERMISSIONS,
  church_admin: ALL_PERMISSIONS,
  branch_admin: [
    "dashboard.view",
    "reports.view",
    "exports.download",
    "members.view",
    "members.write",
    "departments.view",
    "departments.write",
    "departments.assign_roles",
    "contributions.view",
    "contributions.write",
    "contributions.void",
    "expenses.view",
    "expenses.write",
    "expenses.void",
    "budgets.view",
    "budgets.write",
    "assets.view",
    "assets.write",
    "receipts.view",
    "events.view",
    "events.write",
    "attendance.checkin",
    "welfare.view",
    "welfare.escalate",
    "announcements.write",
    "users.manage",
  ],
  treasurer: [
    "dashboard.view",
    "reports.view",
    "exports.download",
    "members.view",
    "contributions.view",
    "contributions.write",
    "contributions.void",
    "expenses.view",
    "expenses.write",
    "expenses.void",
    "budgets.view",
    "budgets.write",
    "assets.view",
    "assets.write",
    "receipts.view",
  ],
  auditor: [
    "dashboard.view",
    "reports.view",
    "exports.download",
    "members.view",
    "contributions.view",
    "expenses.view",
    "budgets.view",
    "assets.view",
    "receipts.view",
    "audit.view",
  ],
  member: [
    "dashboard.view",
    "receipts.view",
    "events.view",
    "attendance.checkin",
    "welfare.view",
  ],
};

const EMPTY_MEMBER_FORM = {
  branch_id: "",
  user_id: "",
  family_id: "",
  family_role: "",
  first_name: "",
  other_names: "",
  last_name: "",
  country_code: "+233",
  phone: "",
  email: "",
  gender: "",
  date_of_birth: "",
  address: "",
  emergency_contact_name: "",
  emergency_contact_country_code: "+233",
  emergency_contact_phone: "",
  membership_status: "active",
  inactive_reason: "",
};

const DEPT_LEADER_ROLES = new Set(["hod", "assistant_hod"]);
const CHURCH_WIDE_ROLES = new Set(["super_admin", "church_admin"]);
const ADMIN_ROLE_NAMES = new Set(["super_admin", "church_admin", "branch_admin"]);
const DEPT_VIEW_PERM_NAMES = new Set(["departments.view", "department.view"]);

function hasDeptViewPermission(userProfile, roleNameFallback = "") {
  const normalizedRole = String(
    userProfile?.role_name || userProfile?.role || roleNameFallback || ""
  )
    .trim()
    .toLowerCase();
  if (ADMIN_ROLE_NAMES.has(normalizedRole)) return true;

  if (Array.isArray(userProfile?.permissions) && userProfile.permissions.length > 0) {
    return userProfile.permissions.some((p) =>
      DEPT_VIEW_PERM_NAMES.has(String(p || "").trim().toLowerCase())
    );
  }

  const fallback = FALLBACK_PERMS_BY_ROLE[normalizedRole] || [];
  return fallback.some((p) => DEPT_VIEW_PERM_NAMES.has(String(p || "").trim().toLowerCase()));
}

function SpinnerIcon({ className = "w-4 h-4" }) {
  return (
    <svg
      className={`animate-spin ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
      />
    </svg>
  );
}

function decodeJwtPayload(token) {
  try {
    const part = token.split(".")[1];
    if (!part) return {};
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(normalized));
  } catch {
    return {};
  }
}

function isPlatformPortalUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("platform_admin") === "1") return true;
    const cleanPath = (window.location.pathname || "").replace(/\/+$/, "").toLowerCase();
    return cleanPath === "/platform" || cleanPath === "/platform-admin";
  } catch {
    return false;
  }
}

function getResetTokenFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get("reset_token") || "").trim();
    if (raw) return raw;
    if (window.location.pathname.toLowerCase().includes("reset-password")) {
      const tokenFromQuery = (params.get("token") || "").trim();
      if (tokenFromQuery) return tokenFromQuery;
      const segments = window.location.pathname.split("/").filter(Boolean);
      const last = segments[segments.length - 1] || "";
      if (last && last.toLowerCase() !== "reset-password") {
        return decodeURIComponent(last).trim();
      }
    }
  } catch {
    // ignore URL parse errors
  }
  return "";
}

function getInviteTokenFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("reset_token")) return "";
    if (window.location.pathname.toLowerCase().includes("reset-password")) return "";

    const raw = (params.get("token") || params.get("invite_token") || "").trim();
    if (raw) return raw;
    if (window.location.pathname.toLowerCase().includes("set-password")) {
      const segments = window.location.pathname.split("/").filter(Boolean);
      const last = segments[segments.length - 1] || "";
      if (last && last.toLowerCase() !== "set-password") {
        return decodeURIComponent(last).trim();
      }
    }
  } catch {
    // ignore URL parse errors
  }
  return "";
}

function getUsherParamsFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const eventId = (params.get("checkin_event") || "").trim();
    const eventToken = (params.get("checkin_token") || "").trim();
    if (eventId && eventToken) {
      return { eventId, eventToken };
    }
  } catch {
    // ignore URL parse errors
  }
  return null;
}

function getMemberJoinParamsFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const churchId = (params.get("join_church") || "").trim();
    const branchId = (params.get("branch") || "").trim();
    const churchName = (params.get("church_name") || "").trim();
    const churchSlug = (params.get("church_slug") || params.get("slug") || "")
      .trim()
      .toLowerCase();
    if (churchId) {
      return { churchId, branchId, churchName, churchSlug };
    }
  } catch {
    // ignore URL parse errors
  }
  return null;
}

function formatMemberFullName(member) {
  if (!member) return "";
  const joined = [member.first_name, member.other_names, member.last_name]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(" ");
  return joined || String(member.full_name || "").trim();
}

function formatMemberPhone(countryCode, phone) {
  const num = String(phone || "").trim();
  if (!num) return "—";
  const cc = String(countryCode || "+233").trim();
  return cc ? `${cc} ${num}` : num;
}

function sortMembersAlphabetically(list) {
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
    const nameA = formatMemberFullName(a).toLowerCase();
    const nameB = formatMemberFullName(b).toLowerCase();
    return nameA.localeCompare(nameB);
  });
}

export default function App() {
  const [usherParams, setUsherParams] = useState(() => getUsherParamsFromUrl());
  const [usherEventInfo, setUsherEventInfo] = useState(null);
  const [usherEventError, setUsherEventError] = useState("");
  const memberJoinParams = useMemo(() => getMemberJoinParamsFromUrl(), []);
  const initialResetToken = useMemo(() => getResetTokenFromUrl(), []);
  const initialInviteToken = useMemo(
    () => (initialResetToken ? "" : getInviteTokenFromUrl()),
    [initialResetToken]
  );

  const [platformConsoleOpen, setPlatformConsoleOpen] = useState(() => isPlatformPortalUrl());
  const [inviteToken, setInviteToken] = useState(() => initialInviteToken);
  const [resetToken, setResetToken] = useState(() => initialResetToken);

  const [token, setToken] = useState(() => {
    try {
      localStorage.removeItem("vy_refresh_token");
      return localStorage.getItem("vy_access_token") || "";
    } catch {
      return "";
    }
  });
  const [sessionNotice, setSessionNotice] = useState("");
  const [isTabLoading, setIsTabLoading] = useState(false);

  const lastActivityRef = useRef(
    Number(localStorage.getItem("vy_last_activity")) || Date.now()
  );
  const refreshPromiseRef = useRef(null);
  const initialBranchInitializedRef = useRef(false);
  const sessionBootstrapKeyRef = useRef("");
  const lastTabLoadKeyRef = useRef("");

  const recordUserActivity = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem("vy_last_activity", String(now));
    } catch {
      // ignore storage errors
    }
  }, []);

  const clearUsherParamsFromUrl = useCallback(() => {
    setUsherParams(null);
    setUsherEventInfo(null);
    setUsherEventError("");
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("checkin_event");
      url.searchParams.delete("checkin_token");
      window.history.replaceState({}, document.title, url.toString());
    } catch {
      // ignore history errors
    }
  }, []);

  useEffect(() => {
    const syncUrlParams = () => {
      setUsherParams(getUsherParamsFromUrl());
    };
    window.addEventListener("popstate", syncUrlParams);
    return () => window.removeEventListener("popstate", syncUrlParams);
  }, []);

  const clearResetTokenFromUrl = useCallback(() => {
    setResetToken("");
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("reset_token");
      if (url.pathname.toLowerCase().includes("reset-password")) {
        url.searchParams.delete("token");
        url.pathname = "/";
      }
      window.history.replaceState({}, document.title, url.toString());
    } catch {
      // ignore history errors
    }
  }, []);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(() => {
    const saved = localStorage.getItem("vy_active_tab") || "overview";
    return saved === "security" ? "settings" : saved;
  });
  const [settingsSubTab, setSettingsSubTab] = useState("notifications");

  const [me, setMe] = useState(null);
  const [myProfile, setMyProfile] = useState(null);
  const [memberPortalSummary, setMemberPortalSummary] = useState(null);
  const [roles, setRoles] = useState([]);
  const [branches, setBranches] = useState([]);
  const [church, setChurch] = useState(null);

  // Overview + branch filter
  const [overviewBranchFilter, setOverviewBranchFilter] = useState("");
  const [summary, setSummary] = useState(null);
  const [recentContributions, setRecentContributions] = useState([]);
  const [recentContribCategoryFilter, setRecentContribCategoryFilter] = useState("");

  // Members & directory
  const [members, setMembers] = useState([]);
  const [familyGroups, setFamilyGroups] = useState([]);
  const [inactiveReasons, setInactiveReasons] = useState({});
  const [memberInviteLinks, setMemberInviteLinks] = useState({});
  const [latestCreatedInvite, setLatestCreatedInvite] = useState(null);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberBranchFilter, setMemberBranchFilter] = useState("");
  const [memberStatusFilter, setMemberStatusFilter] = useState("");
  const [memberForm, setMemberForm] = useState(EMPTY_MEMBER_FORM);
  const [memberModalMode, setMemberModalMode] = useState(null);
  const [editingMemberId, setEditingMemberId] = useState(null);
  const [viewedMember, setViewedMember] = useState(null);
  const [viewedMemberReadOnlyDept, setViewedMemberReadOnlyDept] = useState(false);
  const [viewedMemberDepts, setViewedMemberDepts] = useState([]);
  const [inactiveTargetMember, setInactiveTargetMember] = useState(null);
  const [inactiveReasonInput, setInactiveReasonInput] = useState("");
  const [inactiveError, setInactiveError] = useState("");
  const [reactivatingMemberId, setReactivatingMemberId] = useState("");
  const [memberMsg, setMemberMsg] = useState("");
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState("");
  const [importedFileName, setImportedFileName] = useState("");
  const [importCreateInvites, setImportCreateInvites] = useState(true);
  const [importResult, setImportResult] = useState(null);
  const [importingMembers, setImportingMembers] = useState(false);

  // Departments & workspace
  const [departments, setDepartments] = useState([]);
  const [deptCauses, setDeptCauses] = useState([]);
  const [deptContributions, setDeptContributions] = useState([]);
  const [leaderDeptIds, setLeaderDeptIds] = useState(() => new Set());
  const [assignedDeptIds, setAssignedDeptIds] = useState(() => new Set());
  const [workspaceDeptId, setWorkspaceDeptId] = useState("");
  const [deptModalMode, setDeptModalMode] = useState(null);
  const [newDeptBranchId, setNewDeptBranchId] = useState("");
  const [newDeptName, setNewDeptName] = useState("");
  const [newDeptDesc, setNewDeptDesc] = useState("");
  const [assignMemberId, setAssignMemberId] = useState("");
  const [assignDeptId, setAssignDeptId] = useState("");
  const [assignDeptRole, setAssignDeptRole] = useState("hod");
  const [assignPrimary, setAssignPrimary] = useState(true);
  const [projectBranchId, setProjectBranchId] = useState("");
  const [projectDeptId, setProjectDeptId] = useState("");
  const [projectTitle, setProjectTitle] = useState("");
  const [projectDesc, setProjectDesc] = useState("");
  const [projectTarget, setProjectTarget] = useState("0.00");
  const [selectedDeptId, setSelectedDeptId] = useState("");
  const [deptWorkspace, setDeptWorkspace] = useState(null);
  const [deptMsg, setDeptMsg] = useState("");

  // Events & attendance
  const [events, setEvents] = useState([]);
  const [eventsViewMode, setEventsViewMode] = useState("upcoming");
  const [includeExpiredEvents, setIncludeExpiredEvents] = useState(false);
  const [memberAttendanceByEventId, setMemberAttendanceByEventId] = useState({});
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [eventLockedDeptId, setEventLockedDeptId] = useState("");
  const [eventBranchId, setEventBranchId] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventType, setEventType] = useState("service");
  const [eventDeptId, setEventDeptId] = useState("");
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventStartTime, setEventStartTime] = useState("");
  const [eventNotes, setEventNotes] = useState("");
  const [selectedEventId, setSelectedEventId] = useState("");
  const [openAttendanceSheetEventId, setOpenAttendanceSheetEventId] = useState("");
  const [sheetTargetEvent, setSheetTargetEvent] = useState(null);
  const [returnToDeptWorkspaceId, setReturnToDeptWorkspaceId] = useState("");
  const [eventAttendance, setEventAttendance] = useState([]);
  const [attendeeSearch, setAttendeeSearch] = useState("");
  const [attendeeStatusFilter, setAttendeeStatusFilter] = useState("");
  const [manualMemberId, setManualMemberId] = useState("");
  const [manualStatus, setManualStatus] = useState("present");
  const [qrCameraOpen, setQrCameraOpen] = useState(false);
  const [memberQrPayloadInput, setMemberQrPayloadInput] = useState("");
  const [scanStatus, setScanStatus] = useState("present");
  const [truancyStreakFilter, setTruancyStreakFilter] = useState(2);
  const [truantMembers, setTruantMembers] = useState([]);
  const [attendanceMsg, setAttendanceMsg] = useState("");

  // Welfare
  const [welfareReports, setWelfareReports] = useState([]);
  const [welfareModalOpen, setWelfareModalOpen] = useState(false);
  const [welfareBranchId, setWelfareBranchId] = useState("");
  const [welfareRecipientType, setWelfareRecipientType] = useState("welfare_officer");
  const [welfareDeptId, setWelfareDeptId] = useState("");
  const [welfareMemberId, setWelfareMemberId] = useState("");
  const [welfareSummary, setWelfareSummary] = useState("");
  const [welfareCategory] = useState("general_care");
  const [wellbeingStatus, setWellbeingStatus] = useState("needs_support");
  const [welfareDetails, setWelfareDetails] = useState("");
  const [welfareMsg, setWelfareMsg] = useState("");

  // Branches & church settings
  const [newBranchName, setNewBranchName] = useState("");
  const [newBranchAddress, setNewBranchAddress] = useState("");
  const [newBranchPhone, setNewBranchPhone] = useState("");
  const [newBranchCurrency, setNewBranchCurrency] = useState("GHS");
  const [newBranchTimezone, setNewBranchTimezone] = useState("");
  const [newBranchIsMain, setNewBranchIsMain] = useState(false);
  const [editingBranchId, setEditingBranchId] = useState("");
  const [editBranchName, setEditBranchName] = useState("");
  const [editBranchAddress, setEditBranchAddress] = useState("");
  const [editBranchPhone, setEditBranchPhone] = useState("");
  const [editBranchCurrency, setEditBranchCurrency] = useState("GHS");
  const [editBranchTimezone, setEditBranchTimezone] = useState("");
  const [editBranchIsMain, setEditBranchIsMain] = useState(false);
  const [editBranchStatus, setEditBranchStatus] = useState("active");
  const [churchNameInput, setChurchNameInput] = useState("");
  const [churchCurrencyInput, setChurchCurrencyInput] = useState("GHS");
  const [churchTimezoneInput, setChurchTimezoneInput] = useState("Africa/Accra");
  const [churchAddressInput, setChurchAddressInput] = useState("");
  const [churchPhoneInput, setChurchPhoneInput] = useState("");
  const [planNameInput, setPlanNameInput] = useState("pilot");
  const [billingStatusInput, setBillingStatusInput] = useState("active");
  const [branchSettingsMsg, setBranchSettingsMsg] = useState("");

  // Contributions & receipts
  const [contributions, setContributions] = useState([]);
  const [contribMemberFilter, setContribMemberFilter] = useState("");
  const [contribCategoryFilter, setContribCategoryFilter] = useState("");
  const [myContributions, setMyContributions] = useState([]);
  const [myReceipts, setMyReceipts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [contribModalMode, setContribModalMode] = useState(null);
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [receiptModalData, setReceiptModalData] = useState(null);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryDesc, setNewCategoryDesc] = useState("");
  const [newCategoryShowOnMemberDashboard, setNewCategoryShowOnMemberDashboard] = useState(true);
  const [contribBranchId, setContribBranchId] = useState("");
  const [contribCategoryId, setContribCategoryId] = useState("");
  const [contribMemberId, setContribMemberId] = useState("");
  const [contributorName, setContributorName] = useState("");
  const [contribAmount, setContribAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [transactionDate, setTransactionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [referenceNumber, setReferenceNumber] = useState("");
  const [contribNotes, setContribNotes] = useState("");
  const [contribMsg, setContribMsg] = useState("");

  // Finance & expenses
  const [financeSummary, setFinanceSummary] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [expenseCategories, setExpenseCategories] = useState([]);
  const [expenseCategoryId, setExpenseCategoryId] = useState("");
  const [expenseCategoryModalOpen, setExpenseCategoryModalOpen] = useState(false);
  const [newExpenseCategoryName, setNewExpenseCategoryName] = useState("");
  const [newExpenseCategoryDesc, setNewExpenseCategoryDesc] = useState("");
  const [financeBranchFilter, setFinanceBranchFilter] = useState("");
  const [financeStatusFilter, setFinanceStatusFilter] = useState("all");
  const [financePeriodPreset, setFinancePeriodPreset] = useState("all");
  const [financeStartDate, setFinanceStartDate] = useState("");
  const [financeEndDate, setFinanceEndDate] = useState("");
  const [financeMsg, setFinanceMsg] = useState("");
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expenseBranchId, setExpenseBranchId] = useState("");
  const [expenseDepartmentId, setExpenseDepartmentId] = useState("");
  const [expenseTitle, setExpenseTitle] = useState("");
  const [expensePayeeName, setExpensePayeeName] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expensePaymentMethod, setExpensePaymentMethod] = useState("cash");
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expenseReference, setExpenseReference] = useState("");
  const [expenseNotes, setExpenseNotes] = useState("");

  // Reports & audits
  const [reportType, setReportType] = useState("monthly");
  const [reportBranchFilter, setReportBranchFilter] = useState("");
  const [reportResult, setReportResult] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditFilter, setAuditFilter] = useState("");
  const [reportMsg, setReportMsg] = useState("");

  // Roles & users
  const [users, setUsers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedUserRoleId, setSelectedUserRoleId] = useState("");
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [newRolePerms, setNewRolePerms] = useState(["dashboard.view", "welfare.view"]);
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [editRolePerms, setEditRolePerms] = useState([]);
  const [editRoleDesc, setEditRoleDesc] = useState("");
  const [roleStatusMsg, setRoleStatusMsg] = useState("");

  // Announcements
  const [announcements, setAnnouncements] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [announcementScopeFilter, setAnnouncementScopeFilter] = useState("all");
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [postBranchId, setPostBranchId] = useState("");
  const [postDeptId, setPostDeptId] = useState("");
  const [postCategory, setPostCategory] = useState("announcement");
  const [postTitle, setPostTitle] = useState("");
  const [scriptureRef, setScriptureRef] = useState("");
  const [scriptureText, setScriptureText] = useState("");
  const [flierUrl, setFlierUrl] = useState("");
  const [postBody, setPostBody] = useState("");
  const [editingPostId, setEditingPostId] = useState(null);
  const [commentDrafts, setCommentDrafts] = useState({});
  const [feedMsg, setFeedMsg] = useState("");

  useEffect(() => {
    if (activeTab) {
      localStorage.setItem("vy_active_tab", activeTab);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!token || !usherParams?.eventId || !usherParams?.eventToken) return;
    let cancelled = false;
    setUsherEventError("");
    fetch(
      `${API_BASE}/api/attendance/usher-event?event_id=${encodeURIComponent(
        usherParams.eventId
      )}&event_qr_token=${encodeURIComponent(usherParams.eventToken)}`
    )
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(formatApiErrorDetail(data.detail, res.status));
        }
        return data;
      })
      .then((data) => {
        if (!cancelled) {
          setUsherEventInfo(data);
          if (data?.event_id) {
            setSelectedEventId(String(data.event_id));
            setOpenAttendanceSheetEventId(String(data.event_id));
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setUsherEventError(err.message || "Unable to load usher check-in event.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, usherParams]);

  useEffect(() => {
    if (!token) return undefined;
    return listenForPushSubscriptionChanges();
  }, [token]);

  const jwtClaims = useMemo(() => decodeJwtPayload(token), [token]);

  const roleName = useMemo(() => {
    const fromMe = (me?.role_name || me?.role || "").toString().trim().toLowerCase();
    if (fromMe) return fromMe;
    const matched = roles.find((r) => String(r.id) === String(me?.role_id || jwtClaims.role_id));
    return (matched?.name || "").toString().trim().toLowerCase();
  }, [me, roles, jwtClaims]);

  const canSwitchDashboardBranches = CHURCH_WIDE_ROLES.has(roleName);

  const scopedBranchId = useMemo(() => {
    if (!roleName || CHURCH_WIDE_ROLES.has(roleName)) return "";
    return String(me?.branch_id || myProfile?.branch_id || jwtClaims.branch_id || "").trim();
  }, [roleName, me, myProfile, jwtClaims]);

  const isBranchScopedUser = Boolean(roleName && !CHURCH_WIDE_ROLES.has(roleName) && scopedBranchId);

  const effectiveSelectedBranchId = useMemo(() => {
    if (isBranchScopedUser && scopedBranchId) return scopedBranchId;
    if (canSwitchDashboardBranches) return String(overviewBranchFilter || "").trim();
    return "";
  }, [isBranchScopedUser, scopedBranchId, canSwitchDashboardBranches, overviewBranchFilter]);

  const permissions = useMemo(() => {
    if (Array.isArray(me?.permissions) && me.permissions.length > 0) {
      return new Set(me.permissions);
    }
    return new Set(FALLBACK_PERMS_BY_ROLE[roleName] || ["dashboard.view"]);
  }, [me, roleName]);

  const hasPermission = useCallback((perm) => permissions.has(perm), [permissions]);

  const isGlobalAdmin = ADMIN_ROLE_NAMES.has(roleName);
  const isAnyDeptLeader = leaderDeptIds.size > 0;
  const isStaffCheckInOperator =
    isGlobalAdmin ||
    roleName === "treasurer" ||
    roleName === "auditor" ||
    hasPermission("events.write") ||
    isAnyDeptLeader;

  const isDeptOnlyOperator = Boolean(
    isStaffCheckInOperator && !isGlobalAdmin && isAnyDeptLeader
  );

  const allowedDeptSet = useMemo(() => {
    const merged = new Set();
    for (const id of leaderDeptIds || []) merged.add(String(id));
    for (const id of assignedDeptIds || []) merged.add(String(id));
    return merged;
  }, [leaderDeptIds, assignedDeptIds]);

  const canViewDepartments =
    hasPermission("departments.view") ||
    hasPermission("department.view") ||
    isAnyDeptLeader ||
    assignedDeptIds.size > 0;

  const canManageRoles =
    roleName === "super_admin" || roleName === "church_admin" || hasPermission("roles.manage");

  const canManageBranchesAndChurch =
    roleName === "super_admin" ||
    roleName === "church_admin" ||
    hasPermission("branches.manage") ||
    hasPermission("roles.manage");

  const canViewAssets = hasPermission("assets.view") || hasPermission("assets.write");
  const canWriteAssets =
    isGlobalAdmin || roleName === "treasurer" || hasPermission("assets.write");

  const canManageDeptWorkspace = (deptId) => {
    if (
      isGlobalAdmin ||
      hasPermission("departments.write") ||
      hasPermission("departments.assign_roles")
    ) {
      return true;
    }
    if (!deptId) return isAnyDeptLeader;
    return leaderDeptIds.has(String(deptId));
  };

  const canEditAnnouncements =
    isGlobalAdmin || hasPermission("announcements.write") || isAnyDeptLeader;
  const canWriteMembers = isGlobalAdmin || hasPermission("members.write");
  const canWriteDepartments = isGlobalAdmin || hasPermission("departments.write");
  const canAssignDeptRoles =
    isGlobalAdmin || hasPermission("departments.assign_roles") || isAnyDeptLeader;

  const canWriteEvents =
    isGlobalAdmin || roleName === "treasurer" || hasPermission("events.write");

  const canWriteContributions =
    isGlobalAdmin || roleName === "treasurer" || hasPermission("contributions.write");

  const canViewAllContributions =
    canWriteContributions || roleName === "auditor" || hasPermission("contributions.view");

  const canManageCategories =
    isGlobalAdmin || roleName === "treasurer" || hasPermission("categories.manage");

  const canVoidContributions =
    isGlobalAdmin || roleName === "treasurer" || hasPermission("contributions.void");

  const canViewFinance =
    canViewAllContributions || hasPermission("expenses.view") || hasPermission("budgets.view");
  const canWriteFinance =
    canWriteContributions || hasPermission("expenses.write") || hasPermission("budgets.write");
  const canVoidFinance = canVoidContributions || hasPermission("expenses.void");

  const baseScopedEvents = useMemo(() => {
    const list = Array.isArray(events) ? events : [];
    const branchFiltered =
      canSwitchDashboardBranches && overviewBranchFilter
        ? list.filter(
            (ev) => String(ev?.branch_id || "") === String(overviewBranchFilter)
          )
        : list;

    const deptFiltered = isDeptOnlyOperator
      ? branchFiltered.filter((ev) => {
          const deptId = ev?.department_id ? String(ev.department_id) : "";
          return deptId && allowedDeptSet.has(deptId);
        })
      : branchFiltered;

    return filterVisibleEvents(deptFiltered, {
      isGlobalAdmin: Boolean(isGlobalAdmin),
      assignedDeptIds,
      leaderDeptIds,
      forAdminGeneralEventsTab: Boolean(isGlobalAdmin) && !isDeptOnlyOperator,
      includeExpiredOverOneMonth: true,
    });
  }, [
    events,
    canSwitchDashboardBranches,
    overviewBranchFilter,
    isDeptOnlyOperator,
    allowedDeptSet,
    isGlobalAdmin,
    assignedDeptIds,
    leaderDeptIds,
  ]);

  const pastEventsCount = useMemo(
    () => baseScopedEvents.filter((ev) => hasEventElapsed(ev)).length,
    [baseScopedEvents]
  );

  const visibleEvents = useMemo(() => {
    if (eventsViewMode === "past") {
      const pastOnly = baseScopedEvents.filter((ev) => hasEventElapsed(ev));
      if (includeExpiredEvents) return pastOnly;
      return filterVisibleEvents(pastOnly, {
        isGlobalAdmin: Boolean(isGlobalAdmin),
        assignedDeptIds,
        leaderDeptIds,
        forAdminGeneralEventsTab: Boolean(isGlobalAdmin) && !isDeptOnlyOperator,
        includeExpiredOverOneMonth: false,
      });
    }

    return baseScopedEvents.filter((ev) => !hasEventElapsed(ev));
  }, [
    baseScopedEvents,
    eventsViewMode,
    includeExpiredEvents,
    isGlobalAdmin,
    assignedDeptIds,
    leaderDeptIds,
    isDeptOnlyOperator,
  ]);

  const sortedEvents = useMemo(() => sortEventsNewestFirst(visibleEvents), [visibleEvents]);

  const selectedEventObj = useMemo(
    () => sortedEvents.find((ev) => String(ev.id) === String(selectedEventId)) || null,
    [sortedEvents, selectedEventId]
  );

  const filteredAttendees = useMemo(() => {
    return eventAttendance.filter((rec) => {
      if (attendeeStatusFilter && rec.status !== attendeeStatusFilter) return false;
      if (attendeeSearch.trim()) {
        const q = attendeeSearch.trim().toLowerCase();
        const nameMatch = (rec.member_name || "").toLowerCase().includes(q);
        const phoneMatch = (rec.member_phone || "").toLowerCase().includes(q);
        if (!nameMatch && !phoneMatch) return false;
      }
      return true;
    });
  }, [eventAttendance, attendeeSearch, attendeeStatusFilter]);

  const branchNameById = useMemo(() => {
    const map = {};
    for (const b of branches) {
      map[String(b.id)] = b.name;
    }
    return map;
  }, [branches]);

  const deptNameById = useMemo(() => {
    const map = {};
    for (const d of departments || []) {
      if (d?.id) map[String(d.id)] = d.name;
    }
    return map;
  }, [departments]);

  const branchCurrencyById = useMemo(() => {
    const fallback = (church?.currency || "GHS").toUpperCase();
    const map = {};
    for (const b of branches) {
      map[String(b.id)] = (b.currency || fallback).toUpperCase();
    }
    return map;
  }, [branches, church]);

  const getBranchCurrency = useCallback(
    (branchId, itemCurrency = null) => {
      if (branchId && branchCurrencyById[String(branchId)]) {
        return branchCurrencyById[String(branchId)];
      }
      if (itemCurrency) return String(itemCurrency).toUpperCase();
      return (church?.currency || "GHS").toUpperCase();
    },
    [branchCurrencyById, church]
  );

  const organizationName = useMemo(
    () => (church?.name || me?.church_name || "The VineYard").trim(),
    [church, me]
  );

  const activeBranchName = useMemo(() => {
    if (canSwitchDashboardBranches) {
      if (overviewBranchFilter && branchNameById[String(overviewBranchFilter)]) {
        return branchNameById[String(overviewBranchFilter)];
      }
      if (overviewBranchFilter === "") {
        return "All Branches";
      }
    }
    const targetBranchId =
      me?.branch_id || myProfile?.branch_id || jwtClaims.branch_id || "";
    if (targetBranchId && branchNameById[String(targetBranchId)]) {
      return branchNameById[String(targetBranchId)];
    }
    const mainBranch = branches.find((b) => b.is_main) || branches[0];
    return mainBranch?.name || "";
  }, [
    canSwitchDashboardBranches,
    overviewBranchFilter,
    me,
    myProfile,
    jwtClaims,
    branchNameById,
    branches,
  ]);

  const appBarTitle = useMemo(() => {
    const cName = (church?.name || me?.church_name || "").trim();
    if (cName) {
      return activeBranchName ? `${cName} (${activeBranchName})` : cName;
    }
    return activeBranchName || "The VineYard";
  }, [church, me, activeBranchName]);

  const categoryNameById = useMemo(() => {
    const map = {};
    for (const c of categories) {
      map[String(c.id)] = c.name;
    }
    return map;
  }, [categories]);

  useEffect(() => {
    if (!isBranchScopedUser || !scopedBranchId) return;
    setMemberForm((prev) =>
      prev.branch_id === scopedBranchId ? prev : { ...prev, branch_id: scopedBranchId }
    );
    setNewDeptBranchId((prev) => (prev === scopedBranchId ? prev : scopedBranchId));
    setProjectBranchId((prev) => (prev === scopedBranchId ? prev : scopedBranchId));
    setEventBranchId((prev) => (prev === scopedBranchId ? prev : scopedBranchId));
    setWelfareBranchId((prev) => (prev === scopedBranchId ? prev : scopedBranchId));
    setContribBranchId((prev) => (prev === scopedBranchId ? prev : scopedBranchId));
    setExpenseBranchId((prev) => (prev === scopedBranchId ? prev : scopedBranchId));
    setPostBranchId((prev) => (prev === scopedBranchId ? prev : scopedBranchId));
  }, [isBranchScopedUser, scopedBranchId]);

  function getDefaultBranchForCreate() {
    if (isBranchScopedUser && scopedBranchId) return scopedBranchId;
    if (canSwitchDashboardBranches && overviewBranchFilter) return String(overviewBranchFilter);
    return branches[0] ? String(branches[0].id) : "";
  }

  function renderLockedBranchField(branchId, label = "Branch") {
    const bName = branchNameById[String(branchId)] || branchId || "Assigned Branch";
    return (
      <div>
        <label className="block text-xs font-medium text-slate-700">{label}</label>
        <input
          type="text"
          readOnly
          aria-readonly="true"
          value={bName}
          className="mt-1 w-full border border-slate-200 bg-slate-50 text-slate-900 rounded-lg px-3 py-2 text-sm cursor-not-allowed"
        />
      </div>
    );
  }

  const clearSessionState = useCallback(async ({ notice = "" } = {}) => {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
    } catch {
      // ignore network logout error
    }
    localStorage.removeItem("vy_access_token");
    localStorage.removeItem("vy_refresh_token");
    localStorage.removeItem("vy_active_tab");
    localStorage.removeItem("vy_last_activity");
    initialBranchInitializedRef.current = false;
    sessionBootstrapKeyRef.current = "";
    lastTabLoadKeyRef.current = "";
    setToken("");
    setMe(null);
    setMyProfile(null);
    setMemberPortalSummary(null);
    setChurch(null);
    setBranches([]);
    setDepartments([]);
    setDeptCauses([]);
    setDeptContributions([]);
    setMembers([]);
    setFamilyGroups([]);
    setRoles([]);
    setUsers([]);
    setSummary(null);
    setFinanceSummary(null);
    setContributions([]);
    setRecentContributions([]);
    setExpenses([]);
    setAnnouncements([]);
    setAnnouncementScopeFilter("all");
    setEvents([]);
    setWelfareReports([]);
    setWelfareRecipientType("welfare_officer");
    setWelfareDeptId("");
    setWellbeingStatus("needs_support");
    setAuditLogs([]);
    setLeaderDeptIds(new Set());
    setAssignedDeptIds(new Set());
    setWorkspaceDeptId("");
    setOpenAttendanceSheetEventId("");
    setSheetTargetEvent(null);
    setReturnToDeptWorkspaceId("");
    setOverviewBranchFilter("");
    setFinanceBranchFilter("");
    setMemberBranchFilter("");
    setReportBranchFilter("");
    setExpenseCategories([]);
    setExpenseCategoryId("");
    setExpenseCategoryModalOpen(false);
    setNewExpenseCategoryName("");
    setNewExpenseCategoryDesc("");
    setViewedMemberReadOnlyDept(false);
    setCommentDrafts({});
    setActiveTab("overview");
    if (notice) {
      setSessionNotice(notice);
    }
  }, []);

  async function handleLogout() {
    setSessionNotice("");
    await clearSessionState();
  }

  const refreshSessionTokens = useCallback(async () => {
    const res = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      throw new Error("Session expired");
    }
    const data = await res.json();
    if (data?.access_token) {
      localStorage.setItem("vy_access_token", data.access_token);
      setToken(data.access_token);
    }
    return data?.access_token || null;
  }, []);

  const getFreshAccessToken = useCallback(async () => {
    if (!refreshPromiseRef.current) {
      refreshPromiseRef.current = (async () => {
        try {
          return await refreshSessionTokens();
        } finally {
          refreshPromiseRef.current = null;
        }
      })();
    }
    return refreshPromiseRef.current;
  }, [refreshSessionTokens]);

  const apiFetch = useCallback(
    async function apiFetchImpl(path, options = {}, retry = true) {
      const activeToken = options._overrideToken || token;
      const { _overrideToken, ...fetchOptions } = options;

      const res = await fetch(`${API_BASE}${path}`, {
        credentials: "include",
        ...fetchOptions,
        headers: {
          "Content-Type": "application/json",
          ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
          ...(fetchOptions.headers || {}),
        },
      });

      if (res.status === 401 && retry) {
        const idleMs = Date.now() - lastActivityRef.current;
        if (idleMs >= IDLE_TIMEOUT_MS) {
          await clearSessionState({
            notice: "You were signed out after 1 hour of inactivity. Please sign in again.",
          });
          throw new Error("Session expired due to 1 hour of inactivity. Please sign in again.");
        }

        try {
          const nextToken = await getFreshAccessToken();
          if (nextToken) {
            return apiFetchImpl(path, { ...options, _overrideToken: nextToken }, false);
          }
        } catch {
          await clearSessionState({
            notice: "Your session has expired. Please sign in again.",
          });
          throw new Error("Session expired. Please sign in again.");
        }
      }

      if (res.status === 204) return null;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(formatApiErrorDetail(data.detail, res.status));
      }
      return data;
    },
    [token, clearSessionState, getFreshAccessToken]
  );

  const fetchAnnouncements = useCallback(
    async (cat = categoryFilter, scope = announcementScopeFilter) => {
      const cleanCat = cat || "all";
      const cleanScope = scope || "all";
      if (cleanScope && cleanScope !== "all") {
        const qs = `?category=${encodeURIComponent(cleanCat)}&scope=${encodeURIComponent(cleanScope)}`;
        const scopedRows = await apiFetch(`/api/announcements${qs}`).catch(() => null);
        if (Array.isArray(scopedRows)) return scopedRows;
      }
      const fallbackRows = await apiFetch(
        `/api/announcements?category=${encodeURIComponent(cleanCat)}`
      ).catch(() => []);
      return Array.isArray(fallbackRows) ? fallbackRows : [];
    },
    [apiFetch, categoryFilter, announcementScopeFilter]
  );

  useEffect(() => {
    if (!token) return;
    recordUserActivity();

    const eventsList = ["pointerdown", "keydown", "scroll", "touchstart"];
    const onActivity = () => recordUserActivity();
    for (const ev of eventsList) {
      window.addEventListener(ev, onActivity, { passive: true });
    }

    const intervalId = window.setInterval(async () => {
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs >= IDLE_TIMEOUT_MS) {
        await clearSessionState({
          notice: "You were signed out after 1 hour of inactivity. Please sign in again.",
        });
        return;
      }

      const claims = decodeJwtPayload(token);
      const expSec = Number(claims?.exp || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      if (expSec > 0 && expSec - nowSec <= 180 && idleMs < 5 * 60 * 1000) {
        try {
          await refreshSessionTokens();
        } catch {
          await clearSessionState({
            notice: "Your session has expired. Please sign in again.",
          });
        }
      }
    }, 60 * 1000);

    return () => {
      window.clearInterval(intervalId);
      for (const ev of eventsList) {
        window.removeEventListener(ev, onActivity);
      }
    };
  }, [token, recordUserActivity, clearSessionState, refreshSessionTokens]);

  function applySessionTokens(data) {
    setSessionNotice("");
    setInviteToken("");
    setResetToken("");
    initialBranchInitializedRef.current = false;
    sessionBootstrapKeyRef.current = "";
    lastTabLoadKeyRef.current = "";
    recordUserActivity();

    const incomingChurchId = data?.user?.church_id ? String(data.user.church_id) : "";
    const prevChurchId = me?.church_id ? String(me.church_id) : "";
    if (incomingChurchId && prevChurchId && incomingChurchId !== prevChurchId) {
      setChurch(null);
      setBranches([]);
      setDepartments([]);
      setDeptCauses([]);
      setDeptContributions([]);
      setMembers([]);
      setFamilyGroups([]);
      setRoles([]);
      setUsers([]);
      setSummary(null);
      setFinanceSummary(null);
      setContributions([]);
      setRecentContributions([]);
      setExpenses([]);
      setAnnouncements([]);
      setEvents([]);
      setWelfareReports([]);
      setAuditLogs([]);
      setOverviewBranchFilter("");
      setFinanceBranchFilter("");
      setMemberBranchFilter("");
      setReportBranchFilter("");
    }

    const resolvedSlug = syncLastChurchSlug(data?.user?.church_slug);
    localStorage.setItem("vy_access_token", data.access_token);
    localStorage.removeItem("vy_refresh_token");
    setToken(data.access_token);
    if (data.user) {
      setMe(resolvedSlug ? { ...data.user, church_slug: resolvedSlug } : data.user);
    }
    const savedTab = localStorage.getItem("vy_active_tab");
    const resolvedTab = savedTab === "security" ? "settings" : savedTab;
    setActiveTab(resolvedTab || "overview");
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch {
      // ignore history errors
    }
  }

  const detectDepartmentAccess = useCallback(
    async (deptList, currentUserId, currentRoleName) => {
      if (!token || !Array.isArray(deptList) || deptList.length === 0) {
        setLeaderDeptIds(new Set());
        setAssignedDeptIds(new Set());
        return { leaderIds: new Set(), assignedIds: new Set() };
      }

      const normalizedRole = (currentRoleName || roleName || "").toString().trim().toLowerCase();
      const isStaff = [
        "super_admin",
        "church_admin",
        "branch_admin",
        "treasurer",
        "auditor",
      ].includes(normalizedRole);

      const foundLeaderIds = new Set();
      const foundAssignedIds = new Set();

      if (!isStaff) {
        for (const d of deptList) {
          foundAssignedIds.add(String(d.id));
        }
      }

      await Promise.all(
        deptList.map(async (d) => {
          const ws = await apiFetch(`/api/departments/${d.id}/workspace`).catch(() => null);
          if (!ws) return;
          foundAssignedIds.add(String(d.id));
          const deptRole = (ws.current_user_dept_role || "").toString().trim().toLowerCase();
          if (DEPT_LEADER_ROLES.has(deptRole)) {
            foundLeaderIds.add(String(d.id));
            return;
          }
          const matchedMember = (ws.members || []).find(
            (m) => currentUserId && String(m.user_id || "") === String(currentUserId)
          );
          if (matchedMember && DEPT_LEADER_ROLES.has((matchedMember.role || "").toLowerCase())) {
            foundLeaderIds.add(String(d.id));
          }
        })
      );

      setLeaderDeptIds(foundLeaderIds);
      setAssignedDeptIds(foundAssignedIds);
      return { leaderIds: foundLeaderIds, assignedIds: foundAssignedIds };
    },
    [token, roleName, apiFetch]
  );

  const loadMyProfile = useCallback(async () => {
    if (!token) return null;
    const [mem, mySum] = await Promise.all([
      apiFetch("/api/me/member").catch(() => null),
      apiFetch("/api/me/summary").catch(() => null),
    ]);
    if (mem && !mem.qr_payload && mem.id && mem.qr_token) {
      mem.qr_payload = `VY-MEM:${mem.id}:${mem.qr_token}`;
    }
    setMyProfile(mem);
    if (mySum) setMemberPortalSummary(mySum);
    return mem;
  }, [token, apiFetch]);

  const loadFamilyGroups = useCallback(
    async (branchId = "") => {
      if (!token) return [];
      const targetBranch = branchId || (isBranchScopedUser ? scopedBranchId : "");
      const qs = targetBranch ? `?branch_id=${encodeURIComponent(targetBranch)}` : "";
      const rows = await apiFetch(`/api/family-groups${qs}`).catch(() => []);
      const list = Array.isArray(rows) ? rows : [];
      setFamilyGroups(list);
      return list;
    },
    [token, isBranchScopedUser, scopedBranchId, apiFetch]
  );

  async function handleCreateFamilyGroup(payload) {
    setMemberMsg("");
    const branchTarget =
      (isBranchScopedUser && scopedBranchId) ||
      payload?.branch_id ||
      memberForm.branch_id ||
      memberBranchFilter ||
      (branches[0] ? String(branches[0].id) : null);
    const created = await apiFetch("/api/family-groups", {
      method: "POST",
      body: JSON.stringify({
        branch_id: branchTarget,
        family_name: String(payload?.family_name || "").trim(),
        notes: payload?.notes ? String(payload.notes).trim() : null,
      }),
    });
    await loadFamilyGroups();
    setMemberMsg(`Created family group "${created.family_name}".`);
    return created;
  }

  const loadMembers = useCallback(
    async (branchOverride = undefined) => {
      if (!token) return;
      const params = new URLSearchParams();
      const effectiveBranchFilter = isBranchScopedUser
        ? scopedBranchId
        : branchOverride !== undefined
        ? branchOverride
        : memberBranchFilter;
      if (effectiveBranchFilter) params.set("branch_id", effectiveBranchFilter);
      if (memberStatusFilter) params.set("membership_status", memberStatusFilter);
      if (memberSearch.trim()) params.set("q", memberSearch.trim());
      const qs = params.toString() ? `?${params.toString()}` : "";
      const [rows] = await Promise.all([
        apiFetch(`/api/members${qs}`).catch(() => []),
        loadFamilyGroups(effectiveBranchFilter),
      ]);
      const list = sortMembersAlphabetically(rows);
      setMembers(list);
      if (!assignMemberId && list.length > 0) setAssignMemberId(String(list[0].id));
      if (!manualMemberId && list.length > 0) setManualMemberId(String(list[0].id));
      if (!welfareMemberId && list.length > 0) setWelfareMemberId(String(list[0].id));

      setInactiveReasons((prev) => {
        const next = { ...prev };
        for (const m of list) {
          if (m.inactive_reason && !next[String(m.id)]) {
            next[String(m.id)] = m.inactive_reason;
          }
        }
        return next;
      });

      setMemberInviteLinks((prev) => {
        const next = { ...prev };
        for (const m of list) {
          if (m.invite_url && !next[String(m.id)]) {
            next[String(m.id)] = m.invite_url;
          }
        }
        return next;
      });
    },
    [
      token,
      isBranchScopedUser,
      scopedBranchId,
      memberBranchFilter,
      memberStatusFilter,
      memberSearch,
      apiFetch,
      loadFamilyGroups,
      assignMemberId,
      manualMemberId,
      welfareMemberId,
    ]
  );

  const loadDepartmentsAndWorkspace = useCallback(
    async (deptIdOverride = null, openWorkspace = false, branchOverride = undefined) => {
      if (!token) return;
      const [deptRows, causeRows, contribRows] = await Promise.all([
        apiFetch("/api/departments").catch(() => []),
        apiFetch("/api/department-finance/causes").catch(() => []),
        apiFetch("/api/department-finance/contributions").catch(() => []),
      ]);
      const rawList = Array.isArray(deptRows) ? deptRows : [];
      const activeBr =
        branchOverride !== undefined
          ? branchOverride
          : isBranchScopedUser
          ? scopedBranchId
          : canSwitchDashboardBranches
          ? overviewBranchFilter
          : "";
      const list = activeBr
        ? rawList.filter((d) => !d.branch_id || String(d.branch_id) === String(activeBr))
        : rawList;
      const causes = Array.isArray(causeRows) ? causeRows : [];
      const contribs = Array.isArray(contribRows) ? contribRows : [];
      setDepartments(list);
      setDeptCauses(causes);
      setDeptContributions(contribs);

      const userId = me?.id || me?.user_id || jwtClaims.sub || jwtClaims.user_id;
      const { leaderIds } = await detectDepartmentAccess(list, userId, roleName);

      if (list.length > 0) {
        const defaultDeptId =
          deptIdOverride ||
          workspaceDeptId ||
          selectedDeptId ||
          (leaderIds.size > 0 ? Array.from(leaderIds)[0] : String(list[0].id));

        if (!assignDeptId) setAssignDeptId(defaultDeptId);
        if (!eventDeptId) setEventDeptId(defaultDeptId);
        if (!welfareDeptId) setWelfareDeptId(defaultDeptId);
        if (!projectDeptId) setProjectDeptId(defaultDeptId);
        setSelectedDeptId(defaultDeptId);

        if (openWorkspace || workspaceDeptId) {
          const targetWsId = deptIdOverride || workspaceDeptId || defaultDeptId;
          setWorkspaceDeptId(targetWsId);
          const ws = await apiFetch(`/api/departments/${targetWsId}/workspace`).catch(() => null);
          setDeptWorkspace(ws);
        } else {
          const ws = await apiFetch(`/api/departments/${defaultDeptId}/workspace`).catch(() => null);
          setDeptWorkspace(ws);
        }
      } else {
        setWorkspaceDeptId("");
        setDeptWorkspace(null);
      }
    },
    [
      token,
      apiFetch,
      isBranchScopedUser,
      scopedBranchId,
      canSwitchDashboardBranches,
      overviewBranchFilter,
      me,
      jwtClaims,
      detectDepartmentAccess,
      roleName,
      workspaceDeptId,
      selectedDeptId,
      assignDeptId,
      eventDeptId,
      welfareDeptId,
      projectDeptId,
    ]
  );

  async function handleEnterDepartmentWorkspace(dept) {
    if (!dept?.id) return;
    setDeptMsg("");
    const idStr = String(dept.id);
    setWorkspaceDeptId(idStr);
    setSelectedDeptId(idStr);
    setAssignDeptId(idStr);
    setProjectDeptId(idStr);
    if (!isBranchScopedUser && dept.branch_id) setProjectBranchId(String(dept.branch_id));
    setIsTabLoading(true);
    try {
      const [ws, contribRows] = await Promise.all([
        apiFetch(`/api/departments/${dept.id}/workspace`),
        apiFetch("/api/department-finance/contributions").catch(() => null),
      ]);
      setDeptWorkspace(ws);
      if (Array.isArray(contribRows)) setDeptContributions(contribRows);
      const firstEvId = ws?.events?.[0]?.id ? String(ws.events[0].id) : "";
      if (firstEvId) {
        setSelectedEventId(firstEvId);
        const attRows = await apiFetch(`/api/events/${firstEvId}/attendance`).catch(() => []);
        setEventAttendance(Array.isArray(attRows) ? attRows : []);
      }
    } catch (err) {
      setDeptMsg(err.message);
    } finally {
      setIsTabLoading(false);
    }
  }

  function handleExitDepartmentWorkspace() {
    setWorkspaceDeptId("");
    setDeptMsg("");
  }

  const loadTruancyMembers = useCallback(
    async (streakOverride = null, branchOverride = undefined) => {
      if (!token || !isGlobalAdmin) {
        setTruantMembers([]);
        return;
      }
      const streak = streakOverride ?? truancyStreakFilter;
      const activeBr =
        branchOverride !== undefined
          ? branchOverride
          : isBranchScopedUser
          ? scopedBranchId
          : canSwitchDashboardBranches
          ? overviewBranchFilter
          : "";
      const params = new URLSearchParams();
      params.set("missed_streak", String(streak));
      if (activeBr) params.set("branch_id", activeBr);
      const rows = await apiFetch(`/api/attendance/truancy?${params.toString()}`).catch(() => []);
      const list = Array.isArray(rows) ? rows : [];
      const scopedList = activeBr
        ? list.filter((item) => !item.branch_id || String(item.branch_id) === String(activeBr))
        : list;
      setTruantMembers(scopedList);
    },
    [
      token,
      isGlobalAdmin,
      truancyStreakFilter,
      isBranchScopedUser,
      scopedBranchId,
      canSwitchDashboardBranches,
      overviewBranchFilter,
      apiFetch,
    ]
  );

  const loadWelfare = useCallback(
    async (branchOverride = undefined) => {
      if (!token) return;
      setWelfareMsg("");
      const activeBr =
        branchOverride !== undefined
          ? branchOverride
          : isBranchScopedUser
          ? scopedBranchId
          : canSwitchDashboardBranches
          ? overviewBranchFilter
          : "";
      const qs = activeBr ? `?branch_id=${encodeURIComponent(activeBr)}` : "";
      try {
        const rows = await apiFetch(`/api/welfare/reports${qs}`);
        setWelfareReports(Array.isArray(rows) ? rows : []);
      } catch (err) {
        setWelfareMsg(err.message);
      }
    },
    [token, isBranchScopedUser, scopedBranchId, canSwitchDashboardBranches, overviewBranchFilter, apiFetch]
  );

  async function handleFollowUpTruantMember(truant) {
    setAttendanceMsg("");
    try {
      await apiFetch(`/api/attendance/truancy/${truant.member_id}/follow-up`, {
        method: "POST",
        body: JSON.stringify({
          missed_streak: truant.missed_streak,
          notes: `Missed ${truant.missed_streak} consecutive service(s)/event(s). Routed to welfare officer.`,
        }),
      });
      setTruantMembers((prev) =>
        prev.filter((item) => String(item.member_id) !== String(truant.member_id))
      );
      setAttendanceMsg(
        `Created welfare follow-up for ${truant.full_name} (${truant.missed_streak} missed) and sent to welfare officer.`
      );
      await loadTruancyMembers(null, effectiveSelectedBranchId);
      await loadWelfare(effectiveSelectedBranchId);
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  const loadEventsAndAttendance = useCallback(
    async (eventIdOverride = null, branchOverride = undefined) => {
      if (!token) return;
      const activeBr =
        branchOverride !== undefined
          ? branchOverride
          : isBranchScopedUser
          ? scopedBranchId
          : canSwitchDashboardBranches
          ? overviewBranchFilter
          : "";
      const evQs = activeBr ? `?branch_id=${encodeURIComponent(activeBr)}` : "";
      const evRows = await apiFetch(`/api/events${evQs}`).catch(() => []);
      const list = sortEventsNewestFirst(evRows);
      setEvents(list);

      const profileMem = myProfile || (await loadMyProfile());
      const myMemberId = profileMem?.id ? String(profileMem.id) : "";
      const myUserId = String(me?.id || me?.user_id || jwtClaims.sub || "");
      const statusMap = {};

      await Promise.all(
        list.map(async (ev) => {
          if (ev.my_attendance_status) {
            statusMap[String(ev.id)] = ev.my_attendance_status;
            return;
          }
          const attRows = await apiFetch(`/api/events/${ev.id}/attendance`).catch(() => null);
          if (Array.isArray(attRows)) {
            const matched = attRows.find(
              (r) =>
                (myMemberId && String(r.member_id) === myMemberId) ||
                (myUserId && String(r.user_id || "") === myUserId)
            );
            if (matched) {
              statusMap[String(ev.id)] = matched.status || "present";
            }
          }
        })
      );
      setMemberAttendanceByEventId(statusMap);

      if (!isStaffCheckInOperator) {
        return;
      }

      const activeEvId =
        eventIdOverride ||
        (list.some((ev) => String(ev.id) === String(selectedEventId))
          ? String(selectedEventId)
          : list[0]
          ? String(list[0].id)
          : "");
      if (activeEvId) {
        setSelectedEventId(activeEvId);
        const attRows = await apiFetch(`/api/events/${activeEvId}/attendance`).catch(() => []);
        setEventAttendance(Array.isArray(attRows) ? attRows : []);
      } else {
        setSelectedEventId("");
        setEventAttendance([]);
      }
      await loadTruancyMembers(null, activeBr);
    },
    [
      token,
      isBranchScopedUser,
      scopedBranchId,
      canSwitchDashboardBranches,
      overviewBranchFilter,
      apiFetch,
      myProfile,
      loadMyProfile,
      me,
      jwtClaims,
      isStaffCheckInOperator,
      selectedEventId,
      loadTruancyMembers,
    ]
  );

  async function handleCopyUsherCheckInLink(ev) {
    if (!ev?.id || !ev?.qr_token) return;
    const base = `${window.location.origin}${window.location.pathname}`;
    const link = `${base}?checkin_event=${encodeURIComponent(
      ev.id
    )}&checkin_token=${encodeURIComponent(ev.qr_token)}`;
    try {
      await navigator.clipboard.writeText(link);
      setAttendanceMsg(
        `Copied Usher Check-In Link for "${ev.title}" (valid until 23:59:59 on ${ev.event_date}).`
      );
    } catch {
      setAttendanceMsg(`Usher Check-In Link: ${link}`);
    }
  }

  async function handleCopyMemberSignupLink(branchId = "") {
    const churchId = church?.id || me?.church_id;
    if (!churchId) return;
    const targetBranch = isBranchScopedUser ? scopedBranchId : branchId;
    const base = `${window.location.origin}${window.location.pathname}`;
    const branchParam = targetBranch ? `&branch=${encodeURIComponent(targetBranch)}` : "";
    const nameParam = organizationName
      ? `&church_name=${encodeURIComponent(organizationName)}`
      : "";
    const slugVal = (church?.slug || me?.church_slug || "").trim().toLowerCase();
    const slugParam = slugVal ? `&church_slug=${encodeURIComponent(slugVal)}` : "";
    const link = `${base}?join_church=${encodeURIComponent(churchId)}${branchParam}${nameParam}${slugParam}`;
    try {
      await navigator.clipboard.writeText(link);
      setMemberMsg("Copied Member Self-Signup Link. Share this link with members to register.");
    } catch {
      setMemberMsg(`Member Signup Link: ${link}`);
    }
  }

  async function handleDownloadMemberImportTemplate() {
    setMemberMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/members/import-template`, {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`Template download failed (${res.status})`);
      const csvText = await res.text();
      if (!importCsvText.trim()) {
        setImportCsvText(csvText);
      }
      const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "vineyard_members_template.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleSubmitMemberImport(e, normalizedCsvOverride = undefined) {
    e?.preventDefault?.();
    const csvPayload =
      typeof normalizedCsvOverride === "string"
        ? normalizedCsvOverride
        : importCsvText;
    if (!csvPayload.trim() || importingMembers) return;
    setMemberMsg("");
    setImportResult(null);
    setImportingMembers(true);

    const targetBranch =
      (isBranchScopedUser && scopedBranchId) ||
      memberBranchFilter ||
      overviewBranchFilter ||
      null;

    try {
      const res = await apiFetch("/api/members/import", {
        method: "POST",
        body: JSON.stringify({
          csv_content: csvPayload,
          branch_id: targetBranch,
          create_invites: Boolean(importCreateInvites),
        }),
      });
      setImportResult(res);
      setMemberMsg(
        `Imported ${res.imported_count} member(s) (${res.skipped_count} skipped).`
      );

      try {
        await loadMembers(isBranchScopedUser ? scopedBranchId : memberBranchFilter);
      } catch (refreshErr) {
        setMemberMsg(
          `Imported ${res.imported_count} member(s), but refreshing the list failed: ${refreshErr.message}`
        );
      }
    } catch (err) {
      const msg =
        err?.message === "Failed to fetch"
          ? "Import request timed out or lost connection while processing the batch. Check Members & Directory to verify which rows were saved before retrying."
          : err.message;
      setMemberMsg(msg);
    } finally {
      setImportingMembers(false);
    }
  }

  async function handleUpdateWelfareCase(reportId, patchPayload) {
    if (!reportId) return;
    setWelfareMsg("");
    try {
      const updated = await apiFetch(`/api/welfare/reports/${reportId}/case`, {
        method: "PATCH",
        body: JSON.stringify(patchPayload || {}),
      });
      if (updated) {
        setWelfareReports((prev) =>
          prev.map((item) => (String(item.id) === String(reportId) ? updated : item))
        );
      }
      setWelfareMsg("Welfare case updated.");
      await loadWelfare(effectiveSelectedBranchId);
      await loadTruancyMembers(null, effectiveSelectedBranchId);
    } catch (err) {
      setWelfareMsg(err.message);
    }
  }

  const loadBranchesAndChurch = useCallback(async () => {
    if (!token) return;
    const [bRows, cData] = await Promise.all([
      apiFetch("/api/branches").catch(() => []),
      apiFetch("/api/church").catch(() => null),
    ]);
    const bList = Array.isArray(bRows) ? bRows : [];
    setBranches(bList);
    if (cData) {
      setChurch(cData);
      if (cData.slug) syncLastChurchSlug(cData.slug);
      setChurchNameInput(cData.name || "");
      setChurchCurrencyInput(cData.currency || "GHS");
      setChurchTimezoneInput(cData.timezone || "Africa/Accra");
      setChurchAddressInput(cData.address || "");
      setChurchPhoneInput(cData.phone || "");
      setPlanNameInput(cData.plan_name || "pilot");
      setBillingStatusInput(
        cData.billing_status === "exempt" ? "active" : cData.billing_status || "active"
      );
    }
  }, [token, apiFetch]);

  async function handleSaveBillingAndExemption(e) {
    e.preventDefault();
    setBranchSettingsMsg("");
    try {
      await apiFetch("/api/billing/subscription", {
        method: "PATCH",
        body: JSON.stringify({
          plan_name: planNameInput,
        }),
      });
      setBranchSettingsMsg("Subscription plan saved.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  function handleStartEditBranch(branch) {
    setBranchSettingsMsg("");
    setEditingBranchId(String(branch.id));
    setEditBranchName(branch.name || "");
    setEditBranchAddress(branch.address || "");
    setEditBranchPhone(branch.phone || "");
    setEditBranchCurrency((branch.currency || church?.currency || "GHS").toUpperCase());
    setEditBranchTimezone(branch.timezone || "");
    setEditBranchIsMain(Boolean(branch.is_main));
    setEditBranchStatus(branch.status || "active");
  }

  function handleCancelEditBranch() {
    setEditingBranchId("");
    setEditBranchName("");
    setEditBranchAddress("");
    setEditBranchPhone("");
    setEditBranchTimezone("");
    setEditBranchIsMain(false);
    setEditBranchStatus("active");
  }

  async function handleUpdateBranchSettings(e, patchOverrides = undefined) {
    e.preventDefault();
    if (!editingBranchId) return;
    setBranchSettingsMsg("");

    const payload =
      patchOverrides && typeof patchOverrides === "object"
        ? {
            ...(patchOverrides.name !== undefined
              ? { name: String(patchOverrides.name).trim() }
              : editBranchName.trim()
              ? { name: editBranchName.trim() }
              : {}),
            address:
              patchOverrides.address !== undefined
                ? patchOverrides.address
                : editBranchAddress.trim() || null,
            phone:
              patchOverrides.phone !== undefined
                ? patchOverrides.phone
                : editBranchPhone.trim() || null,
            currency: (
              patchOverrides.currency ||
              editBranchCurrency ||
              church?.currency ||
              "GHS"
            )
              .toString()
              .trim()
              .toUpperCase(),
            timezone:
              patchOverrides.timezone !== undefined
                ? patchOverrides.timezone
                : editBranchTimezone
                ? String(editBranchTimezone).trim()
                : null,
            is_main:
              patchOverrides.is_main !== undefined
                ? Boolean(patchOverrides.is_main)
                : Boolean(editBranchIsMain),
            status:
              patchOverrides.status !== undefined
                ? patchOverrides.status
                : editBranchStatus || "active",
          }
        : {
            ...(editBranchName.trim() ? { name: editBranchName.trim() } : {}),
            address: editBranchAddress.trim() || null,
            phone: editBranchPhone.trim() || null,
            currency: (editBranchCurrency || church?.currency || "GHS").trim().toUpperCase(),
            timezone: editBranchTimezone ? String(editBranchTimezone).trim() : null,
            is_main: Boolean(editBranchIsMain),
            status: editBranchStatus || "active",
          };

    if (payload.name !== undefined && !payload.name) {
      setBranchSettingsMsg("Branch name is required.");
      return;
    }

    try {
      await apiFetch(`/api/branches/${editingBranchId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      handleCancelEditBranch();
      setBranchSettingsMsg("Branch details updated.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  async function handleCreateBranch(e) {
    e.preventDefault();
    setBranchSettingsMsg("");
    try {
      await apiFetch("/api/branches", {
        method: "POST",
        body: JSON.stringify({
          name: newBranchName.trim(),
          address: newBranchAddress.trim() || null,
          phone: newBranchPhone.trim() || null,
          currency: (newBranchCurrency || churchCurrencyInput || "GHS").trim().toUpperCase(),
          timezone: newBranchTimezone ? newBranchTimezone.trim() : null,
          is_main: newBranchIsMain,
        }),
      });
      setNewBranchName("");
      setNewBranchAddress("");
      setNewBranchPhone("");
      setNewBranchTimezone("");
      setNewBranchIsMain(false);
      setBranchSettingsMsg("Branch created.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  async function handleSaveChurchSettings(e) {
    e.preventDefault();
    setBranchSettingsMsg("");
    const trimmedName = churchNameInput.trim();
    if (!trimmedName) {
      setBranchSettingsMsg("Church name is required.");
      return;
    }
    try {
      const updated = await apiFetch("/api/church", {
        method: "PATCH",
        body: JSON.stringify({
          name: trimmedName,
          currency: churchCurrencyInput.trim().toUpperCase(),
          timezone: churchTimezoneInput.trim(),
          address: churchAddressInput.trim() || null,
          phone: churchPhoneInput.trim() || null,
        }),
      });
      if (updated) {
        setChurch(updated);
        if (updated.slug) syncLastChurchSlug(updated.slug);
      }
      setBranchSettingsMsg("Organization settings saved.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  const fetchCategoriesWithFallback = useCallback(async () => {
    const primary = await apiFetch("/api/contribution-categories").catch(() => null);
    if (Array.isArray(primary)) return primary;
    const fallback = await apiFetch("/api/categories").catch(() => []);
    return Array.isArray(fallback) ? fallback : [];
  }, [apiFetch]);

  const loadContributionsData = useCallback(
    async (overrides = {}) => {
      if (!token) return;
      const memberFilterVal =
        overrides.memberId !== undefined ? overrides.memberId : contribMemberFilter;
      const categoryFilterVal =
        overrides.categoryId !== undefined ? overrides.categoryId : contribCategoryFilter;

      const params = new URLSearchParams();
      if (memberFilterVal) params.set("member_id", memberFilterVal);
      if (categoryFilterVal) params.set("category_id", categoryFilterVal);
      const qs = params.toString() ? `?${params.toString()}` : "";

      const [contribRows, catList, myContribRows, myReceiptRows, mySum] = await Promise.all([
        canViewAllContributions
          ? apiFetch(`/api/contributions${qs}`).catch(() => [])
          : Promise.resolve([]),
        fetchCategoriesWithFallback(),
        apiFetch("/api/me/contributions").catch(() => []),
        apiFetch("/api/me/receipts").catch(() => []),
        apiFetch("/api/me/summary").catch(() => null),
      ]);
      const cList = Array.isArray(contribRows) ? contribRows : [];
      setContributions(cList);
      if (!memberFilterVal && !categoryFilterVal) {
        setRecentContributions(cList.slice(0, 8));
      }
      setCategories(catList);
      setMyContributions(Array.isArray(myContribRows) ? myContribRows : []);
      setMyReceipts(Array.isArray(myReceiptRows) ? myReceiptRows : []);
      if (mySum) setMemberPortalSummary(mySum);
      if (!contribCategoryId && catList.length > 0) {
        setContribCategoryId(String(catList[0].id));
      }
    },
    [
      token,
      contribMemberFilter,
      contribCategoryFilter,
      canViewAllContributions,
      apiFetch,
      fetchCategoriesWithFallback,
      contribCategoryId,
    ]
  );

  async function handleCreateCategory(e) {
    e.preventDefault();
    setContribMsg("");
    const bodyPayload = JSON.stringify({
      name: newCategoryName.trim(),
      description: newCategoryDesc.trim() || null,
      is_active: true,
      show_on_member_dashboard: Boolean(newCategoryShowOnMemberDashboard),
    });
    try {
      let created = null;
      try {
        created = await apiFetch("/api/contribution-categories", {
          method: "POST",
          body: bodyPayload,
        });
      } catch (primaryErr) {
        if (
          String(primaryErr.message).includes("404") ||
          String(primaryErr.message).toLowerCase().includes("not found")
        ) {
          created = await apiFetch("/api/categories", {
            method: "POST",
            body: bodyPayload,
          });
        } else {
          throw primaryErr;
        }
      }
      setEditingCategoryId(null);
      setNewCategoryName("");
      setNewCategoryDesc("");
      setNewCategoryShowOnMemberDashboard(true);
      setContribModalMode(null);
      setContribMsg(`Added category "${created?.name || "New Category"}".`);
      await loadContributionsData();
      if (created?.id) setContribCategoryId(String(created.id));
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  function handleStartEditCategory(cat) {
    if (!cat?.id) return;
    setContribMsg("");
    setEditingCategoryId(String(cat.id));
    setNewCategoryName(cat.name || "");
    setNewCategoryDesc(cat.description || "");
    setNewCategoryShowOnMemberDashboard(cat.show_on_member_dashboard !== false);
    setContribModalMode("edit_category");
  }

  async function handleUpdateCategory(e) {
    e.preventDefault();
    if (!editingCategoryId) return;
    setContribMsg("");
    const bodyPayload = JSON.stringify({
      name: newCategoryName.trim(),
      description: newCategoryDesc.trim() || null,
      show_on_member_dashboard: Boolean(newCategoryShowOnMemberDashboard),
    });

    try {
      try {
        await apiFetch(`/api/contribution-categories/${editingCategoryId}`, {
          method: "PATCH",
          body: bodyPayload,
        });
      } catch (primaryErr) {
        if (
          String(primaryErr.message).includes("404") ||
          String(primaryErr.message).toLowerCase().includes("not found")
        ) {
          await apiFetch(`/api/categories/${editingCategoryId}`, {
            method: "PATCH",
            body: bodyPayload,
          });
        } else {
          throw primaryErr;
        }
      }

      setEditingCategoryId(null);
      setNewCategoryName("");
      setNewCategoryDesc("");
      setNewCategoryShowOnMemberDashboard(true);
      setContribModalMode(null);
      setContribMsg("Category updated.");
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  function handleOpenRecordContributionModal() {
    setContribMsg("");
    setContribMemberId("");
    setContributorName("");
    if (isBranchScopedUser && scopedBranchId) {
      setContribBranchId(scopedBranchId);
    } else if (!contribBranchId && branches[0]) {
      setContribBranchId(String(branches[0].id));
    }
    setContribModalMode("record");
  }

  async function handleCreateContribution(e) {
    e.preventDefault();
    setContribMsg("");
    const contributorType = contribMemberId ? "member" : "anonymous";
    const matchedMember = members.find((m) => String(m.id) === String(contribMemberId)) || null;
    const resolvedContributorName = contribMemberId
      ? contributorName.trim() ||
        (matchedMember ? formatMemberFullName(matchedMember) : null)
      : contributorName.trim() || "Whole Church";
    const targetBranch =
      (isBranchScopedUser && scopedBranchId) || contribBranchId || getDefaultBranchForCreate();

    try {
      await apiFetch("/api/contributions", {
        method: "POST",
        body: JSON.stringify({
          branch_id: targetBranch,
          category_id: contribCategoryId,
          contributor_type: contributorType,
          member_id: contribMemberId || null,
          contributor_name: resolvedContributorName,
          amount: Number(contribAmount),
          payment_method: paymentMethod,
          transaction_date: transactionDate,
          reference_number: referenceNumber.trim() || null,
          notes: contribNotes.trim() || null,
        }),
      });
      setContribAmount("");
      setContribMemberId("");
      setContributorName("");
      setReferenceNumber("");
      setContribNotes("");
      setContribModalMode(null);
      setContribMsg("Contribution recorded.");
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function handleVoidContribution(item) {
    const reason = window.prompt("Enter reason for voiding this contribution:");
    if (!reason || !reason.trim()) return;
    setContribMsg("");
    try {
      await apiFetch(`/api/contributions/${item.id}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      setContribMsg("Contribution voided.");
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function handleOpenPrintableReceipt(contrib, knownReceipt = null) {
    setContribMsg("");
    try {
      let detail = null;
      try {
        detail = await apiFetch(`/api/contributions/${contrib.id}/receipt`);
      } catch {
        const allReceipts = await apiFetch("/api/receipts").catch(() => []);
        detail =
          (Array.isArray(allReceipts)
            ? allReceipts.find((r) => String(r.contribution_id) === String(contrib.id))
            : null) || knownReceipt;
      }

      if (!detail) {
        setContribMsg("No receipt record found for this contribution yet.");
        return;
      }

      setReceiptModalData({
        receiptNumber: detail.receipt_number || knownReceipt?.receipt_number || "Receipt",
        issuedDate: detail.issued_date || contrib.transaction_date,
        transactionDate: contrib.transaction_date,
        branchName: branchNameById[String(contrib.branch_id)] || "",
        currency: getBranchCurrency(contrib.branch_id, contrib.currency),
        categoryName:
          contrib.category_name || categoryNameById[String(contrib.category_id)] || "Contribution",
        contributorName:
          contrib.contributor_name ||
          contrib.member_name ||
          (myProfile ? formatMemberFullName(myProfile) : "Member"),
        paymentMethod: contrib.payment_method,
        amount: contrib.amount,
        status: contrib.status,
        referenceNumber: contrib.reference_number || "",
        notes: contrib.notes || "",
      });
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  const loadFinanceData = useCallback(
    async (branchOverride = undefined, statusOverride = undefined, rangeOverride = undefined) => {
      if (!token || !canViewFinance) return;
      const activeBranch =
        branchOverride !== undefined
          ? branchOverride
          : canSwitchDashboardBranches
          ? financeBranchFilter
          : "";
      const activeStatus = statusOverride !== undefined ? statusOverride : financeStatusFilter;
      const activeStart =
        rangeOverride && "startDate" in rangeOverride ? rangeOverride.startDate : financeStartDate;
      const activeEnd =
        rangeOverride && "endDate" in rangeOverride ? rangeOverride.endDate : financeEndDate;

      const sumParams = new URLSearchParams();
      if (activeBranch) sumParams.set("branch_id", activeBranch);
      if (activeStart) sumParams.set("start_date", activeStart);
      if (activeEnd) sumParams.set("end_date", activeEnd);
      const sumQs = sumParams.toString() ? `?${sumParams.toString()}` : "";

      const listParams = new URLSearchParams();
      if (activeBranch) listParams.set("branch_id", activeBranch);
      if (activeStatus && activeStatus !== "all") listParams.set("status", activeStatus);
      if (activeStart) listParams.set("start_date", activeStart);
      if (activeEnd) listParams.set("end_date", activeEnd);
      const listQs = listParams.toString() ? `?${listParams.toString()}` : "";

      const [sumData, expRows, catRows] = await Promise.all([
        apiFetch(`/api/expenses/summary${sumQs}`).catch(() => null),
        apiFetch(`/api/expenses${listQs}`).catch(() => []),
        apiFetch("/api/expenses/categories").catch(() => []),
      ]);
      setFinanceSummary(sumData);
      setExpenses(Array.isArray(expRows) ? expRows : []);
      const catList = Array.isArray(catRows) ? catRows : [];
      setExpenseCategories(catList);
      if (!expenseCategoryId && catList.length > 0) {
        setExpenseCategoryId(String(catList[0].id));
      }
    },
    [
      token,
      canViewFinance,
      canSwitchDashboardBranches,
      financeBranchFilter,
      financeStatusFilter,
      financeStartDate,
      financeEndDate,
      apiFetch,
      expenseCategoryId,
    ]
  );

  async function handleCreateExpenseCategory(e) {
    e.preventDefault();
    const trimmedName = newExpenseCategoryName.trim();
    if (!trimmedName) return;
    setFinanceMsg("");
    try {
      const created = await apiFetch("/api/expenses/categories", {
        method: "POST",
        body: JSON.stringify({
          name: trimmedName,
          description: newExpenseCategoryDesc.trim() || null,
        }),
      });
      setNewExpenseCategoryName("");
      setNewExpenseCategoryDesc("");
      setExpenseCategoryModalOpen(false);
      setFinanceMsg(`Added expense category "${created?.name || trimmedName}".`);
      await loadFinanceData();
      if (created?.id) setExpenseCategoryId(String(created.id));
    } catch (err) {
      setFinanceMsg(err.message);
    }
  }

  function handleChangeFinancePeriod({ preset, startDate, endDate }) {
    const nextPreset = preset || "all";
    const nextStart = startDate || "";
    const nextEnd = endDate || "";
    setFinancePeriodPreset(nextPreset);
    setFinanceStartDate(nextStart);
    setFinanceEndDate(nextEnd);
    loadFinanceData(financeBranchFilter, financeStatusFilter, {
      startDate: nextStart,
      endDate: nextEnd,
    });
  }

  async function handleCreateExpense(e) {
    e.preventDefault();
    setFinanceMsg("");
    const targetBranch =
      (isBranchScopedUser && scopedBranchId) ||
      expenseBranchId ||
      (branches[0] ? String(branches[0].id) : null);
    try {
      await apiFetch("/api/expenses", {
        method: "POST",
        body: JSON.stringify({
          branch_id: targetBranch,
          department_id: expenseDepartmentId || null,
          expense_category_id: expenseCategoryId || null,
          title: expenseTitle.trim(),
          payee_name: expensePayeeName.trim() || null,
          amount: Number(expenseAmount),
          payment_method: expensePaymentMethod,
          expense_date: expenseDate,
          reference_number: expenseReference.trim() || null,
          notes: expenseNotes.trim() || null,
        }),
      });
      setExpenseTitle("");
      setExpensePayeeName("");
      setExpenseAmount("");
      setExpenseReference("");
      setExpenseNotes("");
      setExpenseModalOpen(false);
      setFinanceMsg("Expense recorded.");
      await loadFinanceData();
    } catch (err) {
      setFinanceMsg(err.message);
    }
  }

  async function handleVoidExpense(exp) {
    const reason = window.prompt("Enter reason for voiding this expense:");
    if (!reason || !reason.trim()) return;
    setFinanceMsg("");
    try {
      await apiFetch(`/api/expenses/${exp.id}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      setFinanceMsg("Expense voided.");
      await loadFinanceData();
    } catch (err) {
      setFinanceMsg(err.message);
    }
  }

  async function handleViewMemberContributions(member) {
    const mId = String(member?.member_id || member?.id || "");
    if (!mId) return;
    setViewedMember(null);
    setViewedMemberReadOnlyDept(false);
    setContribMemberFilter(mId);
    setContribCategoryFilter("");
    setActiveTab("contributions");
    await loadContributionsData({ memberId: mId, categoryId: "" });
  }

  const loadOverviewData = useCallback(
    async (branchIdOverride = undefined) => {
      if (!token) return;
      const effectiveOverviewBranch =
        branchIdOverride !== undefined
          ? branchIdOverride
          : canSwitchDashboardBranches
          ? overviewBranchFilter
          : "";
      const summaryQs =
        canSwitchDashboardBranches && effectiveOverviewBranch
          ? `?branch_id=${encodeURIComponent(effectiveOverviewBranch)}`
          : "";

      const canFetchDeptList = hasDeptViewPermission(me, roleName);

      const [
        sumData,
        finSumData,
        mySumData,
        deptRows,
        memRows,
        contribRows,
        postsData,
        catList,
        evRows,
      ] = await Promise.all([
        canViewAllContributions
          ? apiFetch(`/api/reports/contributions-summary${summaryQs}`).catch(() => null)
          : Promise.resolve(null),
        canViewFinance
          ? apiFetch(`/api/expenses/summary${summaryQs}`).catch(() => null)
          : Promise.resolve(null),
        apiFetch("/api/me/summary").catch(() => null),
        canFetchDeptList || roleName === "member"
          ? apiFetch("/api/departments").catch(() => [])
          : Promise.resolve([]),
        hasPermission("members.view")
          ? apiFetch(`/api/members${summaryQs}`).catch(() => [])
          : Promise.resolve([]),
        canViewAllContributions
          ? apiFetch(`/api/contributions${summaryQs}`).catch(() => [])
          : apiFetch("/api/me/contributions").catch(() => []),
        fetchAnnouncements("all", announcementScopeFilter),
        fetchCategoriesWithFallback(),
        apiFetch(`/api/events${summaryQs}`).catch(() => []),
      ]);
      const rawDeptList = Array.isArray(deptRows) ? deptRows : [];
      const deptList =
        canSwitchDashboardBranches && effectiveOverviewBranch
          ? rawDeptList.filter(
              (d) => !d.branch_id || String(d.branch_id) === String(effectiveOverviewBranch)
            )
          : rawDeptList;
      setSummary(
        sumData ||
          (mySumData
            ? {
                posted_total: mySumData.posted_total,
                currency: church?.currency || "GHS",
              }
            : null)
      );
      if (finSumData) setFinanceSummary(finSumData);
      if (mySumData) setMemberPortalSummary(mySumData);
      setDepartments(deptList);
      if (Array.isArray(memRows)) setMembers(sortMembersAlphabetically(memRows));
      const cList = Array.isArray(contribRows) ? contribRows : [];
      setContributions(cList);
      setRecentContributions(cList.slice(0, 8));
      setCategories(catList);
      if (Array.isArray(postsData)) setAnnouncements(postsData);
      if (Array.isArray(evRows)) setEvents(sortEventsNewestFirst(evRows));
      const userId = me?.id || me?.user_id || jwtClaims.sub || jwtClaims.user_id;
      await detectDepartmentAccess(deptList, userId, roleName);
    },
    [
      token,
      canSwitchDashboardBranches,
      overviewBranchFilter,
      me,
      roleName,
      canViewAllContributions,
      canViewFinance,
      apiFetch,
      hasPermission,
      fetchAnnouncements,
      announcementScopeFilter,
      fetchCategoriesWithFallback,
      church?.currency,
      jwtClaims,
      detectDepartmentAccess,
    ]
  );

  const loadReportsAndAudits = useCallback(
    async (branchIdOverride = undefined, typeOverride = undefined) => {
      if (!token) return;
      const activeRepBranch =
        branchIdOverride !== undefined ? branchIdOverride : reportBranchFilter;
      const activeRepType = typeOverride !== undefined ? typeOverride : reportType;
      const branchParam = activeRepBranch
        ? `${
            activeRepType === "departments" || activeRepType === "voided" ? "&" : "?"
          }branch_id=${encodeURIComponent(activeRepBranch)}`
        : "";
      const endpointMap = {
        daily: `/api/reports/daily${branchParam}`,
        weekly: `/api/reports/weekly${branchParam}`,
        monthly: `/api/reports/monthly${branchParam}`,
        yearly: `/api/reports/yearly${branchParam}`,
        categories: `/api/reports/contributions-summary${branchParam}`,
        departments: `/api/reports/departments${branchParam}`,
        voided: `/api/reports/voided${branchParam}`,
      };
      const qs = auditFilter.trim() ? `?action=${encodeURIComponent(auditFilter.trim())}` : "";
      const [repData, logsData] = await Promise.all([
        apiFetch(endpointMap[activeRepType] || `/api/reports/monthly${branchParam}`).catch(
          () => null
        ),
        apiFetch(`/api/audit-logs${qs}`).catch(() => []),
      ]);
      setReportResult(repData);
      setAuditLogs(Array.isArray(logsData) ? logsData : []);
    },
    [token, reportBranchFilter, reportType, auditFilter, apiFetch]
  );

  const loadUsers = useCallback(async () => {
    if (!token || !canManageRoles) return;
    const rows = await apiFetch("/api/users").catch(() => []);
    const list = Array.isArray(rows) ? rows : [];
    setUsers(list);
    if (list.length > 0) {
      const target = list.find((u) => String(u.id) === String(selectedUserId)) || list[0];
      setSelectedUserId(String(target.id));
      setSelectedUserRoleId(String(target.role_id || (roles[0]?.id ?? "")));
    }
  }, [token, canManageRoles, apiFetch, selectedUserId, roles]);

  const loadSessionAndData = useCallback(async () => {
    if (!token) return;
    if (sessionBootstrapKeyRef.current === token) return;
    sessionBootstrapKeyRef.current = token;

    try {
      const profile = await apiFetch("/api/auth/me");
      const resolvedSlug = syncLastChurchSlug(profile?.church_slug);
      const hydratedProfile = resolvedSlug
        ? { ...profile, church_slug: resolvedSlug }
        : profile;
      setMe(hydratedProfile);

      const resolvedRole = (hydratedProfile?.role_name || hydratedProfile?.role || "")
        .toString()
        .trim()
        .toLowerCase();

      const resolvedScopedBranch = !CHURCH_WIDE_ROLES.has(resolvedRole)
        ? String(
            hydratedProfile?.branch_id || myProfile?.branch_id || jwtClaims.branch_id || ""
          ).trim()
        : "";

      const canFetchDeptList = hasDeptViewPermission(hydratedProfile, resolvedRole);

      const [rolesData, branchesData, churchData, deptData, memberSelf, mySumData] =
        await Promise.all([
          apiFetch("/api/roles").catch(() => []),
          apiFetch("/api/branches").catch(() => []),
          apiFetch("/api/church").catch(() => null),
          canFetchDeptList || resolvedRole === "member"
            ? apiFetch("/api/departments").catch(() => [])
            : Promise.resolve([]),
          apiFetch("/api/me/member").catch(() => null),
          apiFetch("/api/me/summary").catch(() => null),
        ]);

      const branchList = Array.isArray(branchesData) ? branchesData : [];
      const deptList = Array.isArray(deptData) ? deptData : [];
      const roleList = Array.isArray(rolesData) ? rolesData : [];
      setRoles(roleList);
      setBranches(branchList);
      setDepartments(deptList);
      if (mySumData) setMemberPortalSummary(mySumData);
      if (memberSelf) {
        if (!memberSelf.qr_payload && memberSelf.id && memberSelf.qr_token) {
          memberSelf.qr_payload = `VY-MEM:${memberSelf.id}:${memberSelf.qr_token}`;
        }
        setMyProfile(memberSelf);
      }

      if (!initialBranchInitializedRef.current && branchList.length > 0) {
        initialBranchInitializedRef.current = true;
        const firstBranchId = pickFirstCreatedBranch(branchList);
        if (firstBranchId && !overviewBranchFilter) {
          setOverviewBranchFilter(firstBranchId);
        }
      }

      const userId =
        hydratedProfile?.id || hydratedProfile?.user_id || jwtClaims.sub || jwtClaims.user_id;
      await detectDepartmentAccess(deptList, userId, resolvedRole);

      if (churchData) {
        setChurch(churchData);
        if (churchData.slug) syncLastChurchSlug(churchData.slug);
        setChurchNameInput(churchData.name || "");
        setChurchCurrencyInput(churchData.currency || "GHS");
        setChurchTimezoneInput(churchData.timezone || "Africa/Accra");
        setChurchAddressInput(churchData.address || "");
        setChurchPhoneInput(churchData.phone || "");
        setPlanNameInput(churchData.plan_name || "pilot");
        setBillingStatusInput(
          churchData.billing_status === "exempt" ? "active" : churchData.billing_status || "active"
        );
      }

      const defaultBranch =
        resolvedScopedBranch || (branchList.length > 0 ? String(branchList[0].id) : "");

      if (defaultBranch) {
        setMemberForm((prev) => ({
          ...prev,
          branch_id: resolvedScopedBranch || prev.branch_id || defaultBranch,
        }));
        setNewDeptBranchId((prev) => resolvedScopedBranch || prev || defaultBranch);
        setProjectBranchId((prev) => resolvedScopedBranch || prev || defaultBranch);
        setEventBranchId((prev) => resolvedScopedBranch || prev || defaultBranch);
        setWelfareBranchId((prev) => resolvedScopedBranch || prev || defaultBranch);
        setContribBranchId((prev) => resolvedScopedBranch || prev || defaultBranch);
        setExpenseBranchId((prev) => resolvedScopedBranch || prev || defaultBranch);
        if (resolvedScopedBranch) {
          setPostBranchId(resolvedScopedBranch);
        }
      }

      if (roleList.length > 0) {
        const currentSel = selectedRoleId || String(roleList[0].id);
        const found = roleList.find((r) => String(r.id) === String(currentSel)) || roleList[0];
        setSelectedRoleId(String(found.id));
        setEditRolePerms(Array.isArray(found.permissions) ? found.permissions : []);
        setEditRoleDesc(found.description || "");
        if (!selectedUserRoleId) {
          setSelectedUserRoleId(String(found.id));
        }
      }
    } catch (err) {
      sessionBootstrapKeyRef.current = "";
      setMemberMsg(err.message);
    }
  }, [
    token,
    apiFetch,
    myProfile?.branch_id,
    jwtClaims,
    overviewBranchFilter,
    detectDepartmentAccess,
    selectedRoleId,
    selectedUserRoleId,
  ]);

  async function applyDashboardBranchFilter(nextBranchId) {
    initialBranchInitializedRef.current = true;
    const cleanBranch = normalizeIdArg(nextBranchId);
    setOverviewBranchFilter(cleanBranch);
    if (canSwitchDashboardBranches) {
      setMemberBranchFilter(cleanBranch);
      setFinanceBranchFilter(cleanBranch);
      setReportBranchFilter(cleanBranch);
      if (cleanBranch) {
        setEventBranchId(cleanBranch);
        setNewDeptBranchId(cleanBranch);
        setProjectBranchId(cleanBranch);
        setWelfareBranchId(cleanBranch);
        setContribBranchId(cleanBranch);
        setExpenseBranchId(cleanBranch);
      }
    }

    const activeBrKey = isBranchScopedUser ? scopedBranchId : cleanBranch;
    const meId = me?.id || me?.user_id || jwtClaims.sub || "";
    lastTabLoadKeyRef.current = `${token}::${meId}::${activeTab}::${activeBrKey}`;

    const tasks = [loadTruancyMembers(null, cleanBranch)];
    if (activeTab === "overview") {
      tasks.push(loadOverviewData(cleanBranch));
    } else if (activeTab === "members") {
      tasks.push(loadMembers(cleanBranch));
    } else if (activeTab === "departments") {
      tasks.push(loadDepartmentsAndWorkspace(null, false, cleanBranch));
    } else if (activeTab === "events") {
      tasks.push(loadEventsAndAttendance(null, cleanBranch));
    } else if (activeTab === "welfare") {
      tasks.push(loadWelfare(cleanBranch));
    } else if (activeTab === "finance" || activeTab === "expenses") {
      tasks.push(loadFinanceData(cleanBranch, financeStatusFilter));
    } else if (activeTab === "reports") {
      tasks.push(loadReportsAndAudits(cleanBranch, reportType));
    }
    await Promise.all(tasks);
  }

  function onSelectUserToAssign(userIdStr) {
    setSelectedUserId(userIdStr);
    const u = users.find((item) => String(item.id) === String(userIdStr));
    if (u?.role_id) {
      setSelectedUserRoleId(String(u.role_id));
    }
  }

  async function handleAssignUserRole(e) {
    e.preventDefault();
    if (!selectedUserId || !selectedUserRoleId) return;
    setRoleStatusMsg("");
    try {
      const updated = await apiFetch(`/api/users/${selectedUserId}`, {
        method: "PATCH",
        body: JSON.stringify({ role_id: selectedUserRoleId }),
      });
      const roleObj = roles.find((r) => String(r.id) === String(selectedUserRoleId));
      setRoleStatusMsg(
        `Updated ${updated?.full_name || "user"} to role "${roleObj?.name || "selected role"}".`
      );
      await loadUsers();
      const currentUserId = me?.id || me?.user_id;
      if (currentUserId && String(currentUserId) === String(selectedUserId)) {
        sessionBootstrapKeyRef.current = "";
        await loadSessionAndData();
      }
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }

  useEffect(() => {
    if (!token) return;
    loadSessionAndData();
  }, [token, loadSessionAndData]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchAnnouncements(categoryFilter, announcementScopeFilter)
      .then((postsData) => {
        if (!cancelled && Array.isArray(postsData)) {
          setAnnouncements(postsData);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [token, categoryFilter, announcementScopeFilter, fetchAnnouncements]);

  const meId = useMemo(
    () => String(me?.id || me?.user_id || jwtClaims.sub || jwtClaims.user_id || ""),
    [me, jwtClaims]
  );

  useEffect(() => {
    if (!token || !meId) return;
    const loadKey = `${token}::${meId}::${activeTab}::${effectiveSelectedBranchId}`;
    if (lastTabLoadKeyRef.current === loadKey) return;
    lastTabLoadKeyRef.current = loadKey;

    let cancelled = false;
    async function runTabLoad() {
      setIsTabLoading(true);
      try {
        const activeBr = effectiveSelectedBranchId;
        if (activeTab === "my_profile") await loadMyProfile();
        else if (activeTab === "members") {
          await loadMembers(activeBr);
          if (canManageRoles || isGlobalAdmin) await loadUsers();
        } else if (activeTab === "departments") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
        } else if (activeTab === "events") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          if (hasDeptViewPermission(me, roleName) || roleName === "member") {
            await loadDepartmentsAndWorkspace(null, false, activeBr);
          }
          await loadEventsAndAttendance(selectedEventId || null, activeBr);
        } else if (activeTab === "welfare") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          if (hasDeptViewPermission(me, roleName) || roleName === "member") {
            await loadDepartmentsAndWorkspace(null, false, activeBr);
          }
          await loadWelfare(activeBr);
        } else if (activeTab === "branches") {
          await loadBranchesAndChurch();
        } else if (activeTab === "contributions" || activeTab === "my_contributions") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadContributionsData();
        } else if (activeTab === "finance" || activeTab === "expenses") {
          if (hasDeptViewPermission(me, roleName) || roleName === "member") {
            await loadDepartmentsAndWorkspace(null, false, activeBr);
          }
          await loadFinanceData(activeBr, financeStatusFilter);
        } else if (activeTab === "assets") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          if (hasDeptViewPermission(me, roleName) || roleName === "member") {
            await loadDepartmentsAndWorkspace(null, false, activeBr);
          }
        } else if (activeTab === "overview") await loadOverviewData(activeBr);
        else if (activeTab === "reports") await loadReportsAndAudits(activeBr, reportType);
        else if (activeTab === "roles") await loadUsers();
      } finally {
        if (!cancelled) setIsTabLoading(false);
      }
    }
    runTabLoad();
    return () => {
      cancelled = true;
    };
  }, [
    token,
    meId,
    activeTab,
    effectiveSelectedBranchId,
    loadMyProfile,
    loadMembers,
    canManageRoles,
    isGlobalAdmin,
    loadUsers,
    hasPermission,
    loadDepartmentsAndWorkspace,
    me,
    roleName,
    loadEventsAndAttendance,
    selectedEventId,
    loadWelfare,
    loadBranchesAndChurch,
    loadContributionsData,
    loadFinanceData,
    financeStatusFilter,
    loadOverviewData,
    loadReportsAndAudits,
    reportType,
  ]);

  async function handleSecurityChangePassword({ current_password, new_password }) {
    await apiFetch("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    });
    setMe((prev) => (prev ? { ...prev, must_change_password: false } : prev));
  }

  async function handleStartTotpSetup() {
    return apiFetch("/api/auth/2fa/setup", { method: "POST" });
  }

  async function handleVerifyTotpSetup(code) {
    const res = await apiFetch("/api/auth/2fa/verify", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    setMe((prev) => (prev ? { ...prev, totp_enabled: Boolean(res?.enabled) } : prev));
    return res;
  }

  async function handleDisableTotp(code) {
    const res = await apiFetch("/api/auth/2fa/disable", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
    setMe((prev) => (prev ? { ...prev, totp_enabled: Boolean(res?.enabled) } : prev));
    return res;
  }

  async function handleListPasskeys() {
    const rows = await apiFetch("/api/auth/passkeys");
    return Array.isArray(rows) ? rows : [];
  }

  async function handleStartPasskeyRegistration(deviceLabel = "") {
    return apiFetch("/api/auth/passkey/register/options", {
      method: "POST",
      body: JSON.stringify({
        device_label: deviceLabel ? String(deviceLabel).trim() : null,
      }),
    });
  }

  async function handleVerifyPasskeyRegistration({
    challenge_id,
    device_label,
    credential,
  }) {
    return apiFetch("/api/auth/passkey/register/verify", {
      method: "POST",
      body: JSON.stringify({
        challenge_id: challenge_id || null,
        device_label: device_label ? String(device_label).trim() : null,
        credential,
      }),
    });
  }

  async function handleDeletePasskey(passkeyId) {
    if (!passkeyId) return;
    await apiFetch(`/api/auth/passkeys/${encodeURIComponent(String(passkeyId))}`, {
      method: "DELETE",
    });
  }

  async function handleCopyText(text, label = "Link") {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setMemberMsg(`${label} copied to clipboard.`);
    } catch {
      setMemberMsg(`Copy manually: ${text}`);
    }
  }

  function handlePrintMemberPass(member) {
    printMemberPassWindow({
      member,
      organizationName,
      branchName: branchNameById[String(member?.branch_id)] || "Main Branch",
      onError: (msg) => setMemberMsg(msg),
    });
  }

  function handleBulkPrintMemberPasses(targetMembers = members) {
    bulkPrintMemberPassesWindow({
      members: targetMembers,
      organizationName,
      branchNameById,
      onError: (msg) => setMemberMsg(msg),
    });
  }

  function closeMemberModal() {
    setMemberModalMode(null);
    setEditingMemberId(null);
    setMemberForm({
      ...EMPTY_MEMBER_FORM,
      branch_id: getDefaultBranchForCreate(),
    });
  }

  function handleOpenCreateMember() {
    setMemberMsg("");
    setEditingMemberId(null);
    setMemberForm({
      ...EMPTY_MEMBER_FORM,
      branch_id: getDefaultBranchForCreate(),
    });
    setMemberModalMode("create");
  }

  function handleStartEditMember(member) {
    const memberId = member?.member_id || member?.id;
    setMemberMsg("");
    setViewedMember(null);
    setViewedMemberReadOnlyDept(false);
    setEditingMemberId(memberId);
    const nameParts = String(member?.full_name || "").trim().split(/\s+/);
    const primaryCc = member?.country_code || "+233";
    setMemberForm({
      branch_id:
        (isBranchScopedUser && scopedBranchId) ||
        (member?.branch_id ? String(member.branch_id) : ""),
      user_id: member?.user_id ? String(member.user_id) : "",
      family_id: member?.family_id ? String(member.family_id) : "",
      family_role: member?.family_role || "",
      first_name: member?.first_name || nameParts[0] || "",
      other_names: member?.other_names || "",
      last_name: member?.last_name || nameParts.slice(1).join(" ") || "",
      country_code: primaryCc,
      phone: member?.phone || "",
      email: member?.email || "",
      gender: member?.gender || "",
      date_of_birth: member?.date_of_birth ? String(member.date_of_birth).slice(0, 10) : "",
      address: member?.address || "",
      emergency_contact_name: member?.emergency_contact_name || "",
      emergency_contact_country_code:
        member?.emergency_contact_country_code || primaryCc,
      emergency_contact_phone: member?.emergency_contact_phone || "",
      membership_status: member?.membership_status || "active",
      inactive_reason:
        member?.inactive_reason || (memberId ? inactiveReasons[String(memberId)] : "") || "",
    });
    setMemberModalMode("edit");
  }

  async function handleViewMemberDetails(member, options = {}) {
    const memberId = String(member?.member_id || member?.id || "");
    if (!memberId) return;
    setMemberMsg("");
    const readOnlyDept = Boolean(options?.readOnlyDept);
    setViewedMemberReadOnlyDept(readOnlyDept);
    const nameParts = String(member?.full_name || "").trim().split(/\s+/);
    const seedMember = {
      ...member,
      id: memberId,
      first_name: member?.first_name || nameParts[0] || "Member",
      other_names: member?.other_names || "",
      last_name: member?.last_name || nameParts.slice(1).join(" ") || "",
      country_code: member?.country_code || "+233",
      emergency_contact_name: member?.emergency_contact_name || "",
      emergency_contact_country_code:
        member?.emergency_contact_country_code || member?.country_code || "+233",
      emergency_contact_phone: member?.emergency_contact_phone || "",
      dept_role: member?.role || "",
      dept_is_primary: Boolean(member?.is_primary),
    };
    setViewedMember(seedMember);

    const fallbackDeptId = member?.department_id || activeWorkspaceDept?.id || "";
    const fallbackDeptName = member?.department_name || activeWorkspaceDept?.name || "";
    const fallbackDepts =
      readOnlyDept && fallbackDeptId
        ? [
            {
              department_id: fallbackDeptId,
              department_name: fallbackDeptName,
              role: member?.role || "member",
              is_primary: Boolean(member?.is_primary),
            },
          ]
        : [];
    setViewedMemberDepts(fallbackDepts);

    try {
      const [detail, depts] = await Promise.all([
        apiFetch(`/api/members/${memberId}`).catch(() => seedMember),
        apiFetch(`/api/members/${memberId}/departments`).catch(() => []),
      ]);
      const merged = { ...seedMember, ...(detail || {}), id: detail?.id || memberId };
      if (!merged.qr_payload && merged.id && merged.qr_token) {
        merged.qr_payload = `VY-MEM:${merged.id}:${merged.qr_token}`;
      }
      setViewedMember(merged);
      const fetchedDepts = Array.isArray(depts) && depts.length > 0 ? depts : fallbackDepts;
      setViewedMemberDepts(fetchedDepts);
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleGenerateInviteLink(member) {
    const memberId = String(member?.member_id || member?.id || "");
    if (!memberId) return;
    setMemberMsg("");
    try {
      const res = await apiFetch(`/api/members/${memberId}/invite`, { method: "POST" });
      const inviteLink = res?.invite_url || "";
      const fullName = formatMemberFullName(member) || "Member";
      if (inviteLink) {
        setMemberInviteLinks((prev) => ({ ...prev, [memberId]: inviteLink }));
        setLatestCreatedInvite({ memberName: fullName, inviteUrl: inviteLink });
        if (viewedMember && String(viewedMember.id) === memberId) {
          setViewedMember((prev) => (prev ? { ...prev, invite_url: inviteLink } : prev));
        }
        setMemberMsg(`Generated new invite link for ${fullName}.`);
      } else {
        setMemberMsg(`Invite sent for ${fullName}.`);
      }
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleBulkGenerateInviteLinks(memberIds) {
    const ids = Array.from(new Set((memberIds || []).map(String).filter(Boolean)));
    if (ids.length === 0) {
      return { sent_count: 0, failed_count: 0, errors: [], results: [] };
    }

    try {
      const res = await apiFetch("/api/members/bulk-invite", {
        method: "POST",
        body: JSON.stringify({ member_ids: ids }),
      });

      if (Array.isArray(res?.results)) {
        setMemberInviteLinks((prev) => {
          const next = { ...prev };
          for (const item of res.results) {
            if (item?.member_id && item?.invite_url) {
              next[String(item.member_id)] = item.invite_url;
            }
          }
          return next;
        });
      }

      return res;
    } catch (err) {
      const msg = String(err?.message || "").toLowerCase();
      if (!msg.includes("404") && !msg.includes("not found") && !msg.includes("405")) {
        throw err;
      }

      let sentCount = 0;
      const errors = [];
      const results = [];
      for (const idStr of ids) {
        const mObj = members.find((m) => String(m.id) === idStr);
        const mName = mObj ? formatMemberFullName(mObj) || "Member" : idStr;
        try {
          const singleRes = await apiFetch(`/api/members/${idStr}/invite`, { method: "POST" });
          const inviteUrl = singleRes?.invite_url || "";
          if (inviteUrl) {
            setMemberInviteLinks((prev) => ({ ...prev, [idStr]: inviteUrl }));
            results.push({ member_id: idStr, invite_url: inviteUrl });
          }
          sentCount += 1;
        } catch (singleErr) {
          errors.push({
            member_id: idStr,
            member_name: mName,
            reason: singleErr?.message || "Failed to send invite",
          });
        }
      }
      return {
        sent_count: sentCount,
        failed_count: errors.length,
        errors,
        results,
      };
    }
  }

  async function handleShareBulkInviteLinks(memberIds) {
    const ids = Array.from(new Set((memberIds || []).map(String).filter(Boolean)));
    if (ids.length === 0) {
      return { sent_count: 0, failed_count: 0, errors: [] };
    }

    const res = await handleBulkGenerateInviteLinks(ids);
    const results = Array.isArray(res?.results) ? res.results : [];

    const lines = ids.map((idStr) => {
      const m = members.find((item) => String(item.id) === idStr);
      const name = m ? formatMemberFullName(m) || "Member" : idStr;
      const fromBatch = results.find((r) => String(r?.member_id) === idStr)?.invite_url;
      const url = fromBatch || memberInviteLinks[idStr] || m?.invite_url || "";
      return url ? `${name}: ${url}` : `${name}: (invite pending)`;
    });

    const shareText = lines.join("\n");

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${organizationName} — Member Invite Links`,
          text: shareText,
        });
        setMemberMsg(`Shared invite links for ${ids.length} selected member(s).`);
        return res;
      } catch (err) {
        if (err?.name === "AbortError") return res;
      }
    }

    await handleCopyText(shareText, `${ids.length} invite link(s)`);
    return res;
  }

  async function handleRemoveMemberDepartment(member, dept) {
    const memberId = String(member?.member_id || member?.id || "");
    if (!memberId || !dept) return;
    const deptId = dept.department_id || dept.id;
    if (!deptId) return;

    setMemberMsg("");
    try {
      await apiFetch(`/api/members/${memberId}/departments/${deptId}`, {
        method: "DELETE",
      });

      setViewedMemberDepts((prev) =>
        (prev || []).filter((d) => String(d.department_id || d.id) !== String(deptId))
      );

      const fullName = formatMemberFullName(member) || "Member";
      setMemberMsg(
        `Unassigned ${fullName} from ${dept.department_name || "department"}.`
      );

      if (workspaceDeptId && String(workspaceDeptId) === String(deptId)) {
        const ws = await apiFetch(`/api/departments/${workspaceDeptId}/workspace`).catch(
          () => null
        );
        if (ws) setDeptWorkspace(ws);
      }
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  function openMarkInactiveModal(member) {
    const memberId = String(member?.member_id || member?.id || "");
    setInactiveTargetMember({ ...member, id: memberId || member?.id });
    setInactiveReasonInput(
      member?.inactive_reason || (memberId ? inactiveReasons[memberId] : "") || ""
    );
    setInactiveError("");
  }

  async function handleConfirmMarkInactive(e) {
    e.preventDefault();
    if (!inactiveTargetMember) return;
    const memberIdStr = String(inactiveTargetMember.member_id || inactiveTargetMember.id || "");
    const reason = inactiveReasonInput.trim();
    if (!reason) {
      setInactiveError("Please provide a reason for marking this member as inactive.");
      return;
    }
    setInactiveError("");
    setMemberMsg("");
    try {
      const updated = await apiFetch(`/api/members/${memberIdStr}`, {
        method: "PATCH",
        body: JSON.stringify({
          membership_status: "inactive",
          inactive_reason: reason,
        }),
      });
      setInactiveReasons((prev) => ({ ...prev, [memberIdStr]: reason }));
      if (viewedMember && String(viewedMember.id) === memberIdStr) {
        setViewedMember({
          ...(updated || inactiveTargetMember),
          membership_status: "inactive",
          inactive_reason: reason,
        });
      }
      const fullName = formatMemberFullName(inactiveTargetMember) || "Member";
      setMemberMsg(`Marked ${fullName} as inactive (${reason}).`);
      setInactiveTargetMember(null);
      setInactiveReasonInput("");
      await loadMembers();
    } catch (err) {
      setInactiveError(err.message);
    }
  }

  async function handleMarkMemberActive(member) {
    const memberIdStr = String(member?.member_id || member?.id || "");
    if (!memberIdStr) return;
    const fullName = formatMemberFullName(member) || "Member";

    setReactivatingMemberId(memberIdStr);
    setMemberMsg("");
    try {
      const updated = await apiFetch(`/api/members/${memberIdStr}`, {
        method: "PATCH",
        body: JSON.stringify({
          membership_status: "active",
          inactive_reason: null,
        }),
      });

      setInactiveReasons((prev) => {
        const next = { ...prev };
        delete next[memberIdStr];
        return next;
      });

      if (viewedMember && String(viewedMember.id) === memberIdStr) {
        setViewedMember((prev) =>
          prev
            ? {
                ...prev,
                ...(updated || {}),
                membership_status: "active",
                inactive_reason: null,
              }
            : prev
        );
      }

      setMemberMsg(`${fullName} marked active.`);
      await loadMembers();
    } catch (err) {
      setMemberMsg(err.message);
    } finally {
      setReactivatingMemberId("");
    }
  }

  async function handleSaveMember(e) {
    e.preventDefault();
    setMemberMsg("");
    const normalizedFamilyRole = (memberForm.family_role || "").trim().toLowerCase() || null;
    const isDependentChild =
      memberModalMode === "create" &&
      ["child", "dependent"].includes(normalizedFamilyRole || "") &&
      !memberForm.user_id;

    const targetBranchId =
      (isBranchScopedUser && scopedBranchId) ||
      memberForm.branch_id ||
      getDefaultBranchForCreate() ||
      null;

    const primaryCc = (memberForm.country_code || "+233").trim() || "+233";
    const emergencyPhone = (memberForm.emergency_contact_phone || "").trim();
    const emergencyCc = emergencyPhone
      ? (memberForm.emergency_contact_country_code || primaryCc).trim() || primaryCc
      : null;

    const payload = {
      branch_id: targetBranchId,
      user_id: isDependentChild ? null : memberForm.user_id || null,
      family_id: memberForm.family_id || null,
      family_role: normalizedFamilyRole,
      first_name: (memberForm.first_name || "").trim(),
      other_names: (memberForm.other_names || "").trim() || null,
      last_name: (memberForm.last_name || "").trim(),
      country_code: primaryCc,
      phone: (memberForm.phone || "").trim(),
      email: (memberForm.email || "").trim() || null,
      gender: (memberForm.gender || "").trim() || null,
      date_of_birth: memberForm.date_of_birth || null,
      address: (memberForm.address || "").trim() || null,
      emergency_contact_name: (memberForm.emergency_contact_name || "").trim() || null,
      emergency_contact_country_code: emergencyCc,
      emergency_contact_phone: emergencyPhone || null,
      membership_status: memberForm.membership_status || "active",
      ...(memberForm.membership_status === "inactive" && (memberForm.inactive_reason || "").trim()
        ? { inactive_reason: (memberForm.inactive_reason || "").trim() }
        : {}),
    };
    try {
      if (memberModalMode === "edit" && editingMemberId) {
        const updated = await apiFetch(`/api/members/${editingMemberId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (memberForm.membership_status === "inactive" && (memberForm.inactive_reason || "").trim()) {
          setInactiveReasons((prev) => ({
            ...prev,
            [String(editingMemberId)]: (memberForm.inactive_reason || "").trim(),
          }));
        }
        setMemberMsg("Member information updated.");
        setViewedMember(updated);
      } else {
        const created = await apiFetch("/api/members", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        const inviteLink = created?.invite_url || "";
        const fullName = formatMemberFullName(created) || formatMemberFullName(payload);
        if (created?.id && inviteLink) {
          setMemberInviteLinks((prev) => ({ ...prev, [String(created.id)]: inviteLink }));
          setLatestCreatedInvite({ memberName: fullName, inviteUrl: inviteLink });
          setMemberMsg(`Member "${fullName}" created. Login invite link ready below.`);
        } else if (isDependentChild) {
          setMemberMsg(`Dependent member "${fullName}" created without a login account.`);
        } else {
          setMemberMsg(`Member "${fullName}" created.`);
        }
      }
      closeMemberModal();
      await loadMembers();
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleCreateDepartment(e) {
    e.preventDefault();
    setDeptMsg("");
    const targetBranch =
      (isBranchScopedUser && scopedBranchId) || newDeptBranchId || getDefaultBranchForCreate();
    try {
      const created = await apiFetch("/api/departments", {
        method: "POST",
        body: JSON.stringify({
          branch_id: targetBranch,
          name: newDeptName.trim(),
          description: newDeptDesc.trim() || null,
        }),
      });
      setNewDeptName("");
      setNewDeptDesc("");
      setDeptModalMode(null);
      setDeptMsg(`Created department "${created.name}".`);
      await loadDepartmentsAndWorkspace(String(created.id));
    } catch (err) {
      setDeptMsg(err.message);
    }
  }

  async function handleAssignDeptRole(e) {
    e.preventDefault();
    const targetDeptId = assignDeptId || workspaceDeptId;
    if (!assignMemberId || !targetDeptId) return;
    setDeptMsg("");
    try {
      await apiFetch(`/api/members/${assignMemberId}/departments`, {
        method: "POST",
        body: JSON.stringify({
          department_id: targetDeptId,
          role: assignDeptRole,
          is_primary: assignPrimary,
        }),
      });
      setDeptModalMode(null);
      setDeptMsg(`Assigned ${assignDeptRole} role.`);
      await loadDepartmentsAndWorkspace(targetDeptId, Boolean(workspaceDeptId));
    } catch (err) {
      setDeptMsg(err.message);
    }
  }

  async function handleUnassignDeptMember(dept, memberItem) {
    if (!dept?.id || !memberItem) return;
    const memberId = memberItem.member_id || memberItem.id;
    if (!memberId) return;

    setDeptMsg("");
    try {
      await apiFetch(`/api/members/${memberId}/departments/${dept.id}`, {
        method: "DELETE",
      });

      setDeptWorkspace((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          members: (prev.members || []).filter(
            (m) => String(m.member_id || m.id) !== String(memberId)
          ),
        };
      });

      setDeptMsg(`Unassigned ${memberItem.full_name || "member"} from ${dept.name}.`);

      if (viewedMember && String(viewedMember.id) === String(memberId)) {
        setViewedMemberDepts((prev) =>
          (prev || []).filter((d) => String(d.department_id || d.id) !== String(dept.id))
        );
      }
    } catch (err) {
      setDeptMsg(err.message);
    }
  }

  async function handleCreateDepartmentProject(e) {
    e.preventDefault();
    const targetDeptId = projectDeptId || workspaceDeptId;
    if (!targetDeptId) return;
    const activeDept = departments.find((d) => String(d.id) === String(targetDeptId));
    const targetBranchId =
      (isBranchScopedUser && scopedBranchId) ||
      projectBranchId ||
      activeDept?.branch_id ||
      deptWorkspace?.department?.branch_id ||
      getDefaultBranchForCreate();
    setDeptMsg("");
    try {
      await apiFetch("/api/department-finance/causes", {
        method: "POST",
        body: JSON.stringify({
          branch_id: targetBranchId,
          department_id: targetDeptId,
          title: projectTitle.trim(),
          description: projectDesc.trim() || null,
          target_amount: Number(projectTarget || 0),
          currency: getBranchCurrency(targetBranchId),
        }),
      });
      setProjectTitle("");
      setProjectDesc("");
      setProjectTarget("0.00");
      setDeptModalMode(null);
      setDeptMsg("Department project created.");
      await loadDepartmentsAndWorkspace(targetDeptId, Boolean(workspaceDeptId));
    } catch (err) {
      setDeptMsg(err.message);
    }
  }

  async function handleRecordDeptContribution(payload) {
    setDeptMsg("");
    const body = {
      ...payload,
      transaction_date:
        payload?.transaction_date || new Date().toISOString().slice(0, 10),
    };
    try {
      await apiFetch("/api/department-finance/contributions", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setDeptMsg("Department project contribution recorded.");
      await loadDepartmentsAndWorkspace(
        body.department_id || workspaceDeptId,
        Boolean(workspaceDeptId)
      );
    } catch (err) {
      setDeptMsg(err.message);
    }
  }

  async function handleVoidDeptContribution(contributionItem, reason) {
    const contribId = contributionItem?.id;
    if (!contribId) return;
    setDeptMsg("");
    try {
      await apiFetch(`/api/department-finance/contributions/${contribId}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: String(reason || "").trim() }),
      });
      setDeptMsg("Department project contribution voided.");
      await loadDepartmentsAndWorkspace(
        contributionItem?.department_id || workspaceDeptId,
        Boolean(workspaceDeptId)
      );
    } catch (err) {
      setDeptMsg(err.message);
      throw err;
    }
  }

  async function handleExportCausePdf(cause) {
    if (!cause?.id) return;
    setDeptMsg("");
    let url = "";
    let a = null;
    try {
      const res = await fetch(
        `${API_BASE}/api/department-finance/causes/${encodeURIComponent(String(cause.id))}/export.pdf`,
        {
          credentials: "include",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(formatApiErrorDetail(errData.detail, res.status));
      }
      const blob = await res.blob();
      url = URL.createObjectURL(blob);
      const safeTitle = String(cause.title || "project")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      a = document.createElement("a");
      a.href = url;
      a.download = `${safeTitle || "department-project"}-contributions.pdf`;
      document.body.appendChild(a);
      a.click();
    } catch (err) {
      setDeptMsg(err.message);
    } finally {
      if (a) a.remove();
      if (url) URL.revokeObjectURL(url);
    }
  }

  function openCreateEventModal(lockedDeptId = "", lockedBranchId = "") {
    setEventLockedDeptId(lockedDeptId ? String(lockedDeptId) : "");
    setEventDeptId(lockedDeptId ? String(lockedDeptId) : "");
    if (isBranchScopedUser && scopedBranchId) {
      setEventBranchId(scopedBranchId);
    } else if (lockedBranchId) {
      setEventBranchId(String(lockedBranchId));
    } else if (canSwitchDashboardBranches && overviewBranchFilter) {
      setEventBranchId(String(overviewBranchFilter));
    } else if (branches[0] && !eventBranchId) {
      setEventBranchId(String(branches[0].id));
    }
    setEventModalOpen(true);
  }

  async function handleCreateEvent(e) {
    e.preventDefault();
    setAttendanceMsg("");
    setDeptMsg("");
    const effectiveDeptId = eventLockedDeptId || eventDeptId || null;
    const targetBranch =
      (isBranchScopedUser && scopedBranchId) || eventBranchId || getDefaultBranchForCreate();
    try {
      const created = await apiFetch("/api/events", {
        method: "POST",
        body: JSON.stringify({
          branch_id: targetBranch,
          title: eventTitle.trim(),
          event_type: eventType.trim() || "service",
          department_id: effectiveDeptId,
          event_date: eventDate,
          start_time: eventStartTime.trim() || null,
          notes: eventNotes.trim() || null,
        }),
      });
      setEventTitle("");
      setEventStartTime("");
      setEventNotes("");
      setEventLockedDeptId("");
      setEventModalOpen(false);
      if (effectiveDeptId && workspaceDeptId) {
        setDeptMsg(`Created department event "${created.title}".`);
        await loadDepartmentsAndWorkspace(String(effectiveDeptId), true);
        setSelectedEventId(String(created.id));
        const attRows = await apiFetch(`/api/events/${created.id}/attendance`).catch(() => []);
        setEventAttendance(Array.isArray(attRows) ? attRows : []);
      } else {
        setAttendanceMsg(`Created event "${created.title}".`);
        await loadEventsAndAttendance(String(created.id));
      }
    } catch (err) {
      if (effectiveDeptId && workspaceDeptId) setDeptMsg(err.message);
      else setAttendanceMsg(err.message);
    }
  }

  async function handleRecordManualAttendance(e, overridePayload = null) {
    e.preventDefault();
    if (!selectedEventId) return;
    const isGuest = overridePayload?.attendee_type === "guest";
    const targetMemberId = isGuest ? null : overridePayload?.member_id || manualMemberId;
    if (!isGuest && !targetMemberId) return;
    if (isGuest && !String(overridePayload?.guest_name || "").trim()) return;

    setAttendanceMsg("");
    try {
      const body = isGuest
        ? {
            attendee_type: "guest",
            guest_name: String(overridePayload.guest_name).trim(),
            guest_phone: overridePayload.guest_phone
              ? String(overridePayload.guest_phone).trim()
              : null,
            status: overridePayload.status || manualStatus,
          }
        : {
            attendee_type: "member",
            member_id: targetMemberId,
            status: overridePayload?.status || manualStatus,
          };

      await apiFetch(`/api/events/${selectedEventId}/attendance`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setAttendanceMsg(
        isGuest ? `Guest "${body.guest_name}" attendance recorded.` : "Manual attendance recorded."
      );
      await loadEventsAndAttendance(selectedEventId);
      if (workspaceDeptId) {
        const ws = await apiFetch(`/api/departments/${workspaceDeptId}/workspace`).catch(() => null);
        if (ws) setDeptWorkspace(ws);
      }
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  async function submitScannedQrPayload(rawPayload) {
    if (!selectedEventId || !rawPayload.trim()) return;
    setAttendanceMsg("");
    try {
      const res = await apiFetch("/api/attendance/scan-member", {
        method: "POST",
        body: JSON.stringify({
          event_id: selectedEventId,
          member_qr_payload: rawPayload.trim(),
          status: scanStatus,
        }),
      });
      setMemberQrPayloadInput("");
      setAttendanceMsg(`Checked in ${res.member_name} (${res.status}) via QR.`);
      await loadEventsAndAttendance(selectedEventId);
      if (workspaceDeptId) {
        const ws = await apiFetch(`/api/departments/${workspaceDeptId}/workspace`).catch(() => null);
        if (ws) setDeptWorkspace(ws);
      }
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  async function handleScanMemberQr(e) {
    e.preventDefault();
    if (!selectedEventId || !memberQrPayloadInput.trim()) return;
    await submitScannedQrPayload(memberQrPayloadInput.trim());
  }

  async function handleCreateWelfareReport(e, override = null) {
    e?.preventDefault?.();
    setWelfareMsg("");

    const recipientType =
      override?.recipient_type === "hod" ? "hod" : "welfare_officer";
    const resolvedDeptId =
      recipientType === "hod"
        ? override?.department_id !== undefined
          ? override.department_id
          : welfareDeptId || null
        : null;

    if (recipientType === "hod" && !resolvedDeptId) {
      setWelfareMsg("Please select a department when sending a report to the Department HOD.");
      return;
    }

    const targetBranch =
      (isBranchScopedUser && scopedBranchId) || welfareBranchId || getDefaultBranchForCreate();

    try {
      await apiFetch("/api/welfare/reports", {
        method: "POST",
        body: JSON.stringify({
          recipient_type: recipientType,
          branch_id: targetBranch,
          department_id: resolvedDeptId,
          member_id: welfareMemberId || null,
          summary: welfareSummary.trim(),
          category: welfareCategory,
          wellbeing_status: wellbeingStatus || "needs_support",
          details: welfareDetails.trim() || null,
        }),
      });
      setWelfareSummary("");
      setWelfareDetails("");
      setWelfareDeptId("");
      setWelfareRecipientType("welfare_officer");
      setWellbeingStatus("needs_support");
      setWelfareModalOpen(false);
      setWelfareMsg("Welfare report submitted.");
      await loadWelfare(effectiveSelectedBranchId);
    } catch (err) {
      setWelfareMsg(err.message);
    }
  }

  async function handleDownloadCsv(path, filename) {
    setReportMsg("");
    let url = "";
    let a = null;
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      url = URL.createObjectURL(blob);
      a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
    } catch (err) {
      setReportMsg(err.message);
    } finally {
      if (a) a.remove();
      if (url) URL.revokeObjectURL(url);
    }
  }

  function togglePermInList(list, perm) {
    return list.includes(perm) ? list.filter((p) => p !== perm) : [...list, perm];
  }

  async function handleCreateCustomRole(e) {
    e.preventDefault();
    setRoleStatusMsg("");
    try {
      const created = await apiFetch("/api/roles", {
        method: "POST",
        body: JSON.stringify({
          name: newRoleName,
          description: newRoleDesc,
          permissions: newRolePerms,
        }),
      });
      setNewRoleName("");
      setNewRoleDesc("");
      setRoleStatusMsg(`Created custom role "${created.name}".`);
      sessionBootstrapKeyRef.current = "";
      await loadSessionAndData();
      setSelectedRoleId(String(created.id));
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }

  function onSelectRoleToEdit(idStr) {
    setSelectedRoleId(idStr);
    const r = roles.find((item) => String(item.id) === idStr);
    if (r) {
      setEditRolePerms(Array.isArray(r.permissions) ? r.permissions : []);
      setEditRoleDesc(r.description || "");
    }
  }

  async function handleSaveRolePermissions(e) {
    e.preventDefault();
    if (!selectedRoleId) return;
    setRoleStatusMsg("");
    try {
      await apiFetch(`/api/roles/${selectedRoleId}`, {
        method: "PATCH",
        body: JSON.stringify({
          description: editRoleDesc,
          permissions: editRolePerms,
        }),
      });
      setRoleStatusMsg("Role permissions updated.");
      sessionBootstrapKeyRef.current = "";
      await loadSessionAndData();
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }

  function handleFlierFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setFlierUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function openNewPostModal(lockedDeptId = "", lockedBranchId = "") {
    const cleanDeptId = normalizeIdArg(lockedDeptId);
    const cleanBranchId = normalizeIdArg(lockedBranchId);
    const fallbackBranch =
      (isBranchScopedUser && scopedBranchId) ||
      cleanBranchId ||
      (cleanDeptId
        ? normalizeIdArg(
            departments.find((d) => String(d.id) === cleanDeptId)?.branch_id ||
              deptWorkspace?.department?.branch_id ||
              ""
          )
        : "") ||
      getDefaultBranchForCreate();
    setFeedMsg("");
    setDeptMsg("");
    setEditingPostId(null);
    setPostBranchId(fallbackBranch);
    setPostDeptId(cleanDeptId);
    setPostCategory("announcement");
    setPostTitle("");
    setScriptureRef("");
    setScriptureText("");
    setFlierUrl("");
    setPostBody("");
    setPostModalOpen(true);
  }

  function startEditingPost(post) {
    setFeedMsg("");
    setDeptMsg("");
    setEditingPostId(post.id);
    setPostBranchId(
      (isBranchScopedUser && scopedBranchId) || normalizeIdArg(post.branch_id) || ""
    );
    setPostDeptId(normalizeIdArg(post.department_id) || "");
    setPostCategory(post.category || "announcement");
    setPostTitle(post.title || "");
    setScriptureRef(post.scripture_reference || "");
    setScriptureText(post.scripture_text || "");
    setFlierUrl(post.flier_url || "");
    setPostBody(post.body || "");
    setPostModalOpen(true);
  }

  function closePostModal() {
    setPostModalOpen(false);
    setEditingPostId(null);
    setPostDeptId("");
  }

  async function handleSaveAnnouncement(e) {
    e.preventDefault();
    setFeedMsg("");
    setDeptMsg("");
    const rawDept = normalizeIdArg(postDeptId);
    const effectiveDeptId = rawDept || null;
    const rawBranch = (isBranchScopedUser && scopedBranchId) || normalizeIdArg(postBranchId);
    const targetBranch = UUID_REGEX.test(rawBranch) ? rawBranch : rawBranch || null;
    const payload = {
      branch_id: targetBranch,
      department_id: effectiveDeptId,
      category: postCategory,
      title: postTitle.trim(),
      scripture_reference: scriptureRef.trim() || null,
      scripture_text: scriptureText.trim() || null,
      flier_url: flierUrl || null,
      body: postBody.trim(),
    };
    try {
      let savedPost = null;
      if (editingPostId) {
        savedPost = await apiFetch(`/api/announcements/${editingPostId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setFeedMsg("Announcement updated.");
      } else {
        savedPost = await apiFetch("/api/announcements", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setFeedMsg("Announcement published.");
      }
      closePostModal();
      const postsData = await fetchAnnouncements(categoryFilter, announcementScopeFilter);
      if (Array.isArray(postsData)) setAnnouncements(postsData);
      if (effectiveDeptId && workspaceDeptId) {
        setDeptMsg(
          editingPostId ? "Department announcement updated." : "Department announcement published."
        );
        await loadDepartmentsAndWorkspace(String(effectiveDeptId), true);
        if (savedPost) {
          setDeptWorkspace((prev) => {
            if (!prev) return prev;
            const prevList = Array.isArray(prev.announcements) ? prev.announcements : [];
            const exists = prevList.some((p) => String(p.id) === String(savedPost.id));
            return {
              ...prev,
              announcements: exists
                ? prevList.map((p) => (String(p.id) === String(savedPost.id) ? savedPost : p))
                : [savedPost, ...prevList],
            };
          });
        }
      }
    } catch (err) {
      if (effectiveDeptId && workspaceDeptId) setDeptMsg(err.message);
      else setFeedMsg(err.message);
    }
  }

  async function handleDeleteAnnouncement(post) {
    if (!canEditAnnouncements) return;
    const confirmed = window.confirm(`Delete "${post.title}"? This action cannot be undone.`);
    if (!confirmed) return;
    setFeedMsg("");
    try {
      await apiFetch(`/api/announcements/${post.id}`, { method: "DELETE" });
      if (editingPostId === post.id) closePostModal();
      setAnnouncements((prev) => prev.filter((p) => p.id !== post.id));
      setCommentDrafts((prev) => {
        if (!prev || !(post.id in prev)) return prev;
        const next = { ...prev };
        delete next[post.id];
        return next;
      });
      setFeedMsg("Announcement deleted.");
    } catch (err) {
      setFeedMsg(err.message);
    }
  }

  async function handleToggleLike(postId) {
    try {
      const updated = await apiFetch(`/api/announcements/${postId}/like`, { method: "POST" });
      setAnnouncements((prev) => prev.map((p) => (p.id === postId ? updated : p)));
    } catch (err) {
      setFeedMsg(err.message);
    }
  }

  async function handleAddComment(e, postId) {
    e.preventDefault();
    const text = (commentDrafts[postId] || "").trim();
    if (!text) return;
    try {
      const updated = await apiFetch(`/api/announcements/${postId}/comments`, {
        method: "POST",
        body: JSON.stringify({ content: text }),
      });
      setAnnouncements((prev) => prev.map((p) => (p.id === postId ? updated : p)));
      setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
    } catch (err) {
      setFeedMsg(err.message);
    }
  }

  const activeWorkspaceDept = useMemo(() => {
    if (!workspaceDeptId) return null;
    if (
      deptWorkspace?.department &&
      String(deptWorkspace.department.id) === String(workspaceDeptId)
    ) {
      return deptWorkspace.department;
    }
    return departments.find((d) => String(d.id) === String(workspaceDeptId)) || null;
  }, [workspaceDeptId, deptWorkspace, departments]);

  const canViewWorkspaceMemberDetails = useMemo(() => {
    const deptIdStr = String(workspaceDeptId || activeWorkspaceDept?.id || "");
    if (!deptIdStr) return false;
    if (Boolean(isGlobalAdmin)) return true;
    if (leaderDeptIds instanceof Set && leaderDeptIds.has(deptIdStr)) return true;
    const wsRole = String(deptWorkspace?.current_user_dept_role || "")
      .trim()
      .toLowerCase();
    return DEPT_LEADER_ROLES.has(wsRole);
  }, [
    workspaceDeptId,
    activeWorkspaceDept?.id,
    isGlobalAdmin,
    leaderDeptIds,
    deptWorkspace?.current_user_dept_role,
  ]);

  const navItems = useMemo(() => {
    const pinnedOrder = new Map([
      ["overview", 0],
      ["my_profile", 1],
    ]);

    const items = [
      { key: "overview", label: "Dashboard Overview", allowed: hasPermission("dashboard.view") },
      { key: "my_profile", label: "My Profile", allowed: true },
      { key: "announcements", label: "Newsletter & Announcements", allowed: true },
      { key: "assets", label: "Asset Registry", allowed: canViewAssets },
      { key: "branches", label: "Branches & Settings", allowed: canManageBranchesAndChurch },
      { key: "departments", label: "Departments", allowed: canViewDepartments },
      {
        key: "events",
        label: isStaffCheckInOperator ? "Events & Attendance" : "Events",
        allowed: true,
      },
      { key: "finance", label: "Finance", allowed: canViewFinance },
      { key: "members", label: "Members & Directory", allowed: hasPermission("members.view") },
      {
        key: "my_contributions",
        label: memberPortalSummary?.dashboard_label || "My Contributions",
        allowed:
          (!canViewAllContributions || roleName === "member") &&
          memberPortalSummary?.dashboard_label !== null,
      },
      {
        key: "reports",
        label: "Reports & Audits",
        allowed: hasPermission("reports.view") || hasPermission("audit.view"),
      },
      { key: "roles", label: "Roles & Permissions", allowed: canManageRoles },
      { key: "settings", label: "Settings", allowed: true },
      { key: "welfare", label: "Welfare", allowed: hasPermission("welfare.view") },
    ];

    return items
      .filter((item) => item.allowed)
      .sort((a, b) => {
        const pinA = pinnedOrder.has(a.key) ? pinnedOrder.get(a.key) : Number.MAX_SAFE_INTEGER;
        const pinB = pinnedOrder.has(b.key) ? pinnedOrder.get(b.key) : Number.MAX_SAFE_INTEGER;
        if (pinA !== pinB) return pinA - pinB;
        return a.label.localeCompare(b.label);
      });
  }, [
    hasPermission,
    canViewDepartments,
    isStaffCheckInOperator,
    canViewAllContributions,
    canViewFinance,
    canViewAssets,
    roleName,
    memberPortalSummary,
    canManageRoles,
    canManageBranchesAndChurch,
  ]);

  useEffect(() => {
    if (!token || !me || navItems.length === 0) return;
    const allowedKeys = new Set(navItems.map((item) => item.key));
    if (activeTab === "expenses" && canViewFinance) return;
    if (activeTab === "contributions" && canViewAllContributions) return;
    if (!allowedKeys.has(activeTab)) {
      const fallbackTab = allowedKeys.has("overview") ? "overview" : navItems[0].key;
      setActiveTab(fallbackTab);
    }
  }, [token, me, navItems, activeTab, canViewFinance, canViewAllContributions]);

  if (platformConsoleOpen) {
    return (
      <PlatformAdminConsole
        apiBaseUrl={API_BASE}
        onExitConsole={() => {
          setPlatformConsoleOpen(false);
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete("platform_admin");
            const lowerPath = url.pathname.toLowerCase();
            if (lowerPath === "/platform" || lowerPath === "/platform-admin") {
              url.pathname = "/";
            }
            window.history.replaceState({}, document.title, url.toString());
          } catch {
            // ignore history errors
          }
        }}
      />
    );
  }

  if (!token) {
    return (
      <PublicAuthViews
        apiBaseUrl={API_BASE}
        bgImageUrl={VINEYARD_BG_URL}
        usherParams={usherParams}
        onClearUsherParams={clearUsherParamsFromUrl}
        memberJoinParams={memberJoinParams}
        inviteToken={inviteToken}
        onClearInviteToken={() => setInviteToken("")}
        resetToken={resetToken}
        onClearResetToken={clearResetTokenFromUrl}
        onApplySessionTokens={applySessionTokens}
        sessionNotice={sessionNotice}
        onClearSessionNotice={() => setSessionNotice("")}
        statusBanner={memberMsg}
        onSetStatusBanner={setMemberMsg}
        onRecordActivity={recordUserActivity}
      />
    );
  }

  const viewedMemberIdStr = String(viewedMember?.id || "");
  const viewedMemberInviteLink =
    viewedMember?.invite_url || (viewedMemberIdStr ? memberInviteLinks[viewedMemberIdStr] : "");
  const viewedMemberInactiveReason =
    viewedMember?.inactive_reason ||
    (viewedMemberIdStr ? inactiveReasons[viewedMemberIdStr] : "");
  const isViewedMemberInactive =
    (viewedMember?.membership_status || "active").toLowerCase() === "inactive";
  const canShowViewedMemberModal =
    viewedMember &&
    activeTab !== "members" &&
    (!viewedMemberReadOnlyDept || canViewWorkspaceMemberDetails);

  return (
    <div className="vy-theme-neutral min-h-screen bg-slate-50 text-slate-900">
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #printable-receipt-card,
          #printable-receipt-card * {
            visibility: visible;
          }
          #printable-receipt-card {
            position: fixed;
            left: 50%;
            top: 24px;
            transform: translateX(-50%);
            width: 380px;
            max-width: 100%;
            box-shadow: none !important;
            border: 1px solid #0f172a !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200/80 px-3 sm:px-5 py-2.5 sm:py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setDrawerOpen((v) => !v)}
            className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0"
          >
            <svg
              className="w-5 h-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
          <span className="font-semibold text-sm sm:text-base text-slate-900 truncate">
            {appBarTitle}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canSwitchDashboardBranches && (
            <select
              aria-label="Select active branch"
              value={overviewBranchFilter}
              onChange={(e) => applyDashboardBranchFilter(e.target.value)}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm bg-white text-slate-900 max-w-[165px] sm:max-w-[220px]"
            >
              <option value="">All Branches</option>
              {(branches || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          {isTabLoading && (
            <div
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full shrink-0"
            >
              <SpinnerIcon className="w-3.5 h-3.5 text-emerald-700" />
              <span>Loading...</span>
            </div>
          )}
        </div>
      </header>

      {usherParams && (
        <div className="no-print bg-emerald-50 border-b border-emerald-200 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-emerald-950">
          <div className="min-w-0">
            <span className="font-semibold">Usher Check-In Link Active:</span>{" "}
            {usherEventInfo ? (
              <span>
                {usherEventInfo.title} ({usherEventInfo.event_date}) •{" "}
                {usherEventInfo.attendance_count ?? 0} checked in
              </span>
            ) : usherEventError ? (
              <span className="text-rose-700">{usherEventError}</span>
            ) : (
              <span>Verifying check-in link...</span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isStaffCheckInOperator && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab("events");
                  if (usherParams.eventId) {
                    setSelectedEventId(String(usherParams.eventId));
                    setOpenAttendanceSheetEventId(String(usherParams.eventId));
                  }
                }}
                className="px-3 py-1 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
              >
                Open Check-In Sheet
              </button>
            )}
            <button
              type="button"
              onClick={clearUsherParamsFromUrl}
              className="px-2.5 py-1 rounded-lg border border-emerald-300 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-100"
            >
              Clear Link
            </button>
          </div>
        </div>
      )}

      {/* Member Details Modal (accessible from Departmental Workspace & any tab) */}
      {canShowViewedMemberModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-base text-slate-900">
                    {formatMemberFullName(viewedMember)}
                  </h3>
                  {viewedMemberReadOnlyDept && viewedMember.dept_role && (
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full border bg-slate-100 text-slate-800 border-slate-200">
                      {viewedMember.dept_role}
                    </span>
                  )}
                  {viewedMemberReadOnlyDept && viewedMember.dept_is_primary && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Primary
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Status: {viewedMember.membership_status || "active"} • Branch:{" "}
                  {branchNameById[String(viewedMember.branch_id)] || "—"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setViewedMember(null);
                  setViewedMemberReadOnlyDept(false);
                }}
                className="text-xs text-slate-600 underline"
              >
                Close
              </button>
            </div>

            {isViewedMemberInactive && viewedMemberInactiveReason && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                <span className="font-semibold">Inactive Reason:</span> {viewedMemberInactiveReason}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
              <div>
                <span className="font-medium text-slate-900">Phone:</span>{" "}
                {formatMemberPhone(viewedMember.country_code, viewedMember.phone)}
              </div>
              <div>
                <span className="font-medium text-slate-900">Email:</span> {viewedMember.email || "—"}
              </div>
              <div>
                <span className="font-medium text-slate-900">Gender:</span> {viewedMember.gender || "—"}
              </div>
              <div>
                <span className="font-medium text-slate-900">Date of Birth:</span>{" "}
                {viewedMember.date_of_birth ? String(viewedMember.date_of_birth).slice(0, 10) : "—"}
              </div>
              <div className="sm:col-span-2">
                <span className="font-medium text-slate-900">Address:</span>{" "}
                {viewedMember.address || "—"}
              </div>
              <div className="sm:col-span-2 rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <span className="font-medium text-slate-900">Emergency Contact:</span>{" "}
                  {viewedMember.emergency_contact_name || "—"}
                </div>
                <div>
                  <span className="font-medium text-slate-900">Emergency Phone:</span>{" "}
                  {formatMemberPhone(
                    viewedMember.emergency_contact_country_code,
                    viewedMember.emergency_contact_phone
                  )}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3 space-y-2">
              <div className="text-xs font-semibold text-slate-900">Assigned Departments</div>
              {viewedMemberDepts.length === 0 ? (
                <div className="text-xs text-slate-500">No departments assigned.</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {viewedMemberDepts.map((dept) => {
                    const deptId = dept.department_id || dept.id;
                    const isCurrentDept =
                      workspaceDeptId && String(deptId) === String(workspaceDeptId);
                    const canRemoveChip =
                      canAssignDeptRoles && (!viewedMemberReadOnlyDept || isCurrentDept);
                    return (
                      <span
                        key={deptId}
                        className="inline-flex items-center gap-1.5 text-xs bg-slate-100 text-slate-800 px-2.5 py-1 rounded-full"
                      >
                        {dept.department_name || dept.name} ({dept.role || "member"})
                        {dept.is_primary && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            Primary
                          </span>
                        )}
                        {canRemoveChip && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMemberDepartment(viewedMember, dept)}
                            className="text-rose-700 hover:underline ml-0.5"
                            title="Remove from department"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {!viewedMemberReadOnlyDept && viewedMemberInviteLink && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5">
                <div className="text-xs font-medium text-slate-800">Member Invite Link</div>
                <div className="text-[11px] text-slate-600 break-all">{viewedMemberInviteLink}</div>
                <button
                  type="button"
                  onClick={() => handleCopyText(viewedMemberInviteLink, "Invite link")}
                  className="px-2.5 py-1 rounded border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  Copy Invite Link
                </button>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              {viewedMemberReadOnlyDept ? (
                canAssignDeptRoles &&
                activeWorkspaceDept && (
                  <button
                    type="button"
                    onClick={async () => {
                      await handleUnassignDeptMember(activeWorkspaceDept, viewedMember);
                      setViewedMember(null);
                      setViewedMemberReadOnlyDept(false);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    Unassign from Department
                  </button>
                )
              ) : (
                <>
                  {canViewAllContributions && (
                    <button
                      type="button"
                      onClick={() => handleViewMemberContributions(viewedMember)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50"
                    >
                      Contributions
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handlePrintMemberPass(viewedMember)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    Print Pass
                  </button>
                  {canWriteMembers && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleGenerateInviteLink(viewedMember)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                      >
                        Generate Invite
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartEditMember(viewedMember)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        Edit
                      </button>
                      {isViewedMemberInactive ? (
                        <button
                          type="button"
                          disabled={reactivatingMemberId === viewedMemberIdStr}
                          onClick={() => handleMarkMemberActive(viewedMember)}
                          className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          {reactivatingMemberId === viewedMemberIdStr ? "Activating..." : "Mark Active"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openMarkInactiveModal(viewedMember)}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs font-medium text-rose-700 hover:bg-rose-100"
                        >
                          Mark Inactive
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {receiptModalData && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <div
            id="printable-receipt-card"
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-xs font-semibold uppercase text-emerald-700">
                  {organizationName}
                </span>
                <h3 className="text-lg font-bold text-slate-900">
                  Official Contribution Receipt
                </h3>
                <p className="text-xs text-slate-600">
                  Receipt #:{" "}
                  <span className="font-semibold text-slate-900">
                    {receiptModalData.receiptNumber}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModalData(null)}
                className="no-print text-xs text-slate-600 underline"
              >
                Close
              </button>
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Date:</span>
                <span className="font-medium text-slate-900">{receiptModalData.transactionDate}</span>
              </div>
              {receiptModalData.branchName && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Branch:</span>
                  <span className="font-medium text-slate-900">{receiptModalData.branchName}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">Category:</span>
                <span className="font-medium text-slate-900">{receiptModalData.categoryName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Contributor:</span>
                <span className="font-medium text-slate-900">{receiptModalData.contributorName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Payment Method:</span>
                <span className="font-medium text-slate-900">{receiptModalData.paymentMethod}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Status:</span>
                <span className="font-medium text-slate-900">{receiptModalData.status}</span>
              </div>
              {receiptModalData.referenceNumber && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Reference:</span>
                  <span className="font-medium text-slate-900">{receiptModalData.referenceNumber}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-100 text-base font-bold text-slate-900">
                <span>Amount:</span>
                <span>{formatMoney(receiptModalData.amount, receiptModalData.currency)}</span>
              </div>
            </div>

            <div className="no-print flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReceiptModalData(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}

      {eventModalOpen &&
        (canWriteEvents ||
          (eventLockedDeptId && canManageDeptWorkspace(eventLockedDeptId))) && (
          <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
            <form
              onSubmit={handleCreateEvent}
              className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-xl w-full p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-base text-slate-900">
                  {eventLockedDeptId ? "Create Department Event" : "Create Event / Service"}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setEventLockedDeptId("");
                    setEventModalOpen(false);
                  }}
                  className="text-xs text-slate-600 underline"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {isBranchScopedUser ? (
                  renderLockedBranchField(eventBranchId || scopedBranchId, "Branch")
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Branch</label>
                    <select
                      required
                      value={eventBranchId}
                      onChange={(e) => setEventBranchId(e.target.value)}
                      className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700">Title</label>
                  <input
                    type="text"
                    required
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder="e.g., Choir Rehearsal or Sunday Service"
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Date</label>
                  <input
                    type="date"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Event Type
                  </label>
                  <input
                    type="text"
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value)}
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Department
                  </label>
                  {eventLockedDeptId ? (
                    <input
                      type="text"
                      readOnly
                      value={
                        departments.find((d) => String(d.id) === String(eventLockedDeptId))
                          ?.name || "Assigned Department"
                      }
                      className="mt-1 w-full border border-slate-200 bg-slate-50 rounded-lg px-3 py-2 text-sm text-slate-900"
                    />
                  ) : (
                    <select
                      value={eventDeptId}
                      onChange={(e) => setEventDeptId(e.target.value)}
                      className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                    >
                      <option value="">All Church / General</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Start Time
                  </label>
                  <input
                    type="text"
                    value={eventStartTime}
                    onChange={(e) => setEventStartTime(e.target.value)}
                    placeholder="e.g., 08:00 AM or 5pm"
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEventLockedDeptId("");
                    setEventModalOpen(false);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  Create Event
                </button>
              </div>
            </form>
          </div>
        )}

      {/* Shell-level Announcement Modal (works from DepartmentsTab & AnnouncementsTab) */}
      {postModalOpen && canEditAnnouncements && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAnnouncement}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">
                {editingPostId ? "Edit Announcement" : "New Announcement"}
              </h3>
              <button
                type="button"
                onClick={closePostModal}
                className="text-xs text-slate-600 underline"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Category</label>
                <select
                  value={postCategory}
                  onChange={(e) => setPostCategory(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="announcement">Announcement</option>
                  <option value="newsletter">Newsletter</option>
                  <option value="devotional">Devotional</option>
                </select>
              </div>

              {isBranchScopedUser ? (
                renderLockedBranchField(postBranchId || scopedBranchId, "Branch")
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-700">Branch</label>
                  <select
                    value={postBranchId}
                    onChange={(e) => setPostBranchId(e.target.value)}
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="">All Branches</option>
                    {(branches || []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {postDeptId && (
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                Department:{" "}
                <span className="font-semibold">
                  {deptNameById[String(postDeptId)] ||
                    activeWorkspaceDept?.name ||
                    "Assigned Department"}
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700">Title</label>
              <input
                type="text"
                required
                value={postTitle}
                onChange={(e) => setPostTitle(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Scripture Reference
                </label>
                <input
                  type="text"
                  value={scriptureRef}
                  onChange={(e) => setScriptureRef(e.target.value)}
                  placeholder="e.g., Psalm 150:6"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Flier Image</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFlierFileChange}
                  className="mt-1 w-full text-xs text-slate-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Scripture Text</label>
              <textarea
                rows={2}
                value={scriptureText}
                onChange={(e) => setScriptureText(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Message</label>
              <textarea
                rows={4}
                required
                value={postBody}
                onChange={(e) => setPostBody(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            {flierUrl && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-2">
                <img
                  src={flierUrl}
                  alt="Flier preview"
                  className="h-14 w-20 object-cover rounded"
                />
                <button
                  type="button"
                  onClick={() => setFlierUrl("")}
                  className="text-xs text-rose-700 underline"
                >
                  Remove flier
                </button>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={closePostModal}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                {editingPostId ? "Save Changes" : "Publish"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="relative w-full">
        {drawerOpen && (
          <div className="no-print fixed inset-0 z-40 flex">
            <div
              className="fixed inset-0 bg-slate-950/40"
              onClick={() => setDrawerOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-50 h-screen w-64 max-w-[85vw] bg-white border-r border-slate-200/80 shadow-xl p-3 flex flex-col justify-between overflow-hidden shrink-0">
              <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-1">
                {navItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.key);
                      setDrawerOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium ${
                      activeTab === item.key
                        ? "bg-emerald-50 text-emerald-800 font-semibold"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-2 shrink-0 bg-white">
                <div className="px-3 py-1 text-xs font-medium text-slate-700 truncate">
                  {me?.full_name || "User"} ({roleName || "role"})
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    handleLogout();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800"
                >
                  Sign Out
                </button>
              </div>
            </aside>
          </div>
        )}

        <main className="w-full max-w-none px-3 sm:px-5 lg:px-6 py-4 sm:py-6 space-y-6">
          {activeTab === "overview" && (
            <OverviewTab
              canSwitchDashboardBranches={canSwitchDashboardBranches}
              isGlobalAdmin={isGlobalAdmin}
              roleName={roleName}
              overviewBranchFilter={overviewBranchFilter}
              branches={branches}
              church={church}
              summary={summary}
              financeSummary={financeSummary}
              memberPortalSummary={memberPortalSummary}
              members={members}
              departments={departments}
              announcements={announcements}
              categories={categories}
              recentContributions={recentContributions}
              recentContribCategoryFilter={recentContribCategoryFilter}
              onChangeRecentContribCategory={setRecentContribCategoryFilter}
              branchNameById={branchNameById}
              categoryNameById={categoryNameById}
              getBranchCurrency={getBranchCurrency}
            />
          )}

          {activeTab === "members" && (
            <MembersTab
              members={members}
              branches={branches}
              users={users}
              familyGroups={familyGroups}
              branchNameById={branchNameById}
              organizationName={organizationName}
              isBranchScopedUser={isBranchScopedUser}
              scopedBranchId={scopedBranchId}
              canWriteMembers={canWriteMembers}
              canAssignDeptRoles={canAssignDeptRoles}
              canViewAllContributions={canViewAllContributions}
              memberSearch={memberSearch}
              onChangeMemberSearch={setMemberSearch}
              memberBranchFilter={memberBranchFilter}
              onChangeMemberBranchFilter={(nextBr) => {
                setMemberBranchFilter(nextBr);
                if (canSwitchDashboardBranches) setOverviewBranchFilter(nextBr);
              }}
              memberStatusFilter={memberStatusFilter}
              onChangeMemberStatusFilter={setMemberStatusFilter}
              onSearchMembers={() => loadMembers(memberBranchFilter)}
              memberMsg={memberMsg}
              latestCreatedInvite={latestCreatedInvite}
              onDismissLatestInvite={() => setLatestCreatedInvite(null)}
              memberInviteLinks={memberInviteLinks}
              inactiveReasons={inactiveReasons}
              viewedMember={viewedMember}
              viewedMemberDepts={viewedMemberDepts}
              onViewMemberDetails={handleViewMemberDetails}
              onCloseViewedMember={() => {
                setViewedMember(null);
                setViewedMemberReadOnlyDept(false);
              }}
              onViewMemberContributions={handleViewMemberContributions}
              onPrintMemberPass={handlePrintMemberPass}
              onBulkPrintMemberPasses={handleBulkPrintMemberPasses}
              onGenerateInviteLink={handleGenerateInviteLink}
              onBulkGenerateInviteLinks={handleBulkGenerateInviteLinks}
              onShareBulkInviteLinks={handleShareBulkInviteLinks}
              onRemoveMemberDepartment={handleRemoveMemberDepartment}
              onCopyText={handleCopyText}
              onCopyMemberSignupLink={handleCopyMemberSignupLink}
              onDownloadImportTemplate={handleDownloadMemberImportTemplate}
              importModalOpen={importModalOpen}
              onOpenImportModal={() => {
                setImportResult(null);
                setImportModalOpen(true);
              }}
              onCloseImportModal={() => {
                if (importingMembers) return;
                setImportModalOpen(false);
              }}
              importCsvText={importCsvText}
              onChangeImportCsvText={setImportCsvText}
              importedFileName={importedFileName}
              onChangeImportedFileName={setImportedFileName}
              importCreateInvites={importCreateInvites}
              onChangeImportCreateInvites={setImportCreateInvites}
              importResult={importResult}
              importingMembers={importingMembers}
              onSubmitImportMembers={handleSubmitMemberImport}
              inactiveTargetMember={inactiveTargetMember}
              inactiveReasonInput={inactiveReasonInput}
              inactiveError={inactiveError}
              onOpenMarkInactiveModal={openMarkInactiveModal}
              onChangeInactiveReasonInput={setInactiveReasonInput}
              onCloseMarkInactiveModal={() => {
                setInactiveTargetMember(null);
                setInactiveReasonInput("");
                setInactiveError("");
              }}
              onConfirmMarkInactive={handleConfirmMarkInactive}
              onMarkMemberActive={handleMarkMemberActive}
              reactivatingMemberId={reactivatingMemberId}
              memberModalMode={memberModalMode}
              memberForm={memberForm}
              onChangeMemberForm={setMemberForm}
              onOpenCreateMember={handleOpenCreateMember}
              onStartEditMember={handleStartEditMember}
              onCloseMemberModal={closeMemberModal}
              onSaveMember={handleSaveMember}
              onCreateFamilyGroup={handleCreateFamilyGroup}
            />
          )}

          {activeTab === "departments" && (
            <DepartmentsTab
              authToken={token}
              apiBaseUrl={API_BASE}
              departments={departments}
              deptCauses={deptCauses}
              deptContributions={deptContributions}
              announcements={announcements}
              deptWorkspace={deptWorkspace}
              workspaceDeptId={workspaceDeptId}
              activeWorkspaceDept={activeWorkspaceDept}
              leaderDeptIds={leaderDeptIds}
              assignedDeptIds={assignedDeptIds}
              isGlobalAdmin={isGlobalAdmin}
              isAnyDeptLeader={isAnyDeptLeader}
              isBranchScopedUser={isBranchScopedUser}
              scopedBranchId={scopedBranchId}
              canWriteDepartments={canWriteDepartments}
              canAssignDeptRoles={canAssignDeptRoles}
              canManageDeptWorkspace={canManageDeptWorkspace}
              branches={branches}
              members={members}
              branchNameById={branchNameById}
              getBranchCurrency={getBranchCurrency}
              deptMsg={deptMsg}
              onEnterWorkspace={handleEnterDepartmentWorkspace}
              onExitWorkspace={handleExitDepartmentWorkspace}
              onOpenMemberDetails={
                canViewWorkspaceMemberDetails
                  ? (member) => handleViewMemberDetails(member, { readOnlyDept: true })
                  : null
              }
              onOpenCreateEventModal={openCreateEventModal}
              onOpenCreateAnnouncementModal={openNewPostModal}
              onOpenEventInAttendance={async (ev) => {
                if (!ev?.id) return;
                const evIdStr = String(ev.id);
                const deptIdStr = ev.department_id ? String(ev.department_id) : workspaceDeptId || "";
                setReturnToDeptWorkspaceId(deptIdStr);
                setSheetTargetEvent(ev);
                setSelectedEventId(evIdStr);
                setOpenAttendanceSheetEventId(evIdStr);
                setActiveTab("events");
                const attRows = await apiFetch(`/api/events/${evIdStr}/attendance`).catch(
                  () => []
                );
                setEventAttendance(Array.isArray(attRows) ? attRows : []);
              }}
              onCopyUsherCheckInLink={handleCopyUsherCheckInLink}
              onRecordDeptContribution={handleRecordDeptContribution}
              onVoidDeptContribution={handleVoidDeptContribution}
              onExportCausePdf={handleExportCausePdf}
              deptModalMode={deptModalMode}
              onOpenDeptModal={setDeptModalMode}
              onCloseDeptModal={() => setDeptModalMode(null)}
              newDeptBranchId={newDeptBranchId}
              onChangeNewDeptBranchId={setNewDeptBranchId}
              newDeptName={newDeptName}
              onChangeNewDeptName={setNewDeptName}
              newDeptDesc={newDeptDesc}
              onChangeNewDeptDesc={setNewDeptDesc}
              onCreateDepartment={handleCreateDepartment}
              assignMemberId={assignMemberId}
              onChangeAssignMemberId={setAssignMemberId}
              assignDeptId={assignDeptId}
              onChangeAssignDeptId={setAssignDeptId}
              assignDeptRole={assignDeptRole}
              onChangeAssignDeptRole={setAssignDeptRole}
              assignPrimary={assignPrimary}
              onChangeAssignPrimary={setAssignPrimary}
              onAssignDeptRole={handleAssignDeptRole}
              onUnassignDeptMember={handleUnassignDeptMember}
              projectBranchId={projectBranchId}
              onChangeProjectBranchId={setProjectBranchId}
              projectDeptId={projectDeptId}
              onChangeProjectDeptId={setProjectDeptId}
              projectTitle={projectTitle}
              onChangeProjectTitle={setProjectTitle}
              projectTarget={projectTarget}
              onChangeProjectTarget={setProjectTarget}
              projectDesc={projectDesc}
              onChangeProjectDesc={setProjectDesc}
              onCreateDepartmentProject={handleCreateDepartmentProject}
              onSelectDeptEvent={async (evId) => {
                if (!evId) return;
                const evIdStr = String(evId);
                setSelectedEventId(evIdStr);
                const attRows = await apiFetch(`/api/events/${evIdStr}/attendance`).catch(
                  () => []
                );
                setEventAttendance(Array.isArray(attRows) ? attRows : []);
              }}
              eventsTabProps={{
                hasLinkedMemberProfile: Boolean(myProfile?.id),
                memberAttendanceByEventId,
                memberJoinedAt: myProfile?.created_at || me?.created_at || "",
                attendanceMsg,
                selectedEventId,
                eventAttendance,
                attendeeSearch,
                onChangeAttendeeSearch: setAttendeeSearch,
                attendeeStatusFilter,
                onChangeAttendeeStatusFilter: setAttendeeStatusFilter,
                manualMemberId,
                onChangeManualMemberId: setManualMemberId,
                manualStatus,
                onChangeManualStatus: setManualStatus,
                qrCameraOpen,
                onToggleQrCamera: (nextVal) =>
                  setQrCameraOpen((prev) => (typeof nextVal === "boolean" ? nextVal : !prev)),
                memberQrPayloadInput,
                onChangeMemberQrPayloadInput: setMemberQrPayloadInput,
                scanStatus,
                onChangeScanStatus: setScanStatus,
                onScanMemberQr: handleScanMemberQr,
                onSubmitScannedQrPayload: submitScannedQrPayload,
                onRecordManualAttendance: handleRecordManualAttendance,
                truancyStreakFilter,
                truantMembers,
                onChangeTruancyStreakFilter: (nextStreak) => {
                  setTruancyStreakFilter(nextStreak);
                  loadTruancyMembers(nextStreak, effectiveSelectedBranchId);
                },
                onFollowUpTruantMember: handleFollowUpTruantMember,
              }}
            />
          )}

          {activeTab === "events" && (
            <EventsTab
              events={sortedEvents}
              hasLinkedMemberProfile={Boolean(myProfile?.id)}
              eventsViewMode={eventsViewMode}
              pastEventsCount={pastEventsCount}
              onChangeEventsViewMode={(nextMode) => {
                setEventsViewMode(nextMode);
                setOpenAttendanceSheetEventId("");
                setSheetTargetEvent(null);
              }}
              includeExpiredEvents={includeExpiredEvents}
              onToggleIncludeExpiredEvents={setIncludeExpiredEvents}
              members={members}
              branchNameById={branchNameById}
              isStaffCheckInOperator={isStaffCheckInOperator}
              isGlobalAdmin={isGlobalAdmin}
              isAnyDeptLeader={isAnyDeptLeader}
              leaderDeptIds={leaderDeptIds}
              assignedDeptIds={assignedDeptIds}
              isBranchScopedUser={isBranchScopedUser}
              scopedBranchId={scopedBranchId}
              canWriteEvents={canWriteEvents}
              memberAttendanceByEventId={memberAttendanceByEventId}
              memberJoinedAt={myProfile?.created_at || me?.created_at || ""}
              attendanceMsg={attendanceMsg}
              selectedEventId={selectedEventId}
              openAttendanceSheetEventId={openAttendanceSheetEventId}
              hasDepartmentBackTarget={Boolean(returnToDeptWorkspaceId)}
              onBackFromAttendanceSheet={async () => {
                const targetDeptId = returnToDeptWorkspaceId;
                setOpenAttendanceSheetEventId("");
                setSheetTargetEvent(null);
                setReturnToDeptWorkspaceId("");
                if (targetDeptId) {
                  setWorkspaceDeptId(targetDeptId);
                  setActiveTab("departments");
                  await loadDepartmentsAndWorkspace(targetDeptId, true);
                } else {
                  setActiveTab("events");
                }
              }}
              onClearOpenAttendanceSheet={() => {
                setOpenAttendanceSheetEventId("");
                setSheetTargetEvent(null);
                setReturnToDeptWorkspaceId("");
              }}
              sheetTargetEvent={sheetTargetEvent}
              selectedEventObj={selectedEventObj}
              eventAttendance={eventAttendance}
              filteredAttendees={filteredAttendees}
              attendeeSearch={attendeeSearch}
              onChangeAttendeeSearch={setAttendeeSearch}
              attendeeStatusFilter={attendeeStatusFilter}
              onChangeAttendeeStatusFilter={setAttendeeStatusFilter}
              manualMemberId={manualMemberId}
              onChangeManualMemberId={setManualMemberId}
              manualStatus={manualStatus}
              onChangeManualStatus={setManualStatus}
              qrCameraOpen={qrCameraOpen}
              onToggleQrCamera={(nextVal) =>
                setQrCameraOpen((prev) => (typeof nextVal === "boolean" ? nextVal : !prev))
              }
              memberQrPayloadInput={memberQrPayloadInput}
              onChangeMemberQrPayloadInput={setMemberQrPayloadInput}
              scanStatus={scanStatus}
              onChangeScanStatus={setScanStatus}
              truancyStreakFilter={truancyStreakFilter}
              truantMembers={truantMembers}
              onOpenCreateEventModal={openCreateEventModal}
              onSelectEvent={(evId) => loadEventsAndAttendance(evId, effectiveSelectedBranchId)}
              onCopyUsherCheckInLink={handleCopyUsherCheckInLink}
              onScanMemberQr={handleScanMemberQr}
              onSubmitScannedQrPayload={submitScannedQrPayload}
              onRecordManualAttendance={handleRecordManualAttendance}
              onChangeTruancyStreakFilter={(nextStreak) => {
                setTruancyStreakFilter(nextStreak);
                loadTruancyMembers(nextStreak, effectiveSelectedBranchId);
              }}
              onFollowUpTruantMember={handleFollowUpTruantMember}
            />
          )}

          {activeTab === "finance" && canViewFinance && (
            <FinanceTab
              apiFetch={apiFetch}
              financeSummary={financeSummary}
              branches={branches}
              canSwitchBranches={canSwitchDashboardBranches}
              canWriteFinance={canWriteFinance}
              financeBranchFilter={financeBranchFilter}
              onChangeFinanceBranchFilter={(nextBr) => {
                setFinanceBranchFilter(nextBr);
                if (canSwitchDashboardBranches) setOverviewBranchFilter(nextBr);
                loadFinanceData(nextBr, financeStatusFilter);
              }}
              financePeriodPreset={financePeriodPreset}
              financeStartDate={financeStartDate}
              financeEndDate={financeEndDate}
              onChangeFinancePeriod={handleChangeFinancePeriod}
              financeMsg={financeMsg}
              onNavigateTab={(targetTab) => setActiveTab(targetTab)}
              onOpenExpenseModal={() => {
                setFinanceMsg("");
                const targetBr =
                  (isBranchScopedUser && scopedBranchId) ||
                  financeBranchFilter ||
                  overviewBranchFilter ||
                  (branches[0] ? String(branches[0].id) : "");
                if (targetBr) {
                  setExpenseBranchId(targetBr);
                }
                setExpenseModalOpen(true);
                setActiveTab("expenses");
              }}
              getBranchCurrency={getBranchCurrency}
            />
          )}

          {activeTab === "assets" && canViewAssets && (
            <AssetsTab
              apiFetch={apiFetch}
              authToken={token}
              apiBaseUrl={API_BASE}
              branches={branches}
              departments={departments}
              members={members}
              church={church}
              branchNameById={branchNameById}
              getBranchCurrency={getBranchCurrency}
              isBranchScopedUser={isBranchScopedUser}
              scopedBranchId={scopedBranchId}
              activeBranchId={effectiveSelectedBranchId}
              canWriteAssets={canWriteAssets}
            />
          )}

          {activeTab === "contributions" && canViewAllContributions && (
            <div className="space-y-4">
              <div>
                <button
                  type="button"
                  onClick={() => setActiveTab("finance")}
                  className="text-xs font-medium text-emerald-700 hover:underline"
                >
                  ← Back to Finance
                </button>
              </div>
              <ContributionsTab
                contributions={contributions}
                categories={categories}
                members={members}
                branches={branches}
                church={church}
                branchNameById={branchNameById}
                categoryNameById={categoryNameById}
                getBranchCurrency={getBranchCurrency}
                isBranchScopedUser={isBranchScopedUser}
                scopedBranchId={scopedBranchId}
                canManageCategories={canManageCategories}
                canWriteContributions={canWriteContributions}
                canVoidContributions={canVoidContributions}
                hasReceiptsView={hasPermission("receipts.view")}
                hasPermission={hasPermission}
                contribMemberFilter={contribMemberFilter}
                onChangeContribMemberFilter={(mId) => {
                  setContribMemberFilter(mId);
                  loadContributionsData({ memberId: mId });
                }}
                contribCategoryFilter={contribCategoryFilter}
                onChangeContribCategoryFilter={(cId) => {
                  setContribCategoryFilter(cId);
                  loadContributionsData({ categoryId: cId });
                }}
                onClearContribFilters={() => {
                  setContribMemberFilter("");
                  setContribCategoryFilter("");
                  loadContributionsData({ memberId: "", categoryId: "" });
                }}
                contribMsg={contribMsg}
                contribModalMode={contribModalMode}
                editingCategoryId={editingCategoryId}
                onOpenModalMode={(mode) => {
                  if (mode === "category") {
                    setEditingCategoryId(null);
                    setNewCategoryName("");
                    setNewCategoryDesc("");
                    setNewCategoryShowOnMemberDashboard(true);
                  }
                  setContribModalMode(mode);
                }}
                onCloseModalMode={() => {
                  setEditingCategoryId(null);
                  setContribModalMode(null);
                }}
                onOpenAddCategoryModal={() => {
                  setEditingCategoryId(null);
                  setNewCategoryName("");
                  setNewCategoryDesc("");
                  setNewCategoryShowOnMemberDashboard(true);
                  setContribModalMode("category");
                }}
                onCloseContribModal={() => {
                  setEditingCategoryId(null);
                  setContribModalMode(null);
                }}
                onOpenRecordContributionModal={handleOpenRecordContributionModal}
                onCreateCategory={handleCreateCategory}
                onStartEditCategory={handleStartEditCategory}
                onUpdateCategory={handleUpdateCategory}
                newCategoryName={newCategoryName}
                onChangeNewCategoryName={setNewCategoryName}
                newCategoryDesc={newCategoryDesc}
                onChangeNewCategoryDesc={setNewCategoryDesc}
                newCategoryShowOnMemberDashboard={newCategoryShowOnMemberDashboard}
                onChangeNewCategoryShowOnMemberDashboard={setNewCategoryShowOnMemberDashboard}
                onCreateContribution={handleCreateContribution}
                contribBranchId={contribBranchId}
                onChangeContribBranchId={setContribBranchId}
                contribCategoryId={contribCategoryId}
                onChangeContribCategoryId={setContribCategoryId}
                contribMemberId={contribMemberId}
                onChangeContribMemberId={setContribMemberId}
                contributorName={contributorName}
                onChangeContributorName={setContributorName}
                contribAmount={contribAmount}
                onChangeContribAmount={setContribAmount}
                paymentMethod={paymentMethod}
                onChangePaymentMethod={setPaymentMethod}
                transactionDate={transactionDate}
                onChangeTransactionDate={setTransactionDate}
                referenceNumber={referenceNumber}
                onChangeReferenceNumber={setReferenceNumber}
                contribNotes={contribNotes}
                onChangeContribNotes={setContribNotes}
                onOpenPrintableReceipt={handleOpenPrintableReceipt}
                onVoidContribution={handleVoidContribution}
              />
            </div>
          )}

          {activeTab === "expenses" && canViewFinance && (
            <ExpensesTab
              expenses={expenses}
              financeSummary={financeSummary}
              branches={branches}
              departments={departments}
              expenseCategories={expenseCategories}
              canSwitchBranches={canSwitchDashboardBranches}
              isBranchScopedUser={isBranchScopedUser}
              scopedBranchId={scopedBranchId}
              canWriteFinance={canWriteFinance}
              canVoidFinance={canVoidFinance}
              financeBranchFilter={financeBranchFilter}
              onChangeFinanceBranchFilter={(nextBr) => {
                setFinanceBranchFilter(nextBr);
                if (canSwitchDashboardBranches) setOverviewBranchFilter(nextBr);
                loadFinanceData(nextBr, financeStatusFilter);
              }}
              financeStatusFilter={financeStatusFilter}
              onChangeFinanceStatusFilter={(nextSt) => {
                setFinanceStatusFilter(nextSt);
                loadFinanceData(financeBranchFilter, nextSt);
              }}
              financeMsg={financeMsg}
              onBackToFinance={() => setActiveTab("finance")}
              expenseModalOpen={expenseModalOpen}
              onOpenExpenseModal={() => {
                setFinanceMsg("");
                const targetBr =
                  (isBranchScopedUser && scopedBranchId) ||
                  financeBranchFilter ||
                  overviewBranchFilter ||
                  (branches[0] ? String(branches[0].id) : "");
                if (targetBr) {
                  setExpenseBranchId(targetBr);
                }
                setExpenseModalOpen(true);
              }}
              onCloseExpenseModal={() => setExpenseModalOpen(false)}
              expenseCategoryModalOpen={expenseCategoryModalOpen}
              onOpenExpenseCategoryModal={() => {
                setFinanceMsg("");
                setNewExpenseCategoryName("");
                setNewExpenseCategoryDesc("");
                setExpenseCategoryModalOpen(true);
              }}
              onCloseExpenseCategoryModal={() => setExpenseCategoryModalOpen(false)}
              newExpenseCategoryName={newExpenseCategoryName}
              onChangeNewExpenseCategoryName={setNewExpenseCategoryName}
              newExpenseCategoryDesc={newExpenseCategoryDesc}
              onChangeNewExpenseCategoryDesc={setNewExpenseCategoryDesc}
              onCreateExpenseCategory={handleCreateExpenseCategory}
              expenseCategoryId={expenseCategoryId}
              onChangeExpenseCategoryId={setExpenseCategoryId}
              expenseBranchId={expenseBranchId}
              onChangeExpenseBranchId={setExpenseBranchId}
              expenseDepartmentId={expenseDepartmentId}
              onChangeExpenseDepartmentId={setExpenseDepartmentId}
              expenseTitle={expenseTitle}
              onChangeExpenseTitle={setExpenseTitle}
              expensePayeeName={expensePayeeName}
              onChangeExpensePayeeName={setExpensePayeeName}
              expenseAmount={expenseAmount}
              onChangeExpenseAmount={setExpenseAmount}
              expensePaymentMethod={expensePaymentMethod}
              onChangeExpensePaymentMethod={setExpensePaymentMethod}
              expenseDate={expenseDate}
              onChangeExpenseDate={setExpenseDate}
              expenseReference={expenseReference}
              onChangeExpenseReference={setExpenseReference}
              expenseNotes={expenseNotes}
              onChangeExpenseNotes={setExpenseNotes}
              onCreateExpense={handleCreateExpense}
              onVoidExpense={handleVoidExpense}
              getBranchCurrency={getBranchCurrency}
            />
          )}

          {activeTab === "my_profile" && (
            <MyProfileTab
              myProfile={myProfile}
              branchNameById={branchNameById}
              onPrintMemberPass={handlePrintMemberPass}
            />
          )}

          {activeTab === "my_contributions" && (
            <MyContributionsTab
              myContributions={myContributions}
              myReceipts={myReceipts}
              categoryNameById={categoryNameById}
              getBranchCurrency={getBranchCurrency}
              contribMsg={contribMsg}
              onOpenPrintableReceipt={handleOpenPrintableReceipt}
            />
          )}

          {activeTab === "welfare" && (
            <WelfareTab
              welfareReports={welfareReports}
              welfareMsg={welfareMsg}
              welfareModalOpen={welfareModalOpen}
              onOpenWelfareModal={() => setWelfareModalOpen(true)}
              onCloseWelfareModal={() => setWelfareModalOpen(false)}
              onCreateWelfareReport={handleCreateWelfareReport}
              branches={branches}
              departments={departments}
              isBranchScopedUser={isBranchScopedUser}
              scopedBranchId={scopedBranchId}
              canSwitchBranches={canSwitchDashboardBranches}
              activeBranchId={effectiveSelectedBranchId}
              welfareBranchId={welfareBranchId}
              onChangeWelfareBranchId={setWelfareBranchId}
              welfareRecipientType={welfareRecipientType}
              onChangeWelfareRecipientType={setWelfareRecipientType}
              welfareDepartmentId={welfareDeptId}
              onChangeWelfareDepartmentId={setWelfareDeptId}
              members={members}
              welfareMemberId={welfareMemberId}
              onChangeWelfareMemberId={setWelfareMemberId}
              wellbeingStatus={wellbeingStatus}
              onChangeWellbeingStatus={setWellbeingStatus}
              welfareSummary={welfareSummary}
              onChangeWelfareSummary={setWelfareSummary}
              welfareDetails={welfareDetails}
              onChangeWelfareDetails={setWelfareDetails}
              onTakeUpWelfareCase={(report) =>
                handleUpdateWelfareCase(report.id, { take_up: true, status: "open" })
              }
              onEscalateWelfareCase={(report) =>
                handleUpdateWelfareCase(report.id, {
                  escalate_to_welfare: true,
                  status: "escalated",
                })
              }
              onLogWelfareFeedback={(report, feedbackText, nextStatus) =>
                handleUpdateWelfareCase(report.id, {
                  take_up: true,
                  feedback: feedbackText || undefined,
                  status: nextStatus,
                })
              }
              onChangeWelfareStatus={(report, nextStatus) =>
                handleUpdateWelfareCase(report.id, { status: nextStatus })
              }
              onUpdateWelfareCase={handleUpdateWelfareCase}
              canManageWelfareCases={
                isGlobalAdmin ||
                isAnyDeptLeader ||
                roleName === "welfare_admin" ||
                roleName === "welfare_officer" ||
                hasPermission("welfare.escalate")
              }
              isMemberOnly={
                roleName === "member" &&
                !isGlobalAdmin &&
                !isAnyDeptLeader &&
                roleName !== "welfare_admin" &&
                roleName !== "welfare_officer"
              }
              currentUserRole={roleName}
              ledDepartmentIds={Array.from(leaderDeptIds)}
              authToken={token}
              apiBaseUrl={API_BASE}
            />
          )}

          {activeTab === "branches" && canManageBranchesAndChurch && (
            <BranchesTab
              church={church}
              branches={branches}
              branchSettingsMsg={branchSettingsMsg}
              planNameInput={planNameInput}
              onChangePlanNameInput={setPlanNameInput}
              billingStatusInput={billingStatusInput}
              onChangeBillingStatusInput={setBillingStatusInput}
              onSaveBillingAndExemption={handleSaveBillingAndExemption}
              churchNameInput={churchNameInput}
              onChangeChurchNameInput={setChurchNameInput}
              churchCurrencyInput={churchCurrencyInput}
              onChangeChurchCurrencyInput={setChurchCurrencyInput}
              churchTimezoneInput={churchTimezoneInput}
              onChangeChurchTimezoneInput={setChurchTimezoneInput}
              churchAddressInput={churchAddressInput}
              onChangeChurchAddressInput={setChurchAddressInput}
              churchPhoneInput={churchPhoneInput}
              onChangeChurchPhoneInput={setChurchPhoneInput}
              onSaveChurchSettings={handleSaveChurchSettings}
              newBranchName={newBranchName}
              onChangeNewBranchName={setNewBranchName}
              newBranchAddress={newBranchAddress}
              onChangeNewBranchAddress={setNewBranchAddress}
              newBranchPhone={newBranchPhone}
              onChangeNewBranchPhone={setNewBranchPhone}
              newBranchCurrency={newBranchCurrency}
              onChangeNewBranchCurrency={setNewBranchCurrency}
              newBranchTimezone={newBranchTimezone}
              onChangeNewBranchTimezone={setNewBranchTimezone}
              newBranchIsMain={newBranchIsMain}
              onChangeNewBranchIsMain={setNewBranchIsMain}
              onCreateBranch={handleCreateBranch}
              editingBranchId={editingBranchId}
              onStartEditBranch={handleStartEditBranch}
              onStartEditBranchSettings={(idStr, currVal, tzVal) => {
                setEditingBranchId(idStr);
                setEditBranchCurrency(currVal);
                setEditBranchTimezone(tzVal || "");
              }}
              onCancelEditBranch={handleCancelEditBranch}
              onCancelEditBranchCurrency={handleCancelEditBranch}
              editBranchName={editBranchName}
              onChangeEditBranchName={setEditBranchName}
              editBranchAddress={editBranchAddress}
              onChangeEditBranchAddress={setEditBranchAddress}
              editBranchPhone={editBranchPhone}
              onChangeEditBranchPhone={setEditBranchPhone}
              editBranchCurrency={editBranchCurrency}
              onChangeEditBranchCurrency={setEditBranchCurrency}
              editBranchTimezone={editBranchTimezone}
              onChangeEditBranchTimezone={setEditBranchTimezone}
              editBranchIsMain={editBranchIsMain}
              onChangeEditBranchIsMain={setEditBranchIsMain}
              editBranchStatus={editBranchStatus}
              onChangeEditBranchStatus={setEditBranchStatus}
              onUpdateBranchSettings={handleUpdateBranchSettings}
            />
          )}

          {activeTab === "reports" && (
            <ReportsTab
              hasExportsDownload={hasPermission("exports.download")}
              hasReportsView={hasPermission("reports.view")}
              hasAuditView={hasPermission("audit.view")}
              canSwitchDashboardBranches={canSwitchDashboardBranches}
              branches={branches}
              church={church}
              reportBranchFilter={reportBranchFilter}
              onChangeReportBranchFilter={(nextBr) => {
                setReportBranchFilter(nextBr);
                if (canSwitchDashboardBranches) setOverviewBranchFilter(nextBr);
                loadReportsAndAudits(nextBr, reportType);
              }}
              reportType={reportType}
              onChangeReportType={setReportType}
              reportResult={reportResult}
              reportMsg={reportMsg}
              auditFilter={auditFilter}
              onChangeAuditFilter={setAuditFilter}
              onApplyAuditFilter={() => loadReportsAndAudits()}
              auditLogs={auditLogs}
              onDownloadCsv={handleDownloadCsv}
            />
          )}

          {activeTab === "announcements" && (
            <AnnouncementsTab
              announcements={announcements}
              categoryFilter={categoryFilter}
              onChangeCategoryFilter={setCategoryFilter}
              scopeFilter={announcementScopeFilter}
              onChangeScopeFilter={setAnnouncementScopeFilter}
              deptNameById={deptNameById}
              isBranchScopedUser={isBranchScopedUser}
              scopedBranchId={scopedBranchId}
              canEditAnnouncements={canEditAnnouncements}
              feedMsg={feedMsg}
              postModalOpen={postModalOpen}
              onOpenNewPostModal={openNewPostModal}
              onClosePostModal={closePostModal}
              editingPostId={editingPostId}
              onStartEditingPost={startEditingPost}
              onDeleteAnnouncement={handleDeleteAnnouncement}
              onSaveAnnouncement={handleSaveAnnouncement}
              postCategory={postCategory}
              onChangePostCategory={setPostCategory}
              postBranchId={postBranchId}
              onChangePostBranchId={setPostBranchId}
              branches={branches}
              postTitle={postTitle}
              onChangePostTitle={setPostTitle}
              scriptureRef={scriptureRef}
              onChangeScriptureRef={setScriptureRef}
              flierUrl={flierUrl}
              onChangeFlierUrl={setFlierUrl}
              onFlierFileChange={handleFlierFileChange}
              scriptureText={scriptureText}
              onChangeScriptureText={setScriptureText}
              postBody={postBody}
              onChangePostBody={setPostBody}
              onToggleLike={handleToggleLike}
              commentDrafts={commentDrafts}
              onChangeCommentDraft={(postId, val) =>
                setCommentDrafts((prev) => ({ ...prev, [postId]: val }))
              }
              onAddComment={handleAddComment}
            />
          )}

          {activeTab === "roles" && canManageRoles && (
            <RolesTab
              allPermissions={ALL_PERMISSIONS}
              roleStatusMsg={roleStatusMsg}
              users={users}
              roles={roles}
              selectedUserId={selectedUserId}
              onSelectUserToAssign={onSelectUserToAssign}
              selectedUserRoleId={selectedUserRoleId}
              onChangeSelectedUserRoleId={setSelectedUserRoleId}
              onAssignUserRole={handleAssignUserRole}
              newRoleName={newRoleName}
              onChangeNewRoleName={setNewRoleName}
              newRoleDesc={newRoleDesc}
              onChangeNewRoleDesc={setNewRoleDesc}
              newRolePerms={newRolePerms}
              onToggleNewRolePerm={(perm) =>
                setNewRolePerms((prev) => togglePermInList(prev, perm))
              }
              onCreateCustomRole={handleCreateCustomRole}
              selectedRoleId={selectedRoleId}
              onSelectRoleToEdit={onSelectRoleToEdit}
              editRoleDesc={editRoleDesc}
              onChangeEditRoleDesc={setEditRoleDesc}
              editRolePerms={editRolePerms}
              onToggleEditRolePerm={(perm) =>
                setEditRolePerms((prev) => togglePermInList(prev, perm))
              }
              onSaveRolePermissions={handleSaveRolePermissions}
            />
          )}

          {activeTab === "settings" && (
            <section className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200/80 p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Settings</h2>
                  <p className="text-xs text-slate-600">
                    Manage push notification preferences and account security.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab("notifications")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                      settingsSubTab === "notifications"
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-white text-slate-800 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Notifications
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab("security")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                      settingsSubTab === "security"
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-white text-slate-800 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Security
                  </button>
                </div>
              </div>

              {settingsSubTab === "notifications" && (
                <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-3 shadow-2xs">
                  <h3 className="text-sm font-semibold text-slate-900">Push Notifications</h3>
                  <p className="text-xs text-slate-600">
                    Opt in or out of browser/device alerts for announcements and reminders.
                  </p>
                  <PushNotificationToggle />
                </div>
              )}

              {settingsSubTab === "security" && (
                <SecurityTab
                  userEmail={me?.email || me?.phone || ""}
                  twoFactorEnabled={Boolean(me?.totp_enabled)}
                  onChangePassword={handleSecurityChangePassword}
                  onStartTotpSetup={handleStartTotpSetup}
                  onVerifyTotpSetup={handleVerifyTotpSetup}
                  onDisableTotp={handleDisableTotp}
                  onListPasskeys={handleListPasskeys}
                  onStartPasskeyRegistration={handleStartPasskeyRegistration}
                  onVerifyPasskeyRegistration={handleVerifyPasskeyRegistration}
                  onDeletePasskey={handleDeletePasskey}
                />
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}