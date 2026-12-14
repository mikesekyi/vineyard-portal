import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OverviewTab from "./components/OverviewTab";
import MembersTab from "./components/MembersTab";
import DepartmentsTab from "./components/DepartmentsTab";
import EventsTab from "./components/EventsTab";
import ContributionsTab from "./components/ContributionsTab";
import FinanceTab, { formatMoney } from "./components/FinanceTab";
import ExpensesTab from "./components/ExpensesTab";
import SecurityTab from "./components/SecurityTab";
import PlatformAdminConsole from "./components/PlatformAdminConsole";
import {
  MyProfileTab,
  MyContributionsTab,
  WelfareTab,
  BranchesTab,
  ReportsTab,
  AnnouncementsTab,
  RolesTab,
} from "./components/PortalSecondaryTabs";
import CameraQrScanner from "./components/CameraQrScanner";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";
const IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour of inactivity

const VINEYARD_BG_URL =
  "https://images.unsplash.com/photo-1506377247377-2a5b3b417ebb?auto=format&fit=crop&w=1800&q=80";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeIdArg(val) {
  if (typeof val === "string" || typeof val === "number") {
    return String(val).trim();
  }
  return "";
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
    "receipts.view",
  ],
  auditor: [
    "dashboard.view",
    "reports.view",
    "exports.download",
    "members.view",
    "contributions.view",
    "expenses.view",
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
  last_name: "",
  phone: "",
  email: "",
  gender: "",
  date_of_birth: "",
  address: "",
  membership_status: "active",
  inactive_reason: "",
};

const EMPTY_SIGNUP_FORM = {
  church_name: "",
  main_branch_name: "Main Branch",
  branch_address: "",
  branch_phone: "",
  admin_full_name: "",
  admin_email: "",
  admin_phone: "",
  password: "",
};

const EMPTY_MEMBER_SIGNUP_FORM = {
  first_name: "",
  last_name: "",
  phone: "",
  email: "",
  gender: "",
  date_of_birth: "",
  address: "",
};

const DEPT_LEADER_ROLES = new Set(["hod", "assistant_hod"]);
const CHURCH_WIDE_ROLES = new Set(["super_admin", "church_admin"]);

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

function getInviteTokenFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get("token") || params.get("invite_token") || "").trim();
    if (raw) return raw;
    if (window.location.pathname.includes("set-password")) {
      const segments = window.location.pathname.split("/").filter(Boolean);
      const last = segments[segments.length - 1] || "";
      if (last && last !== "set-password") return decodeURIComponent(last).trim();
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
    if (churchId) {
      return { churchId, branchId, churchName };
    }
  } catch {
    // ignore URL parse errors
  }
  return null;
}

function parseEventDateTime(eventDateStr, startTimeStr) {
  if (!eventDateStr) return null;
  const parts = String(eventDateStr).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [year, month, day] = parts;

  let hours = 23;
  let minutes = 59;
  if (startTimeStr && String(startTimeStr).trim()) {
    const match = String(startTimeStr)
      .trim()
      .match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (match) {
      let h = parseInt(match[1], 10);
      const m = match[2] ? parseInt(match[2], 10) : 0;
      const meridiem = (match[3] || "").toUpperCase();
      if (meridiem === "PM" && h < 12) h += 12;
      if (meridiem === "AM" && h === 12) h = 0;
      hours = h;
      minutes = m;
    }
  }
  return new Date(year, month - 1, day, hours, minutes, 59, 999);
}

function sortEventsNewestFirst(list) {
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
    const da = parseEventDateTime(a?.event_date, a?.start_time)?.getTime() || 0;
    const db = parseEventDateTime(b?.event_date, b?.start_time)?.getTime() || 0;
    if (db !== da) return db - da;
    const ca = a?.created_at ? new Date(a.created_at).getTime() : 0;
    const cb = b?.created_at ? new Date(b.created_at).getTime() : 0;
    return cb - ca;
  });
}

function sortMembersAlphabetically(list) {
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
    const nameA = `${a?.first_name || ""} ${a?.last_name || ""} ${a?.full_name || ""}`
      .trim()
      .toLowerCase();
    const nameB = `${b?.first_name || ""} ${b?.last_name || ""} ${b?.full_name || ""}`
      .trim()
      .toLowerCase();
    return nameA.localeCompare(nameB);
  });
}

export default function App() {
  const usherParams = useMemo(() => getUsherParamsFromUrl(), []);
  const memberJoinParams = useMemo(() => getMemberJoinParamsFromUrl(), []);
  const initialInviteToken = useMemo(() => getInviteTokenFromUrl(), []);

  const [platformConsoleOpen, setPlatformConsoleOpen] = useState(() => isPlatformPortalUrl());
  const [inviteToken, setInviteToken] = useState(() => initialInviteToken);
  const [invitePassword, setInvitePassword] = useState("");
  const [inviteConfirmPassword, setInviteConfirmPassword] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [inviteSubmitting, setInviteSubmitting] = useState(false);

  const [token, setToken] = useState(() => localStorage.getItem("vy_access_token") || "");
  const [refreshToken, setRefreshToken] = useState(
    () => localStorage.getItem("vy_refresh_token") || ""
  );
  const [sessionNotice, setSessionNotice] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isTabLoading, setIsTabLoading] = useState(false);

  const lastActivityRef = useRef(
    Number(localStorage.getItem("vy_last_activity")) || Date.now()
  );
  const refreshPromiseRef = useRef(null);

  const recordUserActivity = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    try {
      localStorage.setItem("vy_last_activity", String(now));
    } catch {
      // ignore storage errors
    }
  }, []);

  // Member Self-Signup via Membership Link (?join_church=...)
  const [memberSignupForm, setMemberSignupForm] = useState(EMPTY_MEMBER_SIGNUP_FORM);
  const [memberSignupBranchId] = useState(memberJoinParams?.branchId || "");
  const [memberSignupResult, setMemberSignupResult] = useState(null);
  const [memberSignupError, setMemberSignupError] = useState("");

  // Provisioned Usher Gate Check-In state
  const [usherEventInfo, setUsherEventInfo] = useState(null);
  const [usherCameraOpen, setUsherCameraOpen] = useState(Boolean(usherParams));
  const [usherQrInput, setUsherQrInput] = useState("");
  const [usherStatus, setUsherStatus] = useState("present");
  const [usherMsg, setUsherMsg] = useState("");
  const [usherError, setUsherError] = useState("");

  // Auth & Church Signup & Password Reset & 2FA Challenge state
  const [authMode, setAuthMode] = useState("login"); // "login" | "signup" | "forgot"
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorChallengeToken, setTwoFactorChallengeToken] = useState("");
  const [loginTwoFactorCode, setLoginTwoFactorCode] = useState("");
  const [signupForm, setSignupForm] = useState(EMPTY_SIGNUP_FORM);
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [resetTokenInput, setResetTokenInput] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [forgotMsg, setForgotMsg] = useState("");
  const [authError, setAuthError] = useState("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(
    () => localStorage.getItem("vy_active_tab") || "overview"
  );

  const [me, setMe] = useState(null);
  const [myProfile, setMyProfile] = useState(null);
  const [memberPortalSummary, setMemberPortalSummary] = useState(null);
  const [roles, setRoles] = useState([]);
  const [branches, setBranches] = useState([]);
  const [church, setChurch] = useState(null);

  // Overview state + Super/Church Admin branch switcher ("" = All Branches)
  const [overviewBranchFilter, setOverviewBranchFilter] = useState("");
  const [summary, setSummary] = useState(null);
  const [recentContributions, setRecentContributions] = useState([]);
  const [recentContribCategoryFilter, setRecentContribCategoryFilter] = useState("");

  // Members, Family Groups, CSV Import & Directory state
  const [members, setMembers] = useState([]);
  const [familyGroups, setFamilyGroups] = useState([]);
  const [inactiveReasons, setInactiveReasons] = useState({});
  const [memberInviteLinks, setMemberInviteLinks] = useState({});
  const [latestCreatedInvite, setLatestCreatedInvite] = useState(null);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberBranchFilter, setMemberBranchFilter] = useState("");
  const [memberStatusFilter, setMemberStatusFilter] = useState("");
  const [memberForm, setMemberForm] = useState(EMPTY_MEMBER_FORM);
  const [memberModalMode, setMemberModalMode] = useState(null); // null | "create" | "edit"
  const [editingMemberId, setEditingMemberId] = useState(null);
  const [viewedMember, setViewedMember] = useState(null);
  const [viewedMemberDepts, setViewedMemberDepts] = useState([]);
  const [inactiveTargetMember, setInactiveTargetMember] = useState(null);
  const [inactiveReasonInput, setInactiveReasonInput] = useState("");
  const [inactiveError, setInactiveError] = useState("");
  const [memberMsg, setMemberMsg] = useState("");
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importCsvText, setImportCsvText] = useState("");
  const [importCreateInvites, setImportCreateInvites] = useState(true);
  const [importResult, setImportResult] = useState(null);

  // Departments & Roles + Workspace / Projects state
  const [departments, setDepartments] = useState([]);
  const [deptCauses, setDeptCauses] = useState([]);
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

  // Events & Attendance + Member Attendance Status + Truancy Follow-Up state
  const [events, setEvents] = useState([]);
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

  // Welfare state
  const [welfareReports, setWelfareReports] = useState([]);
  const [welfareModalOpen, setWelfareModalOpen] = useState(false);
  const [welfareBranchId, setWelfareBranchId] = useState("");
  const [welfareDeptId, setWelfareDeptId] = useState("");
  const [welfareMemberId, setWelfareMemberId] = useState("");
  const [welfareSummary, setWelfareSummary] = useState("");
  const [welfareCategory] = useState("general_care");
  const [wellbeingStatus, setWellbeingStatus] = useState("needs_support");
  const [welfareDetails, setWelfareDetails] = useState("");
  const [welfareMsg, setWelfareMsg] = useState("");

  // Branches, Organization Settings & Subscription state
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

  // Contributions & Categories & My Contributions & Printable Receipt state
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

  // Finance & Expenses state
  const [financeSummary, setFinanceSummary] = useState(null);
  const [expenses, setExpenses] = useState([]);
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

  // Reports & Audits state
  const [reportType, setReportType] = useState("monthly");
  const [reportBranchFilter, setReportBranchFilter] = useState("");
  const [reportResult, setReportResult] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditFilter, setAuditFilter] = useState("");
  const [reportMsg, setReportMsg] = useState("");

  // User Role Assignment, Custom Role Creator & Permission Editor state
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

  // Newsletter / Announcements state
  const [announcements, setAnnouncements] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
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

  const hasPermission = (perm) => permissions.has(perm);

  const isGlobalAdmin = ["super_admin", "church_admin", "branch_admin"].includes(roleName);
  const isAnyDeptLeader = leaderDeptIds.size > 0;
  const isStaffCheckInOperator =
    isGlobalAdmin ||
    roleName === "treasurer" ||
    roleName === "auditor" ||
    hasPermission("events.write") ||
    isAnyDeptLeader;

  const canViewDepartments =
    hasPermission("departments.view") || isAnyDeptLeader || assignedDeptIds.size > 0;

  const canManageRoles =
    roleName === "super_admin" || roleName === "church_admin" || hasPermission("roles.manage");

  const canManageBranchesAndChurch =
    roleName === "super_admin" ||
    roleName === "church_admin" ||
    hasPermission("branches.manage") ||
    hasPermission("roles.manage");

  const canEditAnnouncements = isGlobalAdmin || hasPermission("announcements.write");
  const canWriteMembers = isGlobalAdmin || hasPermission("members.write");
  const canWriteDepartments = isGlobalAdmin || hasPermission("departments.write");
  const canAssignDeptRoles =
    isGlobalAdmin || hasPermission("departments.assign_roles") || isAnyDeptLeader;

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

  const canViewFinance = canViewAllContributions || hasPermission("expenses.view");
  const canWriteFinance = canWriteContributions || hasPermission("expenses.write");
  const canVoidFinance = canVoidContributions || hasPermission("expenses.void");

  const visibleEvents = useMemo(() => {
    const list = Array.isArray(events) ? events : [];
    if (!canSwitchDashboardBranches || !overviewBranchFilter) return list;
    return list.filter((ev) => String(ev?.branch_id || "") === String(overviewBranchFilter));
  }, [events, canSwitchDashboardBranches, overviewBranchFilter]);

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

  const branchCurrencyById = useMemo(() => {
    const fallback = (church?.currency || "GHS").toUpperCase();
    const map = {};
    for (const b of branches) {
      map[String(b.id)] = (b.currency || fallback).toUpperCase();
    }
    return map;
  }, [branches, church]);

  const getBranchCurrency = (branchId, itemCurrency = null) => {
    if (branchId && branchCurrencyById[String(branchId)]) {
      return branchCurrencyById[String(branchId)];
    }
    if (itemCurrency) return String(itemCurrency).toUpperCase();
    return (church?.currency || "GHS").toUpperCase();
  };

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
        <label className="block text-xs font-medium text-emerald-800">{label}</label>
        <input
          type="text"
          readOnly
          aria-readonly="true"
          value={bName}
          className="mt-1 w-full border border-emerald-200 bg-emerald-50/70 text-emerald-950 rounded-lg px-3 py-2 text-sm cursor-not-allowed"
        />
      </div>
    );
  }

  async function clearSessionState({ notice = "" } = {}) {
    try {
      if (refreshToken) {
        await fetch(`${API_BASE}/api/auth/logout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
      }
    } catch {
      // ignore network logout error
    }
    localStorage.removeItem("vy_access_token");
    localStorage.removeItem("vy_refresh_token");
    localStorage.removeItem("vy_active_tab");
    localStorage.removeItem("vy_last_activity");
    setToken("");
    setRefreshToken("");
    setTwoFactorChallengeToken("");
    setLoginTwoFactorCode("");
    setMe(null);
    setMyProfile(null);
    setMemberPortalSummary(null);
    setLeaderDeptIds(new Set());
    setAssignedDeptIds(new Set());
    setWorkspaceDeptId("");
    setOverviewBranchFilter("");
    setFinanceBranchFilter("");
    setActiveTab("overview");
    if (notice) {
      setSessionNotice(notice);
    }
  }

  async function handleLogout() {
    setSessionNotice("");
    await clearSessionState();
  }

  async function refreshSessionTokens() {
    if (!refreshToken) return null;
    const res = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) {
      throw new Error("Session expired");
    }
    const data = await res.json();
    if (data?.access_token) {
      localStorage.setItem("vy_access_token", data.access_token);
      setToken(data.access_token);
    }
    if (data?.refresh_token) {
      localStorage.setItem("vy_refresh_token", data.refresh_token);
      setRefreshToken(data.refresh_token);
    }
    return data?.access_token || null;
  }

  async function getFreshAccessToken() {
    if (!refreshToken) return null;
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
  }

  async function apiFetch(path, options = {}, retry = true) {
    const activeToken = options._overrideToken || token;
    const { _overrideToken, ...fetchOptions } = options;

    const res = await fetch(`${API_BASE}${path}`, {
      ...fetchOptions,
      headers: {
        "Content-Type": "application/json",
        ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        ...(fetchOptions.headers || {}),
      },
    });

    if (res.status === 401 && retry && refreshToken) {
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
          return apiFetch(path, { ...options, _overrideToken: nextToken }, false);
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
      throw new Error(data.detail || `Request failed (${res.status})`);
    }
    return data;
  }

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
  }, [token, refreshToken, recordUserActivity]);

  useEffect(() => {
    if (!usherParams) return;
    let active = true;
    async function loadUsherEvent() {
      setUsherError("");
      try {
        const res = await fetch(
          `${API_BASE}/api/attendance/usher-event?event_id=${encodeURIComponent(
            usherParams.eventId
          )}&event_qr_token=${encodeURIComponent(usherParams.eventToken)}`
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.detail || "Invalid check-in link");
        if (active) setUsherEventInfo(data);
      } catch (err) {
        if (active) setUsherError(err.message);
      }
    }
    loadUsherEvent();
    return () => {
      active = false;
    };
  }, [usherParams]);

  async function submitUsherQrPayload(rawPayload) {
    if (!usherParams || !rawPayload.trim()) return;
    setUsherError("");
    setUsherMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/attendance/usher-check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: usherParams.eventId,
          event_qr_token: usherParams.eventToken,
          member_qr_payload: rawPayload.trim(),
          status: usherStatus,
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Check-in failed");
        return d;
      });
      setUsherQrInput("");
      setUsherMsg(`Checked in ${res.member_name} (${res.status}).`);
      setUsherEventInfo((prev) =>
        prev
          ? { ...prev, attendance_count: res.attendance_count ?? prev.attendance_count + 1 }
          : prev
      );
    } catch (err) {
      setUsherError(err.message);
    }
  }

  async function handleMemberSelfSignup(e) {
    e.preventDefault();
    if (!memberJoinParams?.churchId) return;
    setMemberSignupError("");
    setMemberSignupResult(null);
    try {
      const data = await fetch(`${API_BASE}/api/auth/member-signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          church_id: memberJoinParams.churchId,
          branch_id: memberSignupBranchId || null,
          first_name: memberSignupForm.first_name.trim(),
          last_name: memberSignupForm.last_name.trim(),
          phone: memberSignupForm.phone.trim(),
          email: memberSignupForm.email.trim() || null,
          gender: memberSignupForm.gender.trim() || null,
          date_of_birth: memberSignupForm.date_of_birth || null,
          address: memberSignupForm.address.trim() || null,
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Member registration failed");
        return d;
      });
      setMemberSignupResult(data);
      setMemberSignupForm(EMPTY_MEMBER_SIGNUP_FORM);
    } catch (err) {
      setMemberSignupError(err.message);
    }
  }

  function applySessionTokens(data) {
    setSessionNotice("");
    setInviteToken("");
    setInvitePassword("");
    setInviteConfirmPassword("");
    setInviteError("");
    setTwoFactorChallengeToken("");
    setLoginTwoFactorCode("");
    setPassword("");
    recordUserActivity();
    localStorage.setItem("vy_access_token", data.access_token);
    if (data.refresh_token) localStorage.setItem("vy_refresh_token", data.refresh_token);
    setToken(data.access_token);
    setRefreshToken(data.refresh_token || "");
    if (data.user) setMe(data.user);
    const savedTab = localStorage.getItem("vy_active_tab");
    setActiveTab(savedTab || "overview");
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch {
      // ignore history errors
    }
  }

  async function handleAcceptInvite(e) {
    e.preventDefault();
    setInviteError("");
    const cleanToken = inviteToken.trim();
    if (!cleanToken) {
      setInviteError("Invite token is missing. Please reopen the invite link.");
      return;
    }
    if (invitePassword.length < 8) {
      setInviteError("Password must be at least 8 characters long.");
      return;
    }
    if (invitePassword !== inviteConfirmPassword) {
      setInviteError("Passwords do not match.");
      return;
    }
    setInviteSubmitting(true);
    try {
      const data = await fetch(`${API_BASE}/api/auth/accept-invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: cleanToken,
          new_password: invitePassword,
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          throw new Error(d.detail || "Could not accept invite or set password.");
        }
        return d;
      });

      if (data?.access_token) {
        applySessionTokens(data);
      } else {
        setInviteToken("");
        setInvitePassword("");
        setInviteConfirmPassword("");
        setAuthMode("login");
        setMemberMsg(
          data?.message || "Password set successfully. You can now sign in with your credentials."
        );
      }
    } catch (err) {
      setInviteError(err.message);
    } finally {
      setInviteSubmitting(false);
    }
  }

  async function detectDepartmentAccess(deptList, currentUserId, currentRoleName) {
    if (!token || !Array.isArray(deptList) || deptList.length === 0) {
      setLeaderDeptIds(new Set());
      setAssignedDeptIds(new Set());
      return { leaderIds: new Set(), assignedIds: new Set() };
    }

    const normalizedRole = (currentRoleName || roleName || "").toString().trim().toLowerCase();
    const isStaff = ["super_admin", "church_admin", "branch_admin", "treasurer", "auditor"].includes(
      normalizedRole
    );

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
  }

  async function loadMyProfile() {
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
  }

  async function loadFamilyGroups(branchId = "") {
    if (!token) return [];
    const targetBranch = branchId || (isBranchScopedUser ? scopedBranchId : "");
    const qs = targetBranch ? `?branch_id=${encodeURIComponent(targetBranch)}` : "";
    const rows = await apiFetch(`/api/family-groups${qs}`).catch(() => []);
    const list = Array.isArray(rows) ? rows : [];
    setFamilyGroups(list);
    return list;
  }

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

  async function loadMembers(branchOverride = undefined) {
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
  }

  async function loadDepartmentsAndWorkspace(
    deptIdOverride = null,
    openWorkspace = false,
    branchOverride = undefined
  ) {
    if (!token) return;
    const [deptRows, causeRows] = await Promise.all([
      apiFetch("/api/departments").catch(() => []),
      apiFetch("/api/department-finance/causes").catch(() => []),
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
    setDepartments(list);
    setDeptCauses(causes);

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
  }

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
      const ws = await apiFetch(`/api/departments/${dept.id}/workspace`);
      setDeptWorkspace(ws);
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

  async function loadTruancyMembers(streakOverride = null, branchOverride = undefined) {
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
  }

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

  async function loadEventsAndAttendance(eventIdOverride = null, branchOverride = undefined) {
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
  }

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
    const link = `${base}?join_church=${encodeURIComponent(churchId)}${branchParam}${nameParam}`;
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
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleSubmitMemberImport(e) {
    e.preventDefault();
    if (!importCsvText.trim()) return;
    setMemberMsg("");
    setImportResult(null);
    const targetBranch =
      (isBranchScopedUser && scopedBranchId) ||
      memberBranchFilter ||
      overviewBranchFilter ||
      null;
    try {
      const res = await apiFetch("/api/members/import", {
        method: "POST",
        body: JSON.stringify({
          csv_content: importCsvText,
          branch_id: targetBranch,
          create_invites: Boolean(importCreateInvites),
        }),
      });
      setImportResult(res);
      setMemberMsg(
        `Imported ${res.imported_count} member(s) (${res.skipped_count} skipped).`
      );
      await loadMembers(isBranchScopedUser ? scopedBranchId : memberBranchFilter);
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function loadWelfare(branchOverride = undefined) {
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

  async function loadBranchesAndChurch() {
    if (!token) return;
    const [bRows, cData] = await Promise.all([
      apiFetch("/api/branches").catch(() => []),
      apiFetch("/api/church").catch(() => null),
    ]);
    const bList = Array.isArray(bRows) ? bRows : [];
    setBranches(bList);
    if (cData) {
      setChurch(cData);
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
  }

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

  async function fetchCategoriesWithFallback() {
    const primary = await apiFetch("/api/contribution-categories").catch(() => null);
    if (Array.isArray(primary)) return primary;
    const fallback = await apiFetch("/api/categories").catch(() => []);
    return Array.isArray(fallback) ? fallback : [];
  }

  async function loadContributionsData(overrides = {}) {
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
  }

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

  async function handleToggleCategoryMemberVisibility(cat) {
    if (!cat?.id) return;
    setContribMsg("");
    const currentVisible = cat.show_on_member_dashboard !== false;
    const nextVisible = !currentVisible;
    const bodyPayload = JSON.stringify({
      show_on_member_dashboard: nextVisible,
    });

    try {
      try {
        await apiFetch(`/api/contribution-categories/${cat.id}`, {
          method: "PATCH",
          body: bodyPayload,
        });
      } catch (primaryErr) {
        if (
          String(primaryErr.message).includes("404") ||
          String(primaryErr.message).toLowerCase().includes("not found")
        ) {
          await apiFetch(`/api/categories/${cat.id}`, {
            method: "PATCH",
            body: bodyPayload,
          });
        } else {
          throw primaryErr;
        }
      }

      setContribMsg(
        `"${cat.name}" is now ${nextVisible ? "shown to" : "hidden from"} members.`
      );
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function loadFinanceData(
    branchOverride = undefined,
    statusOverride = undefined,
    rangeOverride = undefined
  ) {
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

    const [sumData, expRows] = await Promise.all([
      apiFetch(`/api/expenses/summary${sumQs}`).catch(() => null),
      apiFetch(`/api/expenses${listQs}`).catch(() => []),
    ]);
    setFinanceSummary(sumData);
    setExpenses(Array.isArray(expRows) ? expRows : []);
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
    if (!member?.id) return;
    const mId = String(member.id);
    setViewedMember(null);
    setContribMemberFilter(mId);
    setContribCategoryFilter("");
    setActiveTab("contributions");
    await loadContributionsData({ memberId: mId, categoryId: "" });
  }

  async function loadOverviewData(branchIdOverride = undefined) {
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

    const [
      sumData,
      finSumData,
      mySumData,
      deptRows,
      memRows,
      contribRows,
      postsData,
      catList,
    ] = await Promise.all([
      canViewAllContributions
        ? apiFetch(`/api/reports/contributions-summary${summaryQs}`).catch(() => null)
        : Promise.resolve(null),
      canViewFinance
        ? apiFetch(`/api/expenses/summary${summaryQs}`).catch(() => null)
        : Promise.resolve(null),
      apiFetch("/api/me/summary").catch(() => null),
      apiFetch("/api/departments").catch(() => []),
      hasPermission("members.view")
        ? apiFetch(`/api/members${summaryQs}`).catch(() => [])
        : Promise.resolve([]),
      canViewAllContributions
        ? apiFetch(`/api/contributions${summaryQs}`).catch(() => [])
        : apiFetch("/api/me/contributions").catch(() => []),
      apiFetch("/api/announcements?category=all").catch(() => []),
      fetchCategoriesWithFallback(),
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
    const userId = me?.id || me?.user_id || jwtClaims.sub || jwtClaims.user_id;
    await detectDepartmentAccess(deptList, userId, roleName);
  }

  async function applyDashboardBranchFilter(nextBranchId) {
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

  async function loadReportsAndAudits(branchIdOverride = undefined, typeOverride = undefined) {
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
  }

  async function loadUsers() {
    if (!token || !canManageRoles) return;
    const rows = await apiFetch("/api/users").catch(() => []);
    const list = Array.isArray(rows) ? rows : [];
    setUsers(list);
    if (list.length > 0) {
      const target = list.find((u) => String(u.id) === String(selectedUserId)) || list[0];
      setSelectedUserId(String(target.id));
      setSelectedUserRoleId(String(target.role_id || (roles[0]?.id ?? "")));
    }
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
        await loadSessionAndData();
      }
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }

  async function loadSessionAndData() {
    if (!token) return;
    try {
      const profile = await apiFetch("/api/auth/me");
      setMe(profile);

      const resolvedRole = (profile?.role_name || profile?.role || "")
        .toString()
        .trim()
        .toLowerCase();

      const resolvedScopedBranch = !CHURCH_WIDE_ROLES.has(resolvedRole)
        ? String(profile?.branch_id || myProfile?.branch_id || jwtClaims.branch_id || "").trim()
        : "";

      const [rolesData, branchesData, churchData, deptData, postsData, memberSelf, mySumData] =
        await Promise.all([
          apiFetch("/api/roles").catch(() => []),
          apiFetch("/api/branches").catch(() => []),
          apiFetch("/api/church").catch(() => null),
          apiFetch("/api/departments").catch(() => []),
          apiFetch(`/api/announcements?category=${encodeURIComponent(categoryFilter)}`).catch(
            () => []
          ),
          apiFetch("/api/me/member").catch(() => null),
          apiFetch("/api/me/summary").catch(() => null),
        ]);

      const branchList = Array.isArray(branchesData) ? branchesData : [];
      const deptList = Array.isArray(deptData) ? deptData : [];
      const roleList = Array.isArray(rolesData) ? rolesData : [];
      setRoles(roleList);
      setBranches(branchList);
      setDepartments(deptList);
      setAnnouncements(Array.isArray(postsData) ? postsData : []);
      if (mySumData) setMemberPortalSummary(mySumData);
      if (memberSelf) {
        if (!memberSelf.qr_payload && memberSelf.id && memberSelf.qr_token) {
          memberSelf.qr_payload = `VY-MEM:${memberSelf.id}:${memberSelf.qr_token}`;
        }
        setMyProfile(memberSelf);
      }

      const userId = profile?.id || profile?.user_id || jwtClaims.sub || jwtClaims.user_id;
      await detectDepartmentAccess(deptList, userId, resolvedRole);

      if (churchData) {
        setChurch(churchData);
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
      setAuthError(err.message);
    }
  }

  useEffect(() => {
    loadSessionAndData();
  }, [token, categoryFilter]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function runTabLoad() {
      setIsTabLoading(true);
      try {
        const activeBr = isBranchScopedUser
          ? scopedBranchId
          : canSwitchDashboardBranches
          ? overviewBranchFilter
          : "";
        if (activeTab === "my_profile") await loadMyProfile();
        else if (activeTab === "members") {
          await loadMembers(activeBr);
          if (canManageRoles || isGlobalAdmin) await loadUsers();
        } else if (activeTab === "departments") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
        } else if (activeTab === "events") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadEventsAndAttendance(null, activeBr);
        } else if (activeTab === "welfare") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadWelfare(activeBr);
        } else if (activeTab === "branches") {
          await loadBranchesAndChurch();
        } else if (activeTab === "contributions" || activeTab === "my_contributions") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadContributionsData();
        } else if (activeTab === "finance" || activeTab === "expenses") {
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadFinanceData(activeBr, financeStatusFilter);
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
    activeTab,
    me,
    memberBranchFilter,
    memberStatusFilter,
    reportType,
    overviewBranchFilter,
  ]);

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
    setSessionNotice("");
    setTwoFactorChallengeToken("");
    setLoginTwoFactorCode("");
    setIsLoggingIn(true);
    try {
      const data = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Login failed");
        return d;
      });
      if (data?.requires_2fa && data?.challenge_token) {
        setTwoFactorChallengeToken(data.challenge_token);
        return;
      }
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleVerifyLoginTwoFactor(e) {
    e.preventDefault();
    if (!twoFactorChallengeToken) return;
    setAuthError("");
    setIsLoggingIn(true);
    try {
      const data = await fetch(`${API_BASE}/api/auth/2fa/login-verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challenge_token: twoFactorChallengeToken,
          code: loginTwoFactorCode.trim(),
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Two-factor verification failed");
        return d;
      });
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleChurchSignup(e) {
    e.preventDefault();
    setAuthError("");
    setSessionNotice("");
    try {
      const payload = {
        church_name: signupForm.church_name.trim(),
        main_branch_name: signupForm.main_branch_name.trim() || "Main Branch",
        branch_address: signupForm.branch_address.trim() || null,
        branch_phone: signupForm.branch_phone.trim() || null,
        admin_full_name: signupForm.admin_full_name.trim(),
        admin_email: signupForm.admin_email.trim() || null,
        admin_phone: signupForm.admin_phone.trim() || null,
        password: signupForm.password,
      };
      const data = await fetch(`${API_BASE}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Church signup failed");
        return d;
      });
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleRequestPasswordReset(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");
    try {
      const data = await fetch(`${API_BASE}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Could not request password reset");
        return d;
      });
      if (data.reset_token) {
        setResetTokenInput(data.reset_token);
      }
      setForgotMsg(
        data.message ||
          "If an active account matches that email or phone, a reset token has been generated."
      );
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: resetTokenInput.trim(),
          new_password: resetNewPassword,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || "Password reset failed");
      }
      setResetTokenInput("");
      setResetNewPassword("");
      setForgotIdentifier("");
      setAuthMode("login");
      setAuthError("");
      setForgotMsg("");
      setMemberMsg("Password reset complete. You can now sign in with your new password.");
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleSecurityChangePassword({ current_password, new_password }) {
    await apiFetch("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        current_password,
        new_password,
      }),
    });
    setMe((prev) => (prev ? { ...prev, must_change_password: false } : prev));
  }

  async function handleStartTotpSetup() {
    return apiFetch("/api/auth/2fa/setup", {
      method: "POST",
    });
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

  async function handleCopyText(text, label = "Link") {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setMemberMsg(`${label} copied to clipboard.`);
    } catch {
      setMemberMsg(`Copy manually: ${text}`);
    }
  }

  function escapePassHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function buildQrPassCardHtml(member, { bulk = false } = {}) {
    const qrPayload =
      member?.qr_payload || (member?.qr_token ? `VY-MEM:${member.id}:${member.qr_token}` : "");
    if (!qrPayload) return "";

    const fullName =
      `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
    const branchLabel = branchNameById[String(member.branch_id)] || "Main Branch";
    const statusValue = String(member.membership_status || "active").trim() || "active";
    const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=3&data=${encodeURIComponent(
      qrPayload
    )}`;

    return `
      <div class="pass-card${bulk ? " bulk-card" : ""}">
        <div class="church">${escapePassHtml(organizationName)}</div>
        <div class="branch">(${escapePassHtml(branchLabel)})</div>
        <div class="name">${escapePassHtml(fullName)}</div>
        <div class="qr-wrap">
          <img src="${qrImgUrl}" alt="QR Code for ${escapePassHtml(fullName)}" />
        </div>
        <div class="payload">${escapePassHtml(qrPayload)}</div>
        <div class="status">status: ${escapePassHtml(statusValue)}</div>
      </div>
    `;
  }

  function renderCr80LandscapePrintDocument({ title, cardsHtml, autoPrint = true }) {
    return `
      <!doctype html>
      <html>
        <head>
          <title>${escapePassHtml(title)}</title>
          <style>
            @page {
              size: 85.6mm 54mm landscape;
              margin: 0;
            }
            * {
              box-sizing: border-box;
            }
            body {
              font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
              margin: 0;
              padding: 0;
              background: #ffffff;
              color: #064e3b;
            }
            .pass-card {
              width: 85.6mm;
              height: 54mm;
              padding: 2mm 3mm;
              background: #ffffff;
              border: 0.35mm solid #10b981;
              border-radius: 2.2mm;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: space-between;
              text-align: center;
              overflow: hidden;
              page-break-inside: avoid;
              break-inside: avoid;
            }
            .church {
              font-size: 6.5pt;
              font-weight: 800;
              text-transform: uppercase;
              letter-spacing: 0.04em;
              color: #047857;
              line-height: 1.1;
              max-width: 100%;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
            }
            .branch {
              font-size: 6pt;
              font-weight: 600;
              color: #475569;
              line-height: 1.1;
              max-width: 100%;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
            }
            .name {
              font-size: 8.8pt;
              font-weight: 700;
              color: #022c22;
              line-height: 1.15;
              max-width: 100%;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
            }
            .qr-wrap {
              display: flex;
              align-items: center;
              justify-content: center;
              flex-shrink: 0;
            }
            img {
              width: 18.5mm;
              height: 18.5mm;
              border: 0.25mm solid #d1fae5;
              border-radius: 1.2mm;
              padding: 0.5mm;
              background: #fff;
              object-fit: contain;
            }
            .payload {
              font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
              font-size: 5.2pt;
              line-height: 1.15;
              max-width: 100%;
              white-space: nowrap;
              overflow: hidden;
              text-overflow: ellipsis;
              background: #ecfdf5;
              padding: 0.8mm 1.5mm;
              border-radius: 1mm;
              color: #064e3b;
            }
            .status {
              font-size: 5.8pt;
              font-weight: 700;
              color: #047857;
              line-height: 1.1;
            }
            .bulk-card {
              page-break-after: always;
              break-after: page;
            }
            .bulk-card:last-child {
              page-break-after: auto;
              break-after: auto;
            }
          </style>
        </head>
        <body>
          ${cardsHtml}
          <script>
            (function () {
              ${autoPrint ? "" : "return;"}
              var imgs = Array.prototype.slice.call(document.querySelectorAll("img"));
              var done = false;
              function triggerPrint() {
                if (done) return;
                done = true;
                setTimeout(function () { window.print(); }, 180);
              }
              if (imgs.length === 0) {
                triggerPrint();
                return;
              }
              var remaining = imgs.length;
              imgs.forEach(function (img) {
                if (img.complete) {
                  remaining -= 1;
                  if (remaining <= 0) triggerPrint();
                } else {
                  img.addEventListener("load", function () {
                    remaining -= 1;
                    if (remaining <= 0) triggerPrint();
                  });
                  img.addEventListener("error", function () {
                    remaining -= 1;
                    if (remaining <= 0) triggerPrint();
                  });
                }
              });
              setTimeout(triggerPrint, 2500);
            })();
          </script>
        </body>
      </html>
    `;
  }

  function handlePrintMemberPass(member) {
    if (!member) return;
    const qrPayload =
      member.qr_payload || (member.qr_token ? `VY-MEM:${member.id}:${member.qr_token}` : "");
    if (!qrPayload) {
      setMemberMsg("No QR pass payload available for this member.");
      return;
    }

    const fullName = `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
    const printWin = window.open("", "_blank", "width=460,height=340");
    if (!printWin) {
      setMemberMsg("Pop-up blocked. Allow pop-ups to print the member QR pass.");
      return;
    }

    printWin.document.write(
      renderCr80LandscapePrintDocument({
        title: `Member QR Pass - ${fullName}`,
        cardsHtml: buildQrPassCardHtml(member, { bulk: false }),
      })
    );
    printWin.document.close();
  }

  function handleBulkPrintMemberPasses(targetMembers = members) {
    const printableMembers = (Array.isArray(targetMembers) ? targetMembers : []).filter(
      (m) => m && (m.qr_payload || (m.id && m.qr_token))
    );
    if (printableMembers.length === 0) {
      setMemberMsg("No members with QR passes available to print.");
      return;
    }

    const cardsHtml = printableMembers
      .map((m) => buildQrPassCardHtml(m, { bulk: true }))
      .join("");

    const printWin = window.open("", "_blank", "width=520,height=420");
    if (!printWin) {
      setMemberMsg("Pop-up blocked. Allow pop-ups to bulk print member QR passes.");
      return;
    }

    printWin.document.write(
      renderCr80LandscapePrintDocument({
        title: `Bulk Member QR Passes (${printableMembers.length})`,
        cardsHtml,
      })
    );
    printWin.document.close();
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
    setMemberMsg("");
    setViewedMember(null);
    setEditingMemberId(member.id);
    setMemberForm({
      branch_id:
        (isBranchScopedUser && scopedBranchId) ||
        (member.branch_id ? String(member.branch_id) : ""),
      user_id: member.user_id ? String(member.user_id) : "",
      family_id: member.family_id ? String(member.family_id) : "",
      family_role: member.family_role || "",
      first_name: member.first_name || "",
      last_name: member.last_name || "",
      phone: member.phone || "",
      email: member.email || "",
      gender: member.gender || "",
      date_of_birth: member.date_of_birth ? String(member.date_of_birth).slice(0, 10) : "",
      address: member.address || "",
      membership_status: member.membership_status || "active",
      inactive_reason: member.inactive_reason || inactiveReasons[String(member.id)] || "",
    });
    setMemberModalMode("edit");
  }

  async function handleViewMemberDetails(member) {
    setMemberMsg("");
    setViewedMember(member);
    setViewedMemberDepts([]);
    try {
      const [detail, depts] = await Promise.all([
        apiFetch(`/api/members/${member.id}`).catch(() => member),
        apiFetch(`/api/members/${member.id}/departments`).catch(() => []),
      ]);
      const merged = { ...(member || {}), ...(detail || {}) };
      if (!merged.qr_payload && merged.id && merged.qr_token) {
        merged.qr_payload = `VY-MEM:${merged.id}:${merged.qr_token}`;
      }
      setViewedMember(merged);
      setViewedMemberDepts(Array.isArray(depts) ? depts : []);
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleGenerateInviteLink(member) {
    if (!member?.id) return;
    setMemberMsg("");
    try {
      const res = await apiFetch(`/api/members/${member.id}/invite`, {
        method: "POST",
      });
      const inviteLink = res?.invite_url || "";
      const fullName =
        `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
      if (inviteLink) {
        setMemberInviteLinks((prev) => ({ ...prev, [String(member.id)]: inviteLink }));
        setLatestCreatedInvite({ memberName: fullName, inviteUrl: inviteLink });
        if (viewedMember && String(viewedMember.id) === String(member.id)) {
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

  function openMarkInactiveModal(member) {
    setInactiveTargetMember(member);
    setInactiveReasonInput(member.inactive_reason || inactiveReasons[String(member.id)] || "");
    setInactiveError("");
  }

  async function handleConfirmMarkInactive(e) {
    e.preventDefault();
    if (!inactiveTargetMember) return;
    const reason = inactiveReasonInput.trim();
    if (!reason) {
      setInactiveError("Please provide a reason for marking this member as inactive.");
      return;
    }
    setInactiveError("");
    setMemberMsg("");
    try {
      const updated = await apiFetch(`/api/members/${inactiveTargetMember.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          membership_status: "inactive",
          inactive_reason: reason,
        }),
      });
      const memberIdStr = String(inactiveTargetMember.id);
      setInactiveReasons((prev) => ({ ...prev, [memberIdStr]: reason }));
      if (viewedMember && String(viewedMember.id) === memberIdStr) {
        setViewedMember({
          ...(updated || inactiveTargetMember),
          membership_status: "inactive",
          inactive_reason: reason,
        });
      }
      setMemberMsg(
        `Marked ${inactiveTargetMember.first_name} ${inactiveTargetMember.last_name} as inactive (${reason}).`
      );
      setInactiveTargetMember(null);
      setInactiveReasonInput("");
      await loadMembers();
    } catch (err) {
      setInactiveError(err.message);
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

    const payload = {
      branch_id: targetBranchId,
      user_id: isDependentChild ? null : memberForm.user_id || null,
      family_id: memberForm.family_id || null,
      family_role: normalizedFamilyRole,
      first_name: memberForm.first_name.trim(),
      last_name: memberForm.last_name.trim(),
      phone: memberForm.phone.trim(),
      email: memberForm.email.trim() || null,
      gender: memberForm.gender.trim() || null,
      date_of_birth: memberForm.date_of_birth || null,
      address: memberForm.address.trim() || null,
      membership_status: memberForm.membership_status || "active",
      ...(memberForm.membership_status === "inactive" && memberForm.inactive_reason.trim()
        ? { inactive_reason: memberForm.inactive_reason.trim() }
        : {}),
    };
    try {
      if (memberModalMode === "edit" && editingMemberId) {
        const updated = await apiFetch(`/api/members/${editingMemberId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (memberForm.membership_status === "inactive" && memberForm.inactive_reason.trim()) {
          setInactiveReasons((prev) => ({
            ...prev,
            [String(editingMemberId)]: memberForm.inactive_reason.trim(),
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
        const fullName =
          `${created?.first_name || payload.first_name} ${created?.last_name || payload.last_name}`.trim();
        if (created?.id && inviteLink) {
          setMemberInviteLinks((prev) => ({ ...prev, [String(created.id)]: inviteLink }));
          setLatestCreatedInvite({
            memberName: fullName,
            inviteUrl: inviteLink,
          });
          setMemberMsg(`Member "${fullName}" created. Login invite link ready below.`);
        } else if (isDependentChild) {
          setMemberMsg(
            `Dependent member "${fullName}" created without a login account.`
          );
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
    try {
      await apiFetch("/api/department-finance/contributions", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setDeptMsg("Department project contribution recorded.");
      await loadDepartmentsAndWorkspace(
        payload.department_id || workspaceDeptId,
        Boolean(workspaceDeptId)
      );
    } catch (err) {
      setDeptMsg(err.message);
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
        isGuest
          ? `Guest "${body.guest_name}" attendance recorded.`
          : "Manual attendance recorded."
      );
      await loadEventsAndAttendance(selectedEventId);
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
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  async function handleScanMemberQr(e) {
    e.preventDefault();
    if (!selectedEventId || !memberQrPayloadInput.trim()) return;
    await submitScannedQrPayload(memberQrPayloadInput.trim());
  }

  async function handleCreateWelfareReport(e) {
    e.preventDefault();
    setWelfareMsg("");
    const targetBranch =
      (isBranchScopedUser && scopedBranchId) || welfareBranchId || getDefaultBranchForCreate();
    try {
      await apiFetch("/api/welfare/reports", {
        method: "POST",
        body: JSON.stringify({
          branch_id: targetBranch,
          department_id: welfareDeptId || null,
          member_id: welfareMemberId || null,
          summary: welfareSummary.trim(),
          category: welfareCategory,
          wellbeing_status: wellbeingStatus,
          details: welfareDetails.trim() || null,
        }),
      });
      setWelfareSummary("");
      setWelfareDetails("");
      setWelfareModalOpen(false);
      setWelfareMsg("Welfare report submitted.");
      await loadWelfare(effectiveSelectedBranchId);
    } catch (err) {
      setWelfareMsg(err.message);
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
      }
      setBranchSettingsMsg("Organization settings saved.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  async function fetchCategoriesWithFallback() {
    const primary = await apiFetch("/api/contribution-categories").catch(() => null);
    if (Array.isArray(primary)) return primary;
    const fallback = await apiFetch("/api/categories").catch(() => []);
    return Array.isArray(fallback) ? fallback : [];
  }

  async function loadContributionsData(overrides = {}) {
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
  }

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

  async function handleToggleCategoryMemberVisibility(cat) {
    if (!cat?.id) return;
    setContribMsg("");
    const currentVisible = cat.show_on_member_dashboard !== false;
    const nextVisible = !currentVisible;
    const bodyPayload = JSON.stringify({
      show_on_member_dashboard: nextVisible,
    });

    try {
      try {
        await apiFetch(`/api/contribution-categories/${cat.id}`, {
          method: "PATCH",
          body: bodyPayload,
        });
      } catch (primaryErr) {
        if (
          String(primaryErr.message).includes("404") ||
          String(primaryErr.message).toLowerCase().includes("not found")
        ) {
          await apiFetch(`/api/categories/${cat.id}`, {
            method: "PATCH",
            body: bodyPayload,
          });
        } else {
          throw primaryErr;
        }
      }

      setContribMsg(
        `"${cat.name}" is now ${nextVisible ? "shown to" : "hidden from"} members.`
      );
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function loadFinanceData(
    branchOverride = undefined,
    statusOverride = undefined,
    rangeOverride = undefined
  ) {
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

    const [sumData, expRows] = await Promise.all([
      apiFetch(`/api/expenses/summary${sumQs}`).catch(() => null),
      apiFetch(`/api/expenses${listQs}`).catch(() => []),
    ]);
    setFinanceSummary(sumData);
    setExpenses(Array.isArray(expRows) ? expRows : []);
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
    if (!member?.id) return;
    const mId = String(member.id);
    setViewedMember(null);
    setContribMemberFilter(mId);
    setContribCategoryFilter("");
    setActiveTab("contributions");
    await loadContributionsData({ memberId: mId, categoryId: "" });
  }

  async function loadOverviewData(branchIdOverride = undefined) {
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

    const [
      sumData,
      finSumData,
      mySumData,
      deptRows,
      memRows,
      contribRows,
      postsData,
      catList,
    ] = await Promise.all([
      canViewAllContributions
        ? apiFetch(`/api/reports/contributions-summary${summaryQs}`).catch(() => null)
        : Promise.resolve(null),
      canViewFinance
        ? apiFetch(`/api/expenses/summary${summaryQs}`).catch(() => null)
        : Promise.resolve(null),
      apiFetch("/api/me/summary").catch(() => null),
      apiFetch("/api/departments").catch(() => []),
      hasPermission("members.view")
        ? apiFetch(`/api/members${summaryQs}`).catch(() => [])
        : Promise.resolve([]),
      canViewAllContributions
        ? apiFetch(`/api/contributions${summaryQs}`).catch(() => [])
        : apiFetch("/api/me/contributions").catch(() => []),
      apiFetch("/api/announcements?category=all").catch(() => []),
      fetchCategoriesWithFallback(),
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
    const userId = me?.id || me?.user_id || jwtClaims.sub || jwtClaims.user_id;
    await detectDepartmentAccess(deptList, userId, roleName);
  }

  async function applyDashboardBranchFilter(nextBranchId) {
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

  async function loadReportsAndAudits(branchIdOverride = undefined, typeOverride = undefined) {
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
  }

  async function loadUsers() {
    if (!token || !canManageRoles) return;
    const rows = await apiFetch("/api/users").catch(() => []);
    const list = Array.isArray(rows) ? rows : [];
    setUsers(list);
    if (list.length > 0) {
      const target = list.find((u) => String(u.id) === String(selectedUserId)) || list[0];
      setSelectedUserId(String(target.id));
      setSelectedUserRoleId(String(target.role_id || (roles[0]?.id ?? "")));
    }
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
        await loadSessionAndData();
      }
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }

  async function loadSessionAndData() {
    if (!token) return;
    try {
      const profile = await apiFetch("/api/auth/me");
      setMe(profile);

      const resolvedRole = (profile?.role_name || profile?.role || "")
        .toString()
        .trim()
        .toLowerCase();

      const resolvedScopedBranch = !CHURCH_WIDE_ROLES.has(resolvedRole)
        ? String(profile?.branch_id || myProfile?.branch_id || jwtClaims.branch_id || "").trim()
        : "";

      const [rolesData, branchesData, churchData, deptData, postsData, memberSelf, mySumData] =
        await Promise.all([
          apiFetch("/api/roles").catch(() => []),
          apiFetch("/api/branches").catch(() => []),
          apiFetch("/api/church").catch(() => null),
          apiFetch("/api/departments").catch(() => []),
          apiFetch(`/api/announcements?category=${encodeURIComponent(categoryFilter)}`).catch(
            () => []
          ),
          apiFetch("/api/me/member").catch(() => null),
          apiFetch("/api/me/summary").catch(() => null),
        ]);

      const branchList = Array.isArray(branchesData) ? branchesData : [];
      const deptList = Array.isArray(deptData) ? deptData : [];
      const roleList = Array.isArray(rolesData) ? rolesData : [];
      setRoles(roleList);
      setBranches(branchList);
      setDepartments(deptList);
      setAnnouncements(Array.isArray(postsData) ? postsData : []);
      if (mySumData) setMemberPortalSummary(mySumData);
      if (memberSelf) {
        if (!memberSelf.qr_payload && memberSelf.id && memberSelf.qr_token) {
          memberSelf.qr_payload = `VY-MEM:${memberSelf.id}:${memberSelf.qr_token}`;
        }
        setMyProfile(memberSelf);
      }

      const userId = profile?.id || profile?.user_id || jwtClaims.sub || jwtClaims.user_id;
      await detectDepartmentAccess(deptList, userId, resolvedRole);

      if (churchData) {
        setChurch(churchData);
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
      setAuthError(err.message);
    }
  }

  useEffect(() => {
    loadSessionAndData();
  }, [token, categoryFilter]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function runTabLoad() {
      setIsTabLoading(true);
      try {
        const activeBr = isBranchScopedUser
          ? scopedBranchId
          : canSwitchDashboardBranches
          ? overviewBranchFilter
          : "";
        if (activeTab === "my_profile") await loadMyProfile();
        else if (activeTab === "members") {
          await loadMembers(activeBr);
          if (canManageRoles || isGlobalAdmin) await loadUsers();
        } else if (activeTab === "departments") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
        } else if (activeTab === "events") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadEventsAndAttendance(null, activeBr);
        } else if (activeTab === "welfare") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadWelfare(activeBr);
        } else if (activeTab === "branches") {
          await loadBranchesAndChurch();
        } else if (activeTab === "contributions" || activeTab === "my_contributions") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadContributionsData();
        } else if (activeTab === "finance" || activeTab === "expenses") {
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadFinanceData(activeBr, financeStatusFilter);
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
    activeTab,
    me,
    memberBranchFilter,
    memberStatusFilter,
    reportType,
    overviewBranchFilter,
  ]);

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
    setSessionNotice("");
    setTwoFactorChallengeToken("");
    setLoginTwoFactorCode("");
    setIsLoggingIn(true);
    try {
      const data = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Login failed");
        return d;
      });
      if (data?.requires_2fa && data?.challenge_token) {
        setTwoFactorChallengeToken(data.challenge_token);
        return;
      }
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleVerifyLoginTwoFactor(e) {
    e.preventDefault();
    if (!twoFactorChallengeToken) return;
    setAuthError("");
    setIsLoggingIn(true);
    try {
      const data = await fetch(`${API_BASE}/api/auth/2fa/login-verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challenge_token: twoFactorChallengeToken,
          code: loginTwoFactorCode.trim(),
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Two-factor verification failed");
        return d;
      });
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleChurchSignup(e) {
    e.preventDefault();
    setAuthError("");
    setSessionNotice("");
    try {
      const payload = {
        church_name: signupForm.church_name.trim(),
        main_branch_name: signupForm.main_branch_name.trim() || "Main Branch",
        branch_address: signupForm.branch_address.trim() || null,
        branch_phone: signupForm.branch_phone.trim() || null,
        admin_full_name: signupForm.admin_full_name.trim(),
        admin_email: signupForm.admin_email.trim() || null,
        admin_phone: signupForm.admin_phone.trim() || null,
        password: signupForm.password,
      };
      const data = await fetch(`${API_BASE}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Church signup failed");
        return d;
      });
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleRequestPasswordReset(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");
    try {
      const data = await fetch(`${API_BASE}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Could not request password reset");
        return d;
      });
      if (data.reset_token) {
        setResetTokenInput(data.reset_token);
      }
      setForgotMsg(
        data.message ||
          "If an active account matches that email or phone, a reset token has been generated."
      );
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: resetTokenInput.trim(),
          new_password: resetNewPassword,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || "Password reset failed");
      }
      setResetTokenInput("");
      setResetNewPassword("");
      setForgotIdentifier("");
      setAuthMode("login");
      setAuthError("");
      setForgotMsg("");
      setMemberMsg("Password reset complete. You can now sign in with your new password.");
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleSecurityChangePassword({ current_password, new_password }) {
    await apiFetch("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        current_password,
        new_password,
      }),
    });
    setMe((prev) => (prev ? { ...prev, must_change_password: false } : prev));
  }

  async function handleStartTotpSetup() {
    return apiFetch("/api/auth/2fa/setup", {
      method: "POST",
    });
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
    if (!member) return;
    const qrPayload =
      member.qr_payload || (member.qr_token ? `VY-MEM:${member.id}:${member.qr_token}` : "");
    if (!qrPayload) {
      setMemberMsg("No QR pass payload available for this member.");
      return;
    }

    const fullName = `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
    const printWin = window.open("", "_blank", "width=460,height=340");
    if (!printWin) {
      setMemberMsg("Pop-up blocked. Allow pop-ups to print the member QR pass.");
      return;
    }

    printWin.document.write(
      renderCr80LandscapePrintDocument({
        title: `Member QR Pass - ${fullName}`,
        cardsHtml: buildQrPassCardHtml(member, { bulk: false }),
      })
    );
    printWin.document.close();
  }

  function handleBulkPrintMemberPasses(targetMembers = members) {
    const printableMembers = (Array.isArray(targetMembers) ? targetMembers : []).filter(
      (m) => m && (m.qr_payload || (m.id && m.qr_token))
    );
    if (printableMembers.length === 0) {
      setMemberMsg("No members with QR passes available to print.");
      return;
    }

    const cardsHtml = printableMembers
      .map((m) => buildQrPassCardHtml(m, { bulk: true }))
      .join("");

    const printWin = window.open("", "_blank", "width=520,height=420");
    if (!printWin) {
      setMemberMsg("Pop-up blocked. Allow pop-ups to bulk print member QR passes.");
      return;
    }

    printWin.document.write(
      renderCr80LandscapePrintDocument({
        title: `Bulk Member QR Passes (${printableMembers.length})`,
        cardsHtml,
      })
    );
    printWin.document.close();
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
    setMemberMsg("");
    setViewedMember(null);
    setEditingMemberId(member.id);
    setMemberForm({
      branch_id:
        (isBranchScopedUser && scopedBranchId) ||
        (member.branch_id ? String(member.branch_id) : ""),
      user_id: member.user_id ? String(member.user_id) : "",
      family_id: member.family_id ? String(member.family_id) : "",
      family_role: member.family_role || "",
      first_name: member.first_name || "",
      last_name: member.last_name || "",
      phone: member.phone || "",
      email: member.email || "",
      gender: member.gender || "",
      date_of_birth: member.date_of_birth ? String(member.date_of_birth).slice(0, 10) : "",
      address: member.address || "",
      membership_status: member.membership_status || "active",
      inactive_reason: member.inactive_reason || inactiveReasons[String(member.id)] || "",
    });
    setMemberModalMode("edit");
  }

  async function handleViewMemberDetails(member) {
    setMemberMsg("");
    setViewedMember(member);
    setViewedMemberDepts([]);
    try {
      const [detail, depts] = await Promise.all([
        apiFetch(`/api/members/${member.id}`).catch(() => member),
        apiFetch(`/api/members/${member.id}/departments`).catch(() => []),
      ]);
      const merged = { ...(member || {}), ...(detail || {}) };
      if (!merged.qr_payload && merged.id && merged.qr_token) {
        merged.qr_payload = `VY-MEM:${merged.id}:${merged.qr_token}`;
      }
      setViewedMember(merged);
      setViewedMemberDepts(Array.isArray(depts) ? depts : []);
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleGenerateInviteLink(member) {
    if (!member?.id) return;
    setMemberMsg("");
    try {
      const res = await apiFetch(`/api/members/${member.id}/invite`, {
        method: "POST",
      });
      const inviteLink = res?.invite_url || "";
      const fullName =
        `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
      if (inviteLink) {
        setMemberInviteLinks((prev) => ({ ...prev, [String(member.id)]: inviteLink }));
        setLatestCreatedInvite({ memberName: fullName, inviteUrl: inviteLink });
        if (viewedMember && String(viewedMember.id) === String(member.id)) {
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

  function openMarkInactiveModal(member) {
    setInactiveTargetMember(member);
    setInactiveReasonInput(member.inactive_reason || inactiveReasons[String(member.id)] || "");
    setInactiveError("");
  }

  async function handleConfirmMarkInactive(e) {
    e.preventDefault();
    if (!inactiveTargetMember) return;
    const reason = inactiveReasonInput.trim();
    if (!reason) {
      setInactiveError("Please provide a reason for marking this member as inactive.");
      return;
    }
    setInactiveError("");
    setMemberMsg("");
    try {
      const updated = await apiFetch(`/api/members/${inactiveTargetMember.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          membership_status: "inactive",
          inactive_reason: reason,
        }),
      });
      const memberIdStr = String(inactiveTargetMember.id);
      setInactiveReasons((prev) => ({ ...prev, [memberIdStr]: reason }));
      if (viewedMember && String(viewedMember.id) === memberIdStr) {
        setViewedMember({
          ...(updated || inactiveTargetMember),
          membership_status: "inactive",
          inactive_reason: reason,
        });
      }
      setMemberMsg(
        `Marked ${inactiveTargetMember.first_name} ${inactiveTargetMember.last_name} as inactive (${reason}).`
      );
      setInactiveTargetMember(null);
      setInactiveReasonInput("");
      await loadMembers();
    } catch (err) {
      setInactiveError(err.message);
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

    const payload = {
      branch_id: targetBranchId,
      user_id: isDependentChild ? null : memberForm.user_id || null,
      family_id: memberForm.family_id || null,
      family_role: normalizedFamilyRole,
      first_name: memberForm.first_name.trim(),
      last_name: memberForm.last_name.trim(),
      phone: memberForm.phone.trim(),
      email: memberForm.email.trim() || null,
      gender: memberForm.gender.trim() || null,
      date_of_birth: memberForm.date_of_birth || null,
      address: memberForm.address.trim() || null,
      membership_status: memberForm.membership_status || "active",
      ...(memberForm.membership_status === "inactive" && memberForm.inactive_reason.trim()
        ? { inactive_reason: memberForm.inactive_reason.trim() }
        : {}),
    };
    try {
      if (memberModalMode === "edit" && editingMemberId) {
        const updated = await apiFetch(`/api/members/${editingMemberId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (memberForm.membership_status === "inactive" && memberForm.inactive_reason.trim()) {
          setInactiveReasons((prev) => ({
            ...prev,
            [String(editingMemberId)]: memberForm.inactive_reason.trim(),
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
        const fullName =
          `${created?.first_name || payload.first_name} ${created?.last_name || payload.last_name}`.trim();
        if (created?.id && inviteLink) {
          setMemberInviteLinks((prev) => ({ ...prev, [String(created.id)]: inviteLink }));
          setLatestCreatedInvite({
            memberName: fullName,
            inviteUrl: inviteLink,
          });
          setMemberMsg(`Member "${fullName}" created. Login invite link ready below.`);
        } else if (isDependentChild) {
          setMemberMsg(
            `Dependent member "${fullName}" created without a login account.`
          );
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
    try {
      await apiFetch("/api/department-finance/contributions", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setDeptMsg("Department project contribution recorded.");
      await loadDepartmentsAndWorkspace(
        payload.department_id || workspaceDeptId,
        Boolean(workspaceDeptId)
      );
    } catch (err) {
      setDeptMsg(err.message);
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
        isGuest
          ? `Guest "${body.guest_name}" attendance recorded.`
          : "Manual attendance recorded."
      );
      await loadEventsAndAttendance(selectedEventId);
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
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  async function handleScanMemberQr(e) {
    e.preventDefault();
    if (!selectedEventId || !memberQrPayloadInput.trim()) return;
    await submitScannedQrPayload(memberQrPayloadInput.trim());
  }

  async function handleCreateWelfareReport(e) {
    e.preventDefault();
    setWelfareMsg("");
    const targetBranch =
      (isBranchScopedUser && scopedBranchId) || welfareBranchId || getDefaultBranchForCreate();
    try {
      await apiFetch("/api/welfare/reports", {
        method: "POST",
        body: JSON.stringify({
          branch_id: targetBranch,
          department_id: welfareDeptId || null,
          member_id: welfareMemberId || null,
          summary: welfareSummary.trim(),
          category: welfareCategory,
          wellbeing_status: wellbeingStatus,
          details: welfareDetails.trim() || null,
        }),
      });
      setWelfareSummary("");
      setWelfareDetails("");
      setWelfareModalOpen(false);
      setWelfareMsg("Welfare report submitted.");
      await loadWelfare(effectiveSelectedBranchId);
    } catch (err) {
      setWelfareMsg(err.message);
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
      }
      setBranchSettingsMsg("Organization settings saved.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  async function fetchCategoriesWithFallback() {
    const primary = await apiFetch("/api/contribution-categories").catch(() => null);
    if (Array.isArray(primary)) return primary;
    const fallback = await apiFetch("/api/categories").catch(() => []);
    return Array.isArray(fallback) ? fallback : [];
  }

  async function loadContributionsData(overrides = {}) {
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
  }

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

  async function handleToggleCategoryMemberVisibility(cat) {
    if (!cat?.id) return;
    setContribMsg("");
    const currentVisible = cat.show_on_member_dashboard !== false;
    const nextVisible = !currentVisible;
    const bodyPayload = JSON.stringify({
      show_on_member_dashboard: nextVisible,
    });

    try {
      try {
        await apiFetch(`/api/contribution-categories/${cat.id}`, {
          method: "PATCH",
          body: bodyPayload,
        });
      } catch (primaryErr) {
        if (
          String(primaryErr.message).includes("404") ||
          String(primaryErr.message).toLowerCase().includes("not found")
        ) {
          await apiFetch(`/api/categories/${cat.id}`, {
            method: "PATCH",
            body: bodyPayload,
          });
        } else {
          throw primaryErr;
        }
      }

      setContribMsg(
        `"${cat.name}" is now ${nextVisible ? "shown to" : "hidden from"} members.`
      );
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function loadFinanceData(
    branchOverride = undefined,
    statusOverride = undefined,
    rangeOverride = undefined
  ) {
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

    const [sumData, expRows] = await Promise.all([
      apiFetch(`/api/expenses/summary${sumQs}`).catch(() => null),
      apiFetch(`/api/expenses${listQs}`).catch(() => []),
    ]);
    setFinanceSummary(sumData);
    setExpenses(Array.isArray(expRows) ? expRows : []);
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
    if (!member?.id) return;
    const mId = String(member.id);
    setViewedMember(null);
    setContribMemberFilter(mId);
    setContribCategoryFilter("");
    setActiveTab("contributions");
    await loadContributionsData({ memberId: mId, categoryId: "" });
  }

  async function loadOverviewData(branchIdOverride = undefined) {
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

    const [
      sumData,
      finSumData,
      mySumData,
      deptRows,
      memRows,
      contribRows,
      postsData,
      catList,
    ] = await Promise.all([
      canViewAllContributions
        ? apiFetch(`/api/reports/contributions-summary${summaryQs}`).catch(() => null)
        : Promise.resolve(null),
      canViewFinance
        ? apiFetch(`/api/expenses/summary${summaryQs}`).catch(() => null)
        : Promise.resolve(null),
      apiFetch("/api/me/summary").catch(() => null),
      apiFetch("/api/departments").catch(() => []),
      hasPermission("members.view")
        ? apiFetch(`/api/members${summaryQs}`).catch(() => [])
        : Promise.resolve([]),
      canViewAllContributions
        ? apiFetch(`/api/contributions${summaryQs}`).catch(() => [])
        : apiFetch("/api/me/contributions").catch(() => []),
      apiFetch("/api/announcements?category=all").catch(() => []),
      fetchCategoriesWithFallback(),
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
    const userId = me?.id || me?.user_id || jwtClaims.sub || jwtClaims.user_id;
    await detectDepartmentAccess(deptList, userId, roleName);
  }

  async function applyDashboardBranchFilter(nextBranchId) {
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

  async function loadReportsAndAudits(branchIdOverride = undefined, typeOverride = undefined) {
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
  }

  async function loadUsers() {
    if (!token || !canManageRoles) return;
    const rows = await apiFetch("/api/users").catch(() => []);
    const list = Array.isArray(rows) ? rows : [];
    setUsers(list);
    if (list.length > 0) {
      const target = list.find((u) => String(u.id) === String(selectedUserId)) || list[0];
      setSelectedUserId(String(target.id));
      setSelectedUserRoleId(String(target.role_id || (roles[0]?.id ?? "")));
    }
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
        await loadSessionAndData();
      }
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }

  async function loadSessionAndData() {
    if (!token) return;
    try {
      const profile = await apiFetch("/api/auth/me");
      setMe(profile);

      const resolvedRole = (profile?.role_name || profile?.role || "")
        .toString()
        .trim()
        .toLowerCase();

      const resolvedScopedBranch = !CHURCH_WIDE_ROLES.has(resolvedRole)
        ? String(profile?.branch_id || myProfile?.branch_id || jwtClaims.branch_id || "").trim()
        : "";

      const [rolesData, branchesData, churchData, deptData, postsData, memberSelf, mySumData] =
        await Promise.all([
          apiFetch("/api/roles").catch(() => []),
          apiFetch("/api/branches").catch(() => []),
          apiFetch("/api/church").catch(() => null),
          apiFetch("/api/departments").catch(() => []),
          apiFetch(`/api/announcements?category=${encodeURIComponent(categoryFilter)}`).catch(
            () => []
          ),
          apiFetch("/api/me/member").catch(() => null),
          apiFetch("/api/me/summary").catch(() => null),
        ]);

      const branchList = Array.isArray(branchesData) ? branchesData : [];
      const deptList = Array.isArray(deptData) ? deptData : [];
      const roleList = Array.isArray(rolesData) ? rolesData : [];
      setRoles(roleList);
      setBranches(branchList);
      setDepartments(deptList);
      setAnnouncements(Array.isArray(postsData) ? postsData : []);
      if (mySumData) setMemberPortalSummary(mySumData);
      if (memberSelf) {
        if (!memberSelf.qr_payload && memberSelf.id && memberSelf.qr_token) {
          memberSelf.qr_payload = `VY-MEM:${memberSelf.id}:${memberSelf.qr_token}`;
        }
        setMyProfile(memberSelf);
      }

      const userId = profile?.id || profile?.user_id || jwtClaims.sub || jwtClaims.user_id;
      await detectDepartmentAccess(deptList, userId, resolvedRole);

      if (churchData) {
        setChurch(churchData);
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
      setAuthError(err.message);
    }
  }

  useEffect(() => {
    loadSessionAndData();
  }, [token, categoryFilter]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function runTabLoad() {
      setIsTabLoading(true);
      try {
        const activeBr = isBranchScopedUser
          ? scopedBranchId
          : canSwitchDashboardBranches
          ? overviewBranchFilter
          : "";
        if (activeTab === "my_profile") await loadMyProfile();
        else if (activeTab === "members") {
          await loadMembers(activeBr);
          if (canManageRoles || isGlobalAdmin) await loadUsers();
        } else if (activeTab === "departments") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
        } else if (activeTab === "events") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadEventsAndAttendance(null, activeBr);
        } else if (activeTab === "welfare") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadWelfare(activeBr);
        } else if (activeTab === "branches") {
          await loadBranchesAndChurch();
        } else if (activeTab === "contributions" || activeTab === "my_contributions") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadContributionsData();
        } else if (activeTab === "finance" || activeTab === "expenses") {
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadFinanceData(activeBr, financeStatusFilter);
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
    activeTab,
    me,
    memberBranchFilter,
    memberStatusFilter,
    reportType,
    overviewBranchFilter,
  ]);

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
    setSessionNotice("");
    setTwoFactorChallengeToken("");
    setLoginTwoFactorCode("");
    setIsLoggingIn(true);
    try {
      const data = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Login failed");
        return d;
      });
      if (data?.requires_2fa && data?.challenge_token) {
        setTwoFactorChallengeToken(data.challenge_token);
        return;
      }
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleVerifyLoginTwoFactor(e) {
    e.preventDefault();
    if (!twoFactorChallengeToken) return;
    setAuthError("");
    setIsLoggingIn(true);
    try {
      const data = await fetch(`${API_BASE}/api/auth/2fa/login-verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challenge_token: twoFactorChallengeToken,
          code: loginTwoFactorCode.trim(),
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Two-factor verification failed");
        return d;
      });
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleChurchSignup(e) {
    e.preventDefault();
    setAuthError("");
    setSessionNotice("");
    try {
      const payload = {
        church_name: signupForm.church_name.trim(),
        main_branch_name: signupForm.main_branch_name.trim() || "Main Branch",
        branch_address: signupForm.branch_address.trim() || null,
        branch_phone: signupForm.branch_phone.trim() || null,
        admin_full_name: signupForm.admin_full_name.trim(),
        admin_email: signupForm.admin_email.trim() || null,
        admin_phone: signupForm.admin_phone.trim() || null,
        password: signupForm.password,
      };
      const data = await fetch(`${API_BASE}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Church signup failed");
        return d;
      });
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleRequestPasswordReset(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");
    try {
      const data = await fetch(`${API_BASE}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Could not request password reset");
        return d;
      });
      if (data.reset_token) {
        setResetTokenInput(data.reset_token);
      }
      setForgotMsg(
        data.message ||
          "If an active account matches that email or phone, a reset token has been generated."
      );
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: resetTokenInput.trim(),
          new_password: resetNewPassword,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || "Password reset failed");
      }
      setResetTokenInput("");
      setResetNewPassword("");
      setForgotIdentifier("");
      setAuthMode("login");
      setAuthError("");
      setForgotMsg("");
      setMemberMsg("Password reset complete. You can now sign in with your new password.");
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleSecurityChangePassword({ current_password, new_password }) {
    await apiFetch("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        current_password,
        new_password,
      }),
    });
    setMe((prev) => (prev ? { ...prev, must_change_password: false } : prev));
  }

  async function handleStartTotpSetup() {
    return apiFetch("/api/auth/2fa/setup", {
      method: "POST",
    });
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
    if (!member) return;
    const qrPayload =
      member.qr_payload || (member.qr_token ? `VY-MEM:${member.id}:${member.qr_token}` : "");
    if (!qrPayload) {
      setMemberMsg("No QR pass payload available for this member.");
      return;
    }

    const fullName = `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
    const printWin = window.open("", "_blank", "width=460,height=340");
    if (!printWin) {
      setMemberMsg("Pop-up blocked. Allow pop-ups to print the member QR pass.");
      return;
    }

    printWin.document.write(
      renderCr80LandscapePrintDocument({
        title: `Member QR Pass - ${fullName}`,
        cardsHtml: buildQrPassCardHtml(member, { bulk: false }),
      })
    );
    printWin.document.close();
  }

  function handleBulkPrintMemberPasses(targetMembers = members) {
    const printableMembers = (Array.isArray(targetMembers) ? targetMembers : []).filter(
      (m) => m && (m.qr_payload || (m.id && m.qr_token))
    );
    if (printableMembers.length === 0) {
      setMemberMsg("No members with QR passes available to print.");
      return;
    }

    const cardsHtml = printableMembers
      .map((m) => buildQrPassCardHtml(m, { bulk: true }))
      .join("");

    const printWin = window.open("", "_blank", "width=520,height=420");
    if (!printWin) {
      setMemberMsg("Pop-up blocked. Allow pop-ups to bulk print member QR passes.");
      return;
    }

    printWin.document.write(
      renderCr80LandscapePrintDocument({
        title: `Bulk Member QR Passes (${printableMembers.length})`,
        cardsHtml,
      })
    );
    printWin.document.close();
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
    setMemberMsg("");
    setViewedMember(null);
    setEditingMemberId(member.id);
    setMemberForm({
      branch_id:
        (isBranchScopedUser && scopedBranchId) ||
        (member.branch_id ? String(member.branch_id) : ""),
      user_id: member.user_id ? String(member.user_id) : "",
      family_id: member.family_id ? String(member.family_id) : "",
      family_role: member.family_role || "",
      first_name: member.first_name || "",
      last_name: member.last_name || "",
      phone: member.phone || "",
      email: member.email || "",
      gender: member.gender || "",
      date_of_birth: member.date_of_birth ? String(member.date_of_birth).slice(0, 10) : "",
      address: member.address || "",
      membership_status: member.membership_status || "active",
      inactive_reason: member.inactive_reason || inactiveReasons[String(member.id)] || "",
    });
    setMemberModalMode("edit");
  }

  async function handleViewMemberDetails(member) {
    setMemberMsg("");
    setViewedMember(member);
    setViewedMemberDepts([]);
    try {
      const [detail, depts] = await Promise.all([
        apiFetch(`/api/members/${member.id}`).catch(() => member),
        apiFetch(`/api/members/${member.id}/departments`).catch(() => []),
      ]);
      const merged = { ...(member || {}), ...(detail || {}) };
      if (!merged.qr_payload && merged.id && merged.qr_token) {
        merged.qr_payload = `VY-MEM:${merged.id}:${merged.qr_token}`;
      }
      setViewedMember(merged);
      setViewedMemberDepts(Array.isArray(depts) ? depts : []);
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleGenerateInviteLink(member) {
    if (!member?.id) return;
    setMemberMsg("");
    try {
      const res = await apiFetch(`/api/members/${member.id}/invite`, {
        method: "POST",
      });
      const inviteLink = res?.invite_url || "";
      const fullName =
        `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
      if (inviteLink) {
        setMemberInviteLinks((prev) => ({ ...prev, [String(member.id)]: inviteLink }));
        setLatestCreatedInvite({ memberName: fullName, inviteUrl: inviteLink });
        if (viewedMember && String(viewedMember.id) === String(member.id)) {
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

  function openMarkInactiveModal(member) {
    setInactiveTargetMember(member);
    setInactiveReasonInput(member.inactive_reason || inactiveReasons[String(member.id)] || "");
    setInactiveError("");
  }

  async function handleConfirmMarkInactive(e) {
    e.preventDefault();
    if (!inactiveTargetMember) return;
    const reason = inactiveReasonInput.trim();
    if (!reason) {
      setInactiveError("Please provide a reason for marking this member as inactive.");
      return;
    }
    setInactiveError("");
    setMemberMsg("");
    try {
      const updated = await apiFetch(`/api/members/${inactiveTargetMember.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          membership_status: "inactive",
          inactive_reason: reason,
        }),
      });
      const memberIdStr = String(inactiveTargetMember.id);
      setInactiveReasons((prev) => ({ ...prev, [memberIdStr]: reason }));
      if (viewedMember && String(viewedMember.id) === memberIdStr) {
        setViewedMember({
          ...(updated || inactiveTargetMember),
          membership_status: "inactive",
          inactive_reason: reason,
        });
      }
      setMemberMsg(
        `Marked ${inactiveTargetMember.first_name} ${inactiveTargetMember.last_name} as inactive (${reason}).`
      );
      setInactiveTargetMember(null);
      setInactiveReasonInput("");
      await loadMembers();
    } catch (err) {
      setInactiveError(err.message);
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

    const payload = {
      branch_id: targetBranchId,
      user_id: isDependentChild ? null : memberForm.user_id || null,
      family_id: memberForm.family_id || null,
      family_role: normalizedFamilyRole,
      first_name: memberForm.first_name.trim(),
      last_name: memberForm.last_name.trim(),
      phone: memberForm.phone.trim(),
      email: memberForm.email.trim() || null,
      gender: memberForm.gender.trim() || null,
      date_of_birth: memberForm.date_of_birth || null,
      address: memberForm.address.trim() || null,
      membership_status: memberForm.membership_status || "active",
      ...(memberForm.membership_status === "inactive" && memberForm.inactive_reason.trim()
        ? { inactive_reason: memberForm.inactive_reason.trim() }
        : {}),
    };
    try {
      if (memberModalMode === "edit" && editingMemberId) {
        const updated = await apiFetch(`/api/members/${editingMemberId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (memberForm.membership_status === "inactive" && memberForm.inactive_reason.trim()) {
          setInactiveReasons((prev) => ({
            ...prev,
            [String(editingMemberId)]: memberForm.inactive_reason.trim(),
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
        const fullName =
          `${created?.first_name || payload.first_name} ${created?.last_name || payload.last_name}`.trim();
        if (created?.id && inviteLink) {
          setMemberInviteLinks((prev) => ({ ...prev, [String(created.id)]: inviteLink }));
          setLatestCreatedInvite({
            memberName: fullName,
            inviteUrl: inviteLink,
          });
          setMemberMsg(`Member "${fullName}" created. Login invite link ready below.`);
        } else if (isDependentChild) {
          setMemberMsg(
            `Dependent member "${fullName}" created without a login account.`
          );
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
    try {
      await apiFetch("/api/department-finance/contributions", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setDeptMsg("Department project contribution recorded.");
      await loadDepartmentsAndWorkspace(
        payload.department_id || workspaceDeptId,
        Boolean(workspaceDeptId)
      );
    } catch (err) {
      setDeptMsg(err.message);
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
        isGuest
          ? `Guest "${body.guest_name}" attendance recorded.`
          : "Manual attendance recorded."
      );
      await loadEventsAndAttendance(selectedEventId);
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
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  async function handleScanMemberQr(e) {
    e.preventDefault();
    if (!selectedEventId || !memberQrPayloadInput.trim()) return;
    await submitScannedQrPayload(memberQrPayloadInput.trim());
  }

  async function handleCreateWelfareReport(e) {
    e.preventDefault();
    setWelfareMsg("");
    const targetBranch =
      (isBranchScopedUser && scopedBranchId) || welfareBranchId || getDefaultBranchForCreate();
    try {
      await apiFetch("/api/welfare/reports", {
        method: "POST",
        body: JSON.stringify({
          branch_id: targetBranch,
          department_id: welfareDeptId || null,
          member_id: welfareMemberId || null,
          summary: welfareSummary.trim(),
          category: welfareCategory,
          wellbeing_status: wellbeingStatus,
          details: welfareDetails.trim() || null,
        }),
      });
      setWelfareSummary("");
      setWelfareDetails("");
      setWelfareModalOpen(false);
      setWelfareMsg("Welfare report submitted.");
      await loadWelfare(effectiveSelectedBranchId);
    } catch (err) {
      setWelfareMsg(err.message);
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
      }
      setBranchSettingsMsg("Organization settings saved.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  async function fetchCategoriesWithFallback() {
    const primary = await apiFetch("/api/contribution-categories").catch(() => null);
    if (Array.isArray(primary)) return primary;
    const fallback = await apiFetch("/api/categories").catch(() => []);
    return Array.isArray(fallback) ? fallback : [];
  }

  async function loadContributionsData(overrides = {}) {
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
  }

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

  async function handleToggleCategoryMemberVisibility(cat) {
    if (!cat?.id) return;
    setContribMsg("");
    const currentVisible = cat.show_on_member_dashboard !== false;
    const nextVisible = !currentVisible;
    const bodyPayload = JSON.stringify({
      show_on_member_dashboard: nextVisible,
    });

    try {
      try {
        await apiFetch(`/api/contribution-categories/${cat.id}`, {
          method: "PATCH",
          body: bodyPayload,
        });
      } catch (primaryErr) {
        if (
          String(primaryErr.message).includes("404") ||
          String(primaryErr.message).toLowerCase().includes("not found")
        ) {
          await apiFetch(`/api/categories/${cat.id}`, {
            method: "PATCH",
            body: bodyPayload,
          });
        } else {
          throw primaryErr;
        }
      }

      setContribMsg(
        `"${cat.name}" is now ${nextVisible ? "shown to" : "hidden from"} members.`
      );
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function loadFinanceData(
    branchOverride = undefined,
    statusOverride = undefined,
    rangeOverride = undefined
  ) {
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

    const [sumData, expRows] = await Promise.all([
      apiFetch(`/api/expenses/summary${sumQs}`).catch(() => null),
      apiFetch(`/api/expenses${listQs}`).catch(() => []),
    ]);
    setFinanceSummary(sumData);
    setExpenses(Array.isArray(expRows) ? expRows : []);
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
    if (!member?.id) return;
    const mId = String(member.id);
    setViewedMember(null);
    setContribMemberFilter(mId);
    setContribCategoryFilter("");
    setActiveTab("contributions");
    await loadContributionsData({ memberId: mId, categoryId: "" });
  }

  async function loadOverviewData(branchIdOverride = undefined) {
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

    const [
      sumData,
      finSumData,
      mySumData,
      deptRows,
      memRows,
      contribRows,
      postsData,
      catList,
    ] = await Promise.all([
      canViewAllContributions
        ? apiFetch(`/api/reports/contributions-summary${summaryQs}`).catch(() => null)
        : Promise.resolve(null),
      canViewFinance
        ? apiFetch(`/api/expenses/summary${summaryQs}`).catch(() => null)
        : Promise.resolve(null),
      apiFetch("/api/me/summary").catch(() => null),
      apiFetch("/api/departments").catch(() => []),
      hasPermission("members.view")
        ? apiFetch(`/api/members${summaryQs}`).catch(() => [])
        : Promise.resolve([]),
      canViewAllContributions
        ? apiFetch(`/api/contributions${summaryQs}`).catch(() => [])
        : apiFetch("/api/me/contributions").catch(() => []),
      apiFetch("/api/announcements?category=all").catch(() => []),
      fetchCategoriesWithFallback(),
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
    const userId = me?.id || me?.user_id || jwtClaims.sub || jwtClaims.user_id;
    await detectDepartmentAccess(deptList, userId, roleName);
  }

  async function applyDashboardBranchFilter(nextBranchId) {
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

  async function loadReportsAndAudits(branchIdOverride = undefined, typeOverride = undefined) {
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
  }

  async function loadUsers() {
    if (!token || !canManageRoles) return;
    const rows = await apiFetch("/api/users").catch(() => []);
    const list = Array.isArray(rows) ? rows : [];
    setUsers(list);
    if (list.length > 0) {
      const target = list.find((u) => String(u.id) === String(selectedUserId)) || list[0];
      setSelectedUserId(String(target.id));
      setSelectedUserRoleId(String(target.role_id || (roles[0]?.id ?? "")));
    }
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
        await loadSessionAndData();
      }
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }

  async function loadSessionAndData() {
    if (!token) return;
    try {
      const profile = await apiFetch("/api/auth/me");
      setMe(profile);

      const resolvedRole = (profile?.role_name || profile?.role || "")
        .toString()
        .trim()
        .toLowerCase();

      const resolvedScopedBranch = !CHURCH_WIDE_ROLES.has(resolvedRole)
        ? String(profile?.branch_id || myProfile?.branch_id || jwtClaims.branch_id || "").trim()
        : "";

      const [rolesData, branchesData, churchData, deptData, postsData, memberSelf, mySumData] =
        await Promise.all([
          apiFetch("/api/roles").catch(() => []),
          apiFetch("/api/branches").catch(() => []),
          apiFetch("/api/church").catch(() => null),
          apiFetch("/api/departments").catch(() => []),
          apiFetch(`/api/announcements?category=${encodeURIComponent(categoryFilter)}`).catch(
            () => []
          ),
          apiFetch("/api/me/member").catch(() => null),
          apiFetch("/api/me/summary").catch(() => null),
        ]);

      const branchList = Array.isArray(branchesData) ? branchesData : [];
      const deptList = Array.isArray(deptData) ? deptData : [];
      const roleList = Array.isArray(rolesData) ? rolesData : [];
      setRoles(roleList);
      setBranches(branchList);
      setDepartments(deptList);
      setAnnouncements(Array.isArray(postsData) ? postsData : []);
      if (mySumData) setMemberPortalSummary(mySumData);
      if (memberSelf) {
        if (!memberSelf.qr_payload && memberSelf.id && memberSelf.qr_token) {
          memberSelf.qr_payload = `VY-MEM:${memberSelf.id}:${memberSelf.qr_token}`;
        }
        setMyProfile(memberSelf);
      }

      const userId = profile?.id || profile?.user_id || jwtClaims.sub || jwtClaims.user_id;
      await detectDepartmentAccess(deptList, userId, resolvedRole);

      if (churchData) {
        setChurch(churchData);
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
      setAuthError(err.message);
    }
  }

  useEffect(() => {
    loadSessionAndData();
  }, [token, categoryFilter]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    async function runTabLoad() {
      setIsTabLoading(true);
      try {
        const activeBr = isBranchScopedUser
          ? scopedBranchId
          : canSwitchDashboardBranches
          ? overviewBranchFilter
          : "";
        if (activeTab === "my_profile") await loadMyProfile();
        else if (activeTab === "members") {
          await loadMembers(activeBr);
          if (canManageRoles || isGlobalAdmin) await loadUsers();
        } else if (activeTab === "departments") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
        } else if (activeTab === "events") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadEventsAndAttendance(null, activeBr);
        } else if (activeTab === "welfare") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadWelfare(activeBr);
        } else if (activeTab === "branches") {
          await loadBranchesAndChurch();
        } else if (activeTab === "contributions" || activeTab === "my_contributions") {
          if (hasPermission("members.view")) await loadMembers(activeBr);
          await loadContributionsData();
        } else if (activeTab === "finance" || activeTab === "expenses") {
          await loadDepartmentsAndWorkspace(null, false, activeBr);
          await loadFinanceData(activeBr, financeStatusFilter);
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
    activeTab,
    me,
    memberBranchFilter,
    memberStatusFilter,
    reportType,
    overviewBranchFilter,
  ]);

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
    setSessionNotice("");
    setTwoFactorChallengeToken("");
    setLoginTwoFactorCode("");
    setIsLoggingIn(true);
    try {
      const data = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Login failed");
        return d;
      });
      if (data?.requires_2fa && data?.challenge_token) {
        setTwoFactorChallengeToken(data.challenge_token);
        return;
      }
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleVerifyLoginTwoFactor(e) {
    e.preventDefault();
    if (!twoFactorChallengeToken) return;
    setAuthError("");
    setIsLoggingIn(true);
    try {
      const data = await fetch(`${API_BASE}/api/auth/2fa/login-verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challenge_token: twoFactorChallengeToken,
          code: loginTwoFactorCode.trim(),
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Two-factor verification failed");
        return d;
      });
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleChurchSignup(e) {
    e.preventDefault();
    setAuthError("");
    setSessionNotice("");
    try {
      const payload = {
        church_name: signupForm.church_name.trim(),
        main_branch_name: signupForm.main_branch_name.trim() || "Main Branch",
        branch_address: signupForm.branch_address.trim() || null,
        branch_phone: signupForm.branch_phone.trim() || null,
        admin_full_name: signupForm.admin_full_name.trim(),
        admin_email: signupForm.admin_email.trim() || null,
        admin_phone: signupForm.admin_phone.trim() || null,
        password: signupForm.password,
      };
      const data = await fetch(`${API_BASE}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Church signup failed");
        return d;
      });
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleRequestPasswordReset(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");
    try {
      const data = await fetch(`${API_BASE}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Could not request password reset");
        return d;
      });
      if (data.reset_token) {
        setResetTokenInput(data.reset_token);
      }
      setForgotMsg(
        data.message ||
          "If an active account matches that email or phone, a reset token has been generated."
      );
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: resetTokenInput.trim(),
          new_password: resetNewPassword,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || "Password reset failed");
      }
      setResetTokenInput("");
      setResetNewPassword("");
      setForgotIdentifier("");
      setAuthMode("login");
      setAuthError("");
      setForgotMsg("");
      setMemberMsg("Password reset complete. You can now sign in with your new password.");
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleSecurityChangePassword({ current_password, new_password }) {
    await apiFetch("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({
        current_password,
        new_password,
      }),
    });
    setMe((prev) => (prev ? { ...prev, must_change_password: false } : prev));
  }

  async function handleStartTotpSetup() {
    return apiFetch("/api/auth/2fa/setup", {
      method: "POST",
    });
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
    if (!member) return;
    const qrPayload =
      member.qr_payload || (member.qr_token ? `VY-MEM:${member.id}:${member.qr_token}` : "");
    if (!qrPayload) {
      setMemberMsg("No QR pass payload available for this member.");
      return;
    }

    const fullName = `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
    const printWin = window.open("", "_blank", "width=460,height=340");
    if (!printWin) {
      setMemberMsg("Pop-up blocked. Allow pop-ups to print the member QR pass.");
      return;
    }

    printWin.document.write(
      renderCr80LandscapePrintDocument({
        title: `Member QR Pass - ${fullName}`,
        cardsHtml: buildQrPassCardHtml(member, { bulk: false }),
      })
    );
    printWin.document.close();
  }

  function handleBulkPrintMemberPasses(targetMembers = members) {
    const printableMembers = (Array.isArray(targetMembers) ? targetMembers : []).filter(
      (m) => m && (m.qr_payload || (m.id && m.qr_token))
    );
    if (printableMembers.length === 0) {
      setMemberMsg("No members with QR passes available to print.");
      return;
    }

    const cardsHtml = printableMembers
      .map((m) => buildQrPassCardHtml(m, { bulk: true }))
      .join("");

    const printWin = window.open("", "_blank", "width=520,height=420");
    if (!printWin) {
      setMemberMsg("Pop-up blocked. Allow pop-ups to bulk print member QR passes.");
      return;
    }

    printWin.document.write(
      renderCr80LandscapePrintDocument({
        title: `Bulk Member QR Passes (${printableMembers.length})`,
        cardsHtml,
      })
    );
    printWin.document.close();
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
    setMemberMsg("");
    setViewedMember(null);
    setEditingMemberId(member.id);
    setMemberForm({
      branch_id:
        (isBranchScopedUser && scopedBranchId) ||
        (member.branch_id ? String(member.branch_id) : ""),
      user_id: member.user_id ? String(member.user_id) : "",
      family_id: member.family_id ? String(member.family_id) : "",
      family_role: member.family_role || "",
      first_name: member.first_name || "",
      last_name: member.last_name || "",
      phone: member.phone || "",
      email: member.email || "",
      gender: member.gender || "",
      date_of_birth: member.date_of_birth ? String(member.date_of_birth).slice(0, 10) : "",
      address: member.address || "",
      membership_status: member.membership_status || "active",
      inactive_reason: member.inactive_reason || inactiveReasons[String(member.id)] || "",
    });
    setMemberModalMode("edit");
  }

  async function handleViewMemberDetails(member) {
    setMemberMsg("");
    setViewedMember(member);
    setViewedMemberDepts([]);
    try {
      const [detail, depts] = await Promise.all([
        apiFetch(`/api/members/${member.id}`).catch(() => member),
        apiFetch(`/api/members/${member.id}/departments`).catch(() => []),
      ]);
      const merged = { ...(member || {}), ...(detail || {}) };
      if (!merged.qr_payload && merged.id && merged.qr_token) {
        merged.qr_payload = `VY-MEM:${merged.id}:${merged.qr_token}`;
      }
      setViewedMember(merged);
      setViewedMemberDepts(Array.isArray(depts) ? depts : []);
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleGenerateInviteLink(member) {
    if (!member?.id) return;
    setMemberMsg("");
    try {
      const res = await apiFetch(`/api/members/${member.id}/invite`, {
        method: "POST",
      });
      const inviteLink = res?.invite_url || "";
      const fullName =
        `${member.first_name || ""} ${member.last_name || ""}`.trim() || "Member";
      if (inviteLink) {
        setMemberInviteLinks((prev) => ({ ...prev, [String(member.id)]: inviteLink }));
        setLatestCreatedInvite({ memberName: fullName, inviteUrl: inviteLink });
        if (viewedMember && String(viewedMember.id) === String(member.id)) {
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

  function openMarkInactiveModal(member) {
    setInactiveTargetMember(member);
    setInactiveReasonInput(member.inactive_reason || inactiveReasons[String(member.id)] || "");
    setInactiveError("");
  }

  async function handleConfirmMarkInactive(e) {
    e.preventDefault();
    if (!inactiveTargetMember) return;
    const reason = inactiveReasonInput.trim();
    if (!reason) {
      setInactiveError("Please provide a reason for marking this member as inactive.");
      return;
    }
    setInactiveError("");
    setMemberMsg("");
    try {
      const updated = await apiFetch(`/api/members/${inactiveTargetMember.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          membership_status: "inactive",
          inactive_reason: reason,
        }),
      });
      const memberIdStr = String(inactiveTargetMember.id);
      setInactiveReasons((prev) => ({ ...prev, [memberIdStr]: reason }));
      if (viewedMember && String(viewedMember.id) === memberIdStr) {
        setViewedMember({
          ...(updated || inactiveTargetMember),
          membership_status: "inactive",
          inactive_reason: reason,
        });
      }
      setMemberMsg(
        `Marked ${inactiveTargetMember.first_name} ${inactiveTargetMember.last_name} as inactive (${reason}).`
      );
      setInactiveTargetMember(null);
      setInactiveReasonInput("");
      await loadMembers();
    } catch (err) {
      setInactiveError(err.message);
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

    const payload = {
      branch_id: targetBranchId,
      user_id: isDependentChild ? null : memberForm.user_id || null,
      family_id: memberForm.family_id || null,
      family_role: normalizedFamilyRole,
      first_name: memberForm.first_name.trim(),
      last_name: memberForm.last_name.trim(),
      phone: memberForm.phone.trim(),
      email: memberForm.email.trim() || null,
      gender: memberForm.gender.trim() || null,
      date_of_birth: memberForm.date_of_birth || null,
      address: memberForm.address.trim() || null,
      membership_status: memberForm.membership_status || "active",
      ...(memberForm.membership_status === "inactive" && memberForm.inactive_reason.trim()
        ? { inactive_reason: memberForm.inactive_reason.trim() }
        : {}),
    };
    try {
      if (memberModalMode === "edit" && editingMemberId) {
        const updated = await apiFetch(`/api/members/${editingMemberId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (memberForm.membership_status === "inactive" && memberForm.inactive_reason.trim()) {
          setInactiveReasons((prev) => ({
            ...prev,
            [String(editingMemberId)]: memberForm.inactive_reason.trim(),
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
        const fullName =
          `${created?.first_name || payload.first_name} ${created?.last_name || payload.last_name}`.trim();
        if (created?.id && inviteLink) {
          setMemberInviteLinks((prev) => ({ ...prev, [String(created.id)]: inviteLink }));
          setLatestCreatedInvite({
            memberName: fullName,
            inviteUrl: inviteLink,
          });
          setMemberMsg(`Member "${fullName}" created. Login invite link ready below.`);
        } else if (isDependentChild) {
          setMemberMsg(
            `Dependent member "${fullName}" created without a login account.`
          );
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
    try {
      await apiFetch("/api/department-finance/contributions", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setDeptMsg("Department project contribution recorded.");
      await loadDepartmentsAndWorkspace(
        payload.department_id || workspaceDeptId,
        Boolean(workspaceDeptId)
      );
    } catch (err) {
      setDeptMsg(err.message);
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
        isGuest
          ? `Guest "${body.guest_name}" attendance recorded.`
          : "Manual attendance recorded."
      );
      await loadEventsAndAttendance(selectedEventId);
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
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  async function handleScanMemberQr(e) {
    e.preventDefault();
    if (!selectedEventId || !memberQrPayloadInput.trim()) return;
    await submitScannedQrPayload(memberQrPayloadInput.trim());
  }

  async function handleCreateWelfareReport(e) {
    e.preventDefault();
    setWelfareMsg("");
    const targetBranch =
      (isBranchScopedUser && scopedBranchId) || welfareBranchId || getDefaultBranchForCreate();
    try {
      await apiFetch("/api/welfare/reports", {
        method: "POST",
        body: JSON.stringify({
          branch_id: targetBranch,
          department_id: welfareDeptId || null,
          member_id: welfareMemberId || null,
          summary: welfareSummary.trim(),
          category: welfareCategory,
          wellbeing_status: wellbeingStatus,
          details: welfareDetails.trim() || null,
        }),
      });
      setWelfareSummary("");
      setWelfareDetails("");
      setWelfareModalOpen(false);
      setWelfareMsg("Welfare report submitted.");
      await loadWelfare(effectiveSelectedBranchId);
    } catch (err) {
      setWelfareMsg(err.message);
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
      }
      setBranchSettingsMsg("Organization settings saved.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  async function fetchCategoriesWithFallback() {
    const primary = await apiFetch("/api/contribution-categories").catch(() => null);
    if (Array.isArray(primary)) return primary;
    const fallback = await apiFetch("/api/categories").catch(() => []);
    return Array.isArray(fallback) ? fallback : [];
  }

  async function loadContributionsData(overrides = {}) {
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
  }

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
        (matchedMember
          ? `${matchedMember.first_name} ${matchedMember.last_name}`.trim()
          : null)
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
          (myProfile ? `${myProfile.first_name} ${myProfile.last_name}`.trim() : "Member"),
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

  async function handleDownloadCsv(path, filename) {
    setReportMsg("");
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setReportMsg(err.message);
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
    setEditingPostId(null);
    setPostBranchId(
      (isBranchScopedUser && scopedBranchId) || cleanBranchId || ""
    );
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
    const effectiveDeptId = UUID_REGEX.test(rawDept) ? rawDept : null;
    const rawBranch =
      (isBranchScopedUser && scopedBranchId) || normalizeIdArg(postBranchId);
    const targetBranch = UUID_REGEX.test(rawBranch) ? rawBranch : null;
    const payload = {
      branch_id: targetBranch,
      department_id: effectiveDeptId,
      category: postCategory,
      title: postTitle,
      scripture_reference: scriptureRef || null,
      scripture_text: scriptureText || null,
      flier_url: flierUrl || null,
      body: postBody,
    };
    try {
      if (editingPostId) {
        await apiFetch(`/api/announcements/${editingPostId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setFeedMsg("Announcement updated.");
      } else {
        await apiFetch("/api/announcements", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setFeedMsg("Announcement published.");
      }
      closePostModal();
      await loadSessionAndData();
      if (effectiveDeptId && workspaceDeptId) {
        setDeptMsg("Department announcement published.");
        await loadDepartmentsAndWorkspace(String(effectiveDeptId), true);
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

  const navItems = useMemo(() => {
    const items = [
      { key: "overview", label: "Dashboard Overview", allowed: hasPermission("dashboard.view") },
      { key: "my_profile", label: "My Profile & QR Pass", allowed: true },
      { key: "members", label: "Members & Directory", allowed: hasPermission("members.view") },
      { key: "announcements", label: "Newsletter & Announcements", allowed: true },
      { key: "departments", label: "Departments & Projects", allowed: canViewDepartments },
      {
        key: "events",
        label: isStaffCheckInOperator ? "Events & Attendance" : "Events",
        allowed: true,
      },
      { key: "welfare", label: "Welfare", allowed: hasPermission("welfare.view") },
      {
        key: "my_contributions",
        label: memberPortalSummary?.dashboard_label || "My Contributions",
        allowed:
          (!canViewAllContributions || roleName === "member") &&
          memberPortalSummary?.dashboard_label !== null,
      },
      {
        key: "finance",
        label: "Finance",
        allowed: canViewFinance,
      },
      {
        key: "reports",
        label: "Reports & Audits",
        allowed: hasPermission("reports.view") || hasPermission("audit.view"),
      },
      { key: "branches", label: "Branches & Settings", allowed: canManageBranchesAndChurch },
      { key: "roles", label: "Roles & Permissions", allowed: canManageRoles },
      { key: "security", label: "Security", allowed: true },
    ];
    return items.filter((item) => item.allowed);
  }, [
    permissions,
    canViewDepartments,
    isStaffCheckInOperator,
    canViewAllContributions,
    canViewFinance,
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

  // Member Self-Signup View via Membership Link (?join_church=...)
  if (memberJoinParams && !token) {
    const joinHeaderTitle = memberJoinParams.churchName || "The VineYard";
    return (
      <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${VINEYARD_BG_URL})` }}
        />
        <div className="absolute inset-0 bg-emerald-950/50" />

        <div className="relative z-10 w-full max-w-lg bg-white/95 backdrop-blur-sm rounded-2xl border border-emerald-100 shadow-xl p-6 space-y-5">
          <div className="border-b border-emerald-100 pb-4 text-center relative">
            <h1 className="text-3xl font-extrabold tracking-tight text-emerald-950">
              {joinHeaderTitle}
            </h1>
            <p className="text-sm font-medium text-emerald-700 mt-1">Member Registration</p>
            <a
              href={`${window.location.origin}${window.location.pathname}`}
              className="text-xs text-emerald-700 underline inline-block mt-1"
            >
              Sign In
            </a>
          </div>

          {memberSignupError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {memberSignupError}
            </div>
          )}

          {memberSignupResult ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3 text-sm">
              <div className="font-semibold text-emerald-950">
                Welcome, {memberSignupResult.full_name}!
              </div>
              <p className="text-xs text-emerald-800">{memberSignupResult.message}</p>
              <div className="p-2.5 rounded-lg bg-white border border-emerald-200 break-all text-xs">
                <a
                  href={memberSignupResult.invite_url}
                  className="font-medium text-emerald-700 underline"
                >
                  {memberSignupResult.invite_url}
                </a>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <a
                  href={memberSignupResult.invite_url}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  Set Password & Open Profile
                </a>
                <button
                  type="button"
                  onClick={() => setMemberSignupResult(null)}
                  className="text-xs text-emerald-700 underline"
                >
                  Register Another Member
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleMemberSelfSignup} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-950">First Name</label>
                  <input
                    type="text"
                    required
                    value={memberSignupForm.first_name}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, first_name: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-950">Last Name</label>
                  <input
                    type="text"
                    required
                    value={memberSignupForm.last_name}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, last_name: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-950">Phone Number</label>
                  <input
                    type="text"
                    required
                    value={memberSignupForm.phone}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, phone: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-950">
                    Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={memberSignupForm.email}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, email: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-950">
                    Gender (Optional)
                  </label>
                  <select
                    value={memberSignupForm.gender}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, gender: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Select gender</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-950">
                    Date of Birth (Optional)
                  </label>
                  <input
                    type="date"
                    value={memberSignupForm.date_of_birth}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, date_of_birth: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-emerald-950">
                  Residential Address (Optional)
                </label>
                <input
                  type="text"
                  value={memberSignupForm.address}
                  onChange={(e) =>
                    setMemberSignupForm((p) => ({ ...p, address: e.target.value }))
                  }
                  placeholder="Street, suburb, city"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-emerald-700"
              >
                Complete Member Signup
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  // Provisioned Usher Gate Check-In View
  if (usherParams) {
    return (
      <div className="min-h-screen bg-emerald-50/40 text-emerald-950 p-4 flex items-center justify-center">
        <div className="w-full max-w-lg bg-white rounded-2xl border border-emerald-100 shadow-sm p-6 space-y-5">
          <div className="border-b border-emerald-100 pb-3 flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-semibold uppercase text-emerald-700">
                {usherEventInfo?.church_name || "The VineYard"} • Usher Check-In
              </span>
              <h1 className="text-xl font-bold text-emerald-950 mt-0.5">
                {usherEventInfo?.title || "Event Gate Check-In"}
              </h1>
              {usherEventInfo && (
                <p className="text-xs text-emerald-800 mt-0.5">
                  {usherEventInfo.event_date}
                  {usherEventInfo.department_name ? ` • ${usherEventInfo.department_name}` : ""} •{" "}
                  <span className="font-semibold">{usherEventInfo.attendance_count ?? 0}</span>{" "}
                  checked in
                </p>
              )}
            </div>
            <a
              href={`${window.location.origin}${window.location.pathname}`}
              className="text-xs text-emerald-700 underline shrink-0"
            >
              Portal Login
            </a>
          </div>

          {usherError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {usherError}
            </div>
          )}

          {usherMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-medium">
              {usherMsg}
            </div>
          )}

          {!usherError && (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-emerald-800">Status:</label>
                  <select
                    value={usherStatus}
                    onChange={(e) => setUsherStatus(e.target.value)}
                    className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                  >
                    <option value="present">Present</option>
                    <option value="late">Late</option>
                    <option value="excused">Excused</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setUsherCameraOpen((v) => !v)}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  {usherCameraOpen ? "Camera Active" : "Open Camera"}
                </button>
              </div>

              <CameraQrScanner
                active={usherCameraOpen}
                onDetected={submitUsherQrPayload}
                onStop={() => setUsherCameraOpen(false)}
              />

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitUsherQrPayload(usherQrInput);
                }}
                className="flex gap-2 pt-1"
              >
                <input
                  type="text"
                  value={usherQrInput}
                  onChange={(e) => setUsherQrInput(e.target.value)}
                  placeholder="Scan with camera or hardware scanner..."
                  className="flex-1 border border-emerald-200 rounded-lg px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 shrink-0"
                >
                  Check In
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  // Member Invite Set-Password View (?token=... or /set-password?token=...)
  if (!token && inviteToken) {
    return (
      <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${VINEYARD_BG_URL})` }}
        />
        <div className="absolute inset-0 bg-emerald-950/45" />

        <div className="relative z-10 w-full max-w-md bg-white/95 backdrop-blur-sm rounded-2xl border border-emerald-100 shadow-xl p-6 space-y-5">
          <div className="border-b border-emerald-100 pb-4 text-center">
            <h1 className="text-3xl font-extrabold tracking-tight text-emerald-950">
              The VineYard
            </h1>
            <p className="text-sm font-medium text-emerald-700 mt-1">
              Set Your Member Password
            </p>
          </div>

          {inviteError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {inviteError}
            </div>
          )}

          <form onSubmit={handleAcceptInvite} className="space-y-4">
            <p className="text-xs text-emerald-800">
              Create a password to activate your member account and access your profile, QR pass, and contributions.
            </p>
            <div>
              <label className="block text-sm font-medium text-emerald-950">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={invitePassword}
                onChange={(e) => setInvitePassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-emerald-950">
                Confirm New Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={inviteConfirmPassword}
                onChange={(e) => setInviteConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="submit"
              disabled={inviteSubmitting}
              className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
            >
              {inviteSubmitting ? "Setting Password..." : "Set Password & Continue"}
            </button>
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setInviteToken("");
                  setInvitePassword("");
                  setInviteConfirmPassword("");
                  setInviteError("");
                }}
                className="text-xs font-medium text-emerald-700 underline"
              >
                Go to Sign In instead
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Sign-In / Church Signup / Forgot Password View with Biblical Vineyard Background
  if (!token) {
    return (
      <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${VINEYARD_BG_URL})` }}
        />
        <div className="absolute inset-0 bg-emerald-950/45" />

        <div className="relative z-10 w-full max-w-md bg-white/95 backdrop-blur-sm rounded-2xl border border-emerald-100 shadow-xl p-6 space-y-5">
          <div className="border-b border-emerald-100 pb-4 text-center">
            <h1 className="text-3xl font-extrabold tracking-tight text-emerald-950">
              The VineYard
            </h1>
            <p className="text-sm font-medium text-emerald-700 mt-1">
              {twoFactorChallengeToken
                ? "Two-Factor Verification"
                : authMode === "signup"
                ? "Create Church Account"
                : authMode === "forgot"
                ? "Reset Password"
                : "Sign In"}
            </p>
          </div>

          {sessionNotice && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
              {sessionNotice}
            </div>
          )}
          {memberMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
              {memberMsg}
            </div>
          )}
          {authError && <p className="text-sm text-rose-600">{authError}</p>}

          {twoFactorChallengeToken ? (
            <form onSubmit={handleVerifyLoginTwoFactor} className="space-y-4">
              <p className="text-xs text-emerald-800">
                Enter the 6-digit code from your authenticator app or a recovery code to finish signing in.
              </p>
              <div>
                <label className="block text-sm font-medium text-emerald-950">
                  Authenticator / Recovery Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={loginTwoFactorCode}
                  onChange={(e) => setLoginTwoFactorCode(e.target.value)}
                  placeholder="123456"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {isLoggingIn && <SpinnerIcon />}
                <span>{isLoggingIn ? "Verifying..." : "Verify & Sign In"}</span>
              </button>
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorChallengeToken("");
                    setLoginTwoFactorCode("");
                    setAuthError("");
                  }}
                  className="text-xs font-medium text-emerald-700 underline"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          ) : (
            authMode === "login" && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-emerald-950">
                    Email or Phone
                  </label>
                  <input
                    type="text"
                    required
                    disabled={isLoggingIn}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500 disabled:bg-emerald-50/50"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-sm font-medium text-emerald-950">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode("forgot");
                        setAuthError("");
                        setSessionNotice("");
                        setForgotMsg("");
                        setForgotIdentifier(identifier);
                      }}
                      className="text-xs font-medium text-emerald-700 hover:underline"
                    >
                      Forgot Password?
                    </button>
                  </div>
                  <input
                    type="password"
                    required
                    disabled={isLoggingIn}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500 disabled:bg-emerald-50/50"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {isLoggingIn && <SpinnerIcon />}
                  <span>{isLoggingIn ? "Signing in..." : "Sign In"}</span>
                </button>

                <p className="text-center text-xs text-emerald-900 pt-1">
                  Don&apos;t have an account yet?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("signup");
                      setAuthError("");
                      setSessionNotice("");
                    }}
                    className="font-semibold text-emerald-700 underline hover:text-emerald-800"
                  >
                    Sign up instead
                  </button>
                </p>
              </form>
            )
          )}

          {!twoFactorChallengeToken && authMode === "forgot" && (
            <div className="space-y-4">
              <form onSubmit={handleRequestPasswordReset} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-950">
                    Account Email or Phone
                  </label>
                  <input
                    type="text"
                    required
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder="Enter your email or phone number"
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full bg-emerald-700 text-white rounded-lg py-2 text-xs font-medium hover:bg-emerald-800"
                >
                  Request Reset Token
                </button>
              </form>

              {forgotMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                  {forgotMsg}
                </div>
              )}

              <form
                onSubmit={handleResetPassword}
                className="space-y-3 pt-3 border-t border-emerald-100"
              >
                <div>
                  <label className="block text-xs font-medium text-emerald-950">Reset Token</label>
                  <input
                    type="text"
                    required
                    value={resetTokenInput}
                    onChange={(e) => setResetTokenInput(e.target.value)}
                    placeholder="Paste reset token"
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-950">New Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("login");
                      setAuthError("");
                    }}
                    className="text-xs text-emerald-700 underline"
                  >
                    Back to Sign In
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    Reset Password
                  </button>
                </div>
              </form>
            </div>
          )}

          {!twoFactorChallengeToken && authMode === "signup" && (
            <form onSubmit={handleChurchSignup} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-950">Church Name</label>
                  <input
                    type="text"
                    required
                    value={signupForm.church_name}
                    onChange={(e) =>
                      setSignupForm((p) => ({ ...p, church_name: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-950">
                    Main Branch Name
                  </label>
                  <input
                    type="text"
                    required
                    value={signupForm.main_branch_name}
                    onChange={(e) =>
                      setSignupForm((p) => ({ ...p, main_branch_name: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-950">
                  Admin Full Name
                </label>
                <input
                  type="text"
                  required
                  value={signupForm.admin_full_name}
                  onChange={(e) =>
                    setSignupForm((p) => ({ ...p, admin_full_name: e.target.value }))
                  }
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-950">Admin Email</label>
                  <input
                    type="email"
                    value={signupForm.admin_email}
                    onChange={(e) =>
                      setSignupForm((p) => ({ ...p, admin_email: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-950">Admin Phone</label>
                  <input
                    type="text"
                    value={signupForm.admin_phone}
                    onChange={(e) =>
                      setSignupForm((p) => ({ ...p, admin_phone: e.target.value }))
                    }
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-950">Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={signupForm.password}
                  onChange={(e) => setSignupForm((p) => ({ ...p, password: e.target.value }))}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>
              <button
                type="submit"
                className="w-full bg-emerald-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-emerald-700"
              >
                Register Church & Admin
              </button>
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("login");
                    setAuthError("");
                  }}
                  className="text-xs font-medium text-emerald-700 underline"
                >
                  Already have an account? Sign in
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-emerald-50/30 text-emerald-950">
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
            border: 1px solid #064e3b !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* Top Bar */}
      <header className="no-print bg-white border-b border-emerald-100 px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            aria-label="Toggle navigation menu"
            onClick={() => setDrawerOpen((v) => !v)}
            className="p-2 rounded-lg border border-emerald-200 text-emerald-800 hover:bg-emerald-50 shrink-0"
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
          <span className="font-semibold text-sm sm:text-base text-emerald-950 truncate">
            {appBarTitle}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canSwitchDashboardBranches && (
            <select
              aria-label="Select active branch"
              value={overviewBranchFilter}
              onChange={(e) => applyDashboardBranchFilter(e.target.value)}
              className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs sm:text-sm bg-white text-emerald-950 max-w-[165px] sm:max-w-[220px]"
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

      {/* Printable Receipt Modal */}
      {receiptModalData && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <div
            id="printable-receipt-card"
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-start justify-between border-b border-emerald-100 pb-3">
              <div>
                <span className="text-xs font-semibold uppercase text-emerald-700">
                  {organizationName}
                </span>
                <h3 className="text-lg font-bold text-emerald-950">
                  Official Contribution Receipt
                </h3>
                <p className="text-xs text-emerald-800">
                  Receipt #:{" "}
                  <span className="font-semibold">{receiptModalData.receiptNumber}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModalData(null)}
                className="no-print text-xs text-emerald-700 underline"
              >
                Close
              </button>
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-emerald-700">Date:</span>
                <span className="font-medium">{receiptModalData.transactionDate}</span>
              </div>
              {receiptModalData.branchName && (
                <div className="flex justify-between">
                  <span className="text-emerald-700">Branch:</span>
                  <span className="font-medium">{receiptModalData.branchName}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-emerald-700">Category:</span>
                <span className="font-medium">{receiptModalData.categoryName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-700">Contributor:</span>
                <span className="font-medium">{receiptModalData.contributorName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-700">Payment Method:</span>
                <span className="font-medium">{receiptModalData.paymentMethod}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-700">Status:</span>
                <span className="font-medium">{receiptModalData.status}</span>
              </div>
              {receiptModalData.referenceNumber && (
                <div className="flex justify-between">
                  <span className="text-emerald-700">Reference:</span>
                  <span className="font-medium">{receiptModalData.referenceNumber}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-emerald-100 text-base font-bold text-emerald-950">
                <span>Amount:</span>
                <span>{formatMoney(receiptModalData.amount, receiptModalData.currency)}</span>
              </div>
            </div>

            <div className="no-print flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReceiptModalData(null)}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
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

      {/* Create Event / Service Modal */}
      {eventModalOpen &&
        (canWriteEvents ||
          (eventLockedDeptId && canManageDeptWorkspace(eventLockedDeptId))) && (
          <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
            <form
              onSubmit={handleCreateEvent}
              className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-xl w-full p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-base text-emerald-950">
                  {eventLockedDeptId ? "Create Department Event" : "Create Event / Service"}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setEventLockedDeptId("");
                    setEventModalOpen(false);
                  }}
                  className="text-xs text-emerald-700 underline"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {isBranchScopedUser ? (
                  renderLockedBranchField(eventBranchId || scopedBranchId, "Branch")
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Branch</label>
                    <select
                      required
                      value={eventBranchId}
                      onChange={(e) => setEventBranchId(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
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
                  <label className="block text-xs font-medium text-emerald-800">Title</label>
                  <input
                    type="text"
                    required
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder="e.g., Choir Rehearsal or Sunday Service"
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-800">Date</label>
                  <input
                    type="date"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-800">
                    Event Type
                  </label>
                  <input
                    type="text"
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-800">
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
                      className="mt-1 w-full border border-emerald-200 bg-emerald-50/60 rounded-lg px-3 py-2 text-sm text-emerald-950"
                    />
                  ) : (
                    <select
                      value={eventDeptId}
                      onChange={(e) => setEventDeptId(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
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
                  <label className="block text-xs font-medium text-emerald-800">
                    Start Time
                  </label>
                  <input
                    type="text"
                    value={eventStartTime}
                    onChange={(e) => setEventStartTime(e.target.value)}
                    placeholder="e.g., 08:00 AM or 5pm"
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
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
                  className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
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

      <div className="flex">
        {/* Side Drawer */}
        {drawerOpen && (
          <aside className="no-print w-64 bg-white border-r border-emerald-100 min-h-[calc(100vh-57px)] p-3 flex flex-col justify-between">
            <div className="space-y-1">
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
                      : "text-emerald-950 hover:bg-emerald-50/60"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-emerald-100 space-y-2">
              <div className="px-3 py-1 text-xs font-medium text-emerald-900 truncate">
                {me?.full_name || "User"} ({roleName || "role"})
              </div>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  handleLogout();
                }}
                className="w-full text-left px-3 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
              >
                Sign Out
              </button>
            </div>
          </aside>
        )}

        {/* Main Content */}
        <main className="flex-1 max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
          {isTabLoading && (
            <div className="bg-white rounded-xl border border-emerald-100 px-4 py-2.5 flex items-center gap-2 text-xs font-medium text-emerald-800">
              <SpinnerIcon className="w-4 h-4 text-emerald-600" />
              <span>Loading tab data...</span>
            </div>
          )}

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
              onCloseViewedMember={() => setViewedMember(null)}
              onViewMemberContributions={handleViewMemberContributions}
              onPrintMemberPass={handlePrintMemberPass}
              onBulkPrintMemberPasses={handleBulkPrintMemberPasses}
              onGenerateInviteLink={handleGenerateInviteLink}
              onCopyText={handleCopyText}
              onCopyMemberSignupLink={handleCopyMemberSignupLink}
              onDownloadImportTemplate={handleDownloadMemberImportTemplate}
              importModalOpen={importModalOpen}
              onOpenImportModal={() => {
                setImportResult(null);
                setImportModalOpen(true);
              }}
              onCloseImportModal={() => setImportModalOpen(false)}
              importCsvText={importCsvText}
              onChangeImportCsvText={setImportCsvText}
              importCreateInvites={importCreateInvites}
              onChangeImportCreateInvites={setImportCreateInvites}
              importResult={importResult}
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
              departments={departments}
              deptCauses={deptCauses}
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
              onOpenCreateEventModal={openCreateEventModal}
              onOpenCreateAnnouncementModal={openNewPostModal}
              onOpenEventInAttendance={(ev) => {
                if (!ev?.id) return;
                setActiveTab("events");
                loadEventsAndAttendance(String(ev.id), effectiveSelectedBranchId);
              }}
              onCopyUsherCheckInLink={handleCopyUsherCheckInLink}
              onRecordDeptContribution={handleRecordDeptContribution}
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
            />
          )}

          {activeTab === "events" && (
            <EventsTab
              events={sortedEvents}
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
              attendanceMsg={attendanceMsg}
              selectedEventId={selectedEventId}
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
              isBranchScopedUser={isBranchScopedUser}
              scopedBranchId={scopedBranchId}
              canSwitchBranches={canSwitchDashboardBranches}
              activeBranchId={effectiveSelectedBranchId}
              welfareBranchId={welfareBranchId}
              onChangeWelfareBranchId={setWelfareBranchId}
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

          {activeTab === "security" && (
            <SecurityTab
              userEmail={me?.email || me?.phone || ""}
              twoFactorEnabled={Boolean(me?.totp_enabled)}
              onChangePassword={handleSecurityChangePassword}
              onStartTotpSetup={handleStartTotpSetup}
              onVerifyTotpSetup={handleVerifyTotpSetup}
              onDisableTotp={handleDisableTotp}
            />
          )}
        </main>
      </div>
    </div>
  );
}