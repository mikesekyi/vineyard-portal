import React, { useEffect, useMemo, useRef, useState } from "react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

const VINEYARD_BG_URL =
  "https://images.unsplash.com/photo-1506377247377-2a5b3b417ebb?auto=format&fit=crop&w=1800&q=80";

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
  "receipts.view",
  "events.view",
  "events.write",
  "attendance.checkin",
  "welfare.view",
  "welfare.escalate",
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
    "receipts.view",
    "events.view",
    "events.write",
    "attendance.checkin",
    "welfare.view",
    "welfare.escalate",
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
    "receipts.view",
  ],
  auditor: [
    "dashboard.view",
    "reports.view",
    "exports.download",
    "members.view",
    "contributions.view",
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
      .match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
    if (match) {
      let h = parseInt(match[1], 10);
      const m = parseInt(match[2], 10);
      const meridiem = (match[3] || "").toUpperCase();
      if (meridiem === "PM" && h < 12) h += 12;
      if (meridiem === "AM" && h === 12) h = 0;
      hours = h;
      minutes = m;
    }
  }
  return new Date(year, month - 1, day, hours, minutes, 59, 999);
}

function hasEventElapsed(ev) {
  const dt = parseEventDateTime(ev?.event_date, ev?.start_time);
  if (!dt) return false;
  return Date.now() > dt.getTime();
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

function CameraQrScanner({ active, onDetected, onStop }) {
  const videoRef = useRef(null);
  const [facingMode, setFacingMode] = useState("environment");
  const [cameraError, setCameraError] = useState("");
  const [detectorSupported, setDetectorSupported] = useState(true);

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    let stream = null;
    let rafId = null;
    let lastScanned = "";
    let lastScannedAt = 0;

    async function startCamera() {
      setCameraError("");
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError("Camera access is not supported on this browser or requires HTTPS.");
        return;
      }

      const DetectorClass =
        typeof window !== "undefined" && "BarcodeDetector" in window
          ? window.BarcodeDetector
          : null;
      if (!DetectorClass) {
        setDetectorSupported(false);
        setCameraError(
          "Live barcode detection isn't supported in this browser. Paste or scan into the code box below."
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const detector = new DetectorClass({ formats: ["qr_code"] });

        const scanTick = async () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2) {
            try {
              const codes = await detector.detect(video);
              if (Array.isArray(codes) && codes.length > 0) {
                const rawValue = (codes[0].rawValue || "").trim();
                const now = Date.now();
                if (rawValue && (rawValue !== lastScanned || now - lastScannedAt > 2500)) {
                  lastScanned = rawValue;
                  lastScannedAt = now;
                  onDetected(rawValue);
                }
              }
            } catch {
              // ignore transient frame read errors
            }
          }
          rafId = requestAnimationFrame(scanTick);
        };

        rafId = requestAnimationFrame(scanTick);
      } catch (err) {
        setCameraError(err?.message || "Could not access camera. Please allow camera permission.");
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [active, facingMode, onDetected]);

  if (!active) return null;

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-950/95 p-3 space-y-2.5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-emerald-200">
          {detectorSupported
            ? `Point ${facingMode === "environment" ? "back" : "front"} camera at member QR code...`
            : "Camera Scanner"}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setFacingMode((prev) => (prev === "environment" ? "user" : "environment"))
            }
            className="px-2.5 py-1 rounded bg-emerald-600/80 hover:bg-emerald-600 text-xs font-medium"
          >
            {facingMode === "environment" ? "Switch to Front Camera" : "Switch to Back Camera"}
          </button>
          <button
            type="button"
            onClick={onStop}
            className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-xs font-medium"
          >
            Stop Camera
          </button>
        </div>
      </div>

      {cameraError ? (
        <p className="text-xs text-amber-200 bg-amber-950/60 border border-amber-500/40 rounded-lg p-2.5">
          {cameraError}
        </p>
      ) : (
        <div className="relative overflow-hidden rounded-lg bg-black aspect-video max-h-64 mx-auto w-full flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${
              facingMode === "user" ? "-scale-x-100" : ""
            }`}
          />
          <div className="pointer-events-none absolute inset-6 border-2 border-emerald-400/80 rounded-lg" />
        </div>
      )}
    </div>
  );
}

export default function App() {
  const usherParams = useMemo(() => getUsherParamsFromUrl(), []);
  const memberJoinParams = useMemo(() => getMemberJoinParamsFromUrl(), []);

  const [token, setToken] = useState(() => localStorage.getItem("vy_access_token") || "");
  const [refreshToken, setRefreshToken] = useState(
    () => localStorage.getItem("vy_refresh_token") || ""
  );

  // Member Self-Signup via Membership Link state (?join_church=...)
  const [memberSignupForm, setMemberSignupForm] = useState(EMPTY_MEMBER_SIGNUP_FORM);
  const [memberSignupBranchId, setMemberSignupBranchId] = useState(memberJoinParams?.branchId || "");
  const [memberSignupResult, setMemberSignupResult] = useState(null);
  const [memberSignupError, setMemberSignupError] = useState("");

  // Provisioned Usher Gate Check-In state
  const [usherEventInfo, setUsherEventInfo] = useState(null);
  const [usherCameraOpen, setUsherCameraOpen] = useState(Boolean(usherParams));
  const [usherQrInput, setUsherQrInput] = useState("");
  const [usherStatus, setUsherStatus] = useState("present");
  const [usherMsg, setUsherMsg] = useState("");
  const [usherError, setUsherError] = useState("");

  // Auth & Church Signup & Password Reset state
  const [authMode, setAuthMode] = useState("login"); // "login" | "signup" | "forgot"
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [signupForm, setSignupForm] = useState(EMPTY_SIGNUP_FORM);
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [resetTokenInput, setResetTokenInput] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [forgotMsg, setForgotMsg] = useState("");
  const [authError, setAuthError] = useState("");

  // Change Password modal state
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState("");
  const [newPasswordInput, setNewPasswordInput] = useState("");
  const [changePwMsg, setChangePwMsg] = useState("");
  const [changePwError, setChangePwError] = useState("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");

  const [me, setMe] = useState(null);
  const [myProfile, setMyProfile] = useState(null);
  const [roles, setRoles] = useState([]);
  const [branches, setBranches] = useState([]);
  const [church, setChurch] = useState(null);

  // Overview state + Super/Church Admin branch switcher ("" = All Branches)
  const [overviewBranchFilter, setOverviewBranchFilter] = useState("");
  const [summary, setSummary] = useState(null);
  const [recentContributions, setRecentContributions] = useState([]);
  const [recentContribCategoryFilter, setRecentContribCategoryFilter] = useState("");

  // Members & Directory state
  const [members, setMembers] = useState([]);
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
  const [welfareCategory, setWelfareCategory] = useState("general_care");
  const [wellbeingStatus, setWellbeingStatus] = useState("needs_support");
  const [welfareDetails, setWelfareDetails] = useState("");
  const [welfareMsg, setWelfareMsg] = useState("");

  // Branches, Organization Settings & Subscription state (with branch-level currency)
  const [newBranchName, setNewBranchName] = useState("");
  const [newBranchAddress, setNewBranchAddress] = useState("");
  const [newBranchPhone, setNewBranchPhone] = useState("");
  const [newBranchCurrency, setNewBranchCurrency] = useState("GHS");
  const [newBranchIsMain, setNewBranchIsMain] = useState(false);
  const [editingBranchId, setEditingBranchId] = useState("");
  const [editBranchCurrency, setEditBranchCurrency] = useState("GHS");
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
  const [receiptModalData, setReceiptModalData] = useState(null);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryDesc, setNewCategoryDesc] = useState("");
  const [contribBranchId, setContribBranchId] = useState("");
  const [contribCategoryId, setContribCategoryId] = useState("");
  const [contribMemberId, setContribMemberId] = useState("");
  const [memberDropdownOpen, setMemberDropdownOpen] = useState(false);
  const [memberDropdownSearch, setMemberDropdownSearch] = useState("");
  const memberDropdownRef = useRef(null);
  const [contributorName, setContributorName] = useState("");
  const [contribAmount, setContribAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [transactionDate, setTransactionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [referenceNumber, setReferenceNumber] = useState("");
  const [contribNotes, setContribNotes] = useState("");
  const [contribMsg, setContribMsg] = useState("");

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
  const [postCategory, setPostCategory] = useState("announcement");
  const [postTitle, setPostTitle] = useState("");
  const [scriptureRef, setScriptureRef] = useState("");
  const [scriptureText, setScriptureText] = useState("");
  const [flierUrl, setFlierUrl] = useState("");
  const [postBody, setPostBody] = useState("");
  const [editingPostId, setEditingPostId] = useState(null);
  const [commentDrafts, setCommentDrafts] = useState({});
  const [feedMsg, setFeedMsg] = useState("");

  const jwtClaims = useMemo(() => decodeJwtPayload(token), [token]);

  const roleName = useMemo(() => {
    const fromMe = (me?.role_name || me?.role || "").toString().trim().toLowerCase();
    if (fromMe) return fromMe;
    const matched = roles.find((r) => String(r.id) === String(me?.role_id || jwtClaims.role_id));
    return (matched?.name || "").toString().trim().toLowerCase();
  }, [me, roles, jwtClaims]);

  const canSwitchDashboardBranches =
    roleName === "super_admin" || roleName === "church_admin";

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

  const canEditAnnouncements = isGlobalAdmin;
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

  const activeWorkspaceDept = useMemo(
    () => departments.find((d) => String(d.id) === String(workspaceDeptId)) || null,
    [departments, workspaceDeptId]
  );

  const sortedEvents = useMemo(() => sortEventsNewestFirst(events), [events]);

  const sortedWorkspaceEvents = useMemo(
    () => sortEventsNewestFirst(deptWorkspace?.events || []),
    [deptWorkspace]
  );

  const sortedWorkspaceMembers = useMemo(
    () => sortMembersAlphabetically(deptWorkspace?.members || []),
    [deptWorkspace]
  );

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

  const selectedContribMember = useMemo(
    () => members.find((m) => String(m.id) === String(contribMemberId)) || null,
    [members, contribMemberId]
  );

  const filteredDropdownMembers = useMemo(() => {
    const q = memberDropdownSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => {
      const fullName = `${m.first_name || ""} ${m.last_name || ""}`.toLowerCase();
      const phone = (m.phone || "").toLowerCase();
      const email = (m.email || "").toLowerCase();
      return fullName.includes(q) || phone.includes(q) || email.includes(q);
    });
  }, [members, memberDropdownSearch]);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (memberDropdownRef.current && !memberDropdownRef.current.contains(e.target)) {
        setMemberDropdownOpen(false);
      }
    }
    if (memberDropdownOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [memberDropdownOpen]);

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
    const targetBranchId =
      me?.branch_id || myProfile?.branch_id || jwtClaims.branch_id || "";
    if (targetBranchId && branchNameById[String(targetBranchId)]) {
      return branchNameById[String(targetBranchId)];
    }
    const mainBranch = branches.find((b) => b.is_main) || branches[0];
    return mainBranch?.name || "";
  }, [me, myProfile, jwtClaims, branchNameById, branches]);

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

  const filteredRecentContributions = useMemo(() => {
    return recentContributions.filter((c) => {
      if (
        canSwitchDashboardBranches &&
        overviewBranchFilter &&
        String(c.branch_id) !== String(overviewBranchFilter)
      ) {
        return false;
      }
      if (
        recentContribCategoryFilter &&
        String(c.category_id) !== String(recentContribCategoryFilter)
      ) {
        return false;
      }
      return true;
    });
  }, [
    recentContributions,
    canSwitchDashboardBranches,
    overviewBranchFilter,
    recentContribCategoryFilter,
  ]);

  const overviewMemberCount = useMemo(() => {
    if (!canSwitchDashboardBranches || !overviewBranchFilter) return members.length;
    return members.filter((m) => String(m.branch_id) === String(overviewBranchFilter)).length;
  }, [members, canSwitchDashboardBranches, overviewBranchFilter]);

  const overviewDepartmentCount = useMemo(() => {
    if (!canSwitchDashboardBranches || !overviewBranchFilter) return departments.length;
    return departments.filter((d) => String(d.branch_id) === String(overviewBranchFilter)).length;
  }, [departments, canSwitchDashboardBranches, overviewBranchFilter]);

  const overviewAnnouncementCount = useMemo(() => {
    if (!canSwitchDashboardBranches || !overviewBranchFilter) return announcements.length;
    return announcements.filter(
      (a) => !a.branch_id || String(a.branch_id) === String(overviewBranchFilter)
    ).length;
  }, [announcements, canSwitchDashboardBranches, overviewBranchFilter]);

  const overviewCurrencyDisplay = useMemo(() => {
    if (canSwitchDashboardBranches && overviewBranchFilter) {
      return getBranchCurrency(overviewBranchFilter, summary?.currency);
    }
    const distinctCurrencies = Array.from(
      new Set(
        (summary?.by_branch || [])
          .map((row) => (row.currency || "").toUpperCase())
          .filter(Boolean)
      )
    );
    if (distinctCurrencies.length > 1) {
      return distinctCurrencies.join(" / ");
    }
    return distinctCurrencies[0] || summary?.currency || (church?.currency || "GHS").toUpperCase();
  }, [canSwitchDashboardBranches, overviewBranchFilter, summary, church, branchCurrencyById]);

  const authHeaders = useMemo(
    () => ({
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  async function apiFetch(path, options = {}) {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...authHeaders,
        ...(options.headers || {}),
      },
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || `Request failed (${res.status})`);
    }
    return data;
  }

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
    localStorage.setItem("vy_access_token", data.access_token);
    if (data.refresh_token) localStorage.setItem("vy_refresh_token", data.refresh_token);
    setToken(data.access_token);
    setRefreshToken(data.refresh_token || "");
    if (data.user) setMe(data.user);
    setActiveTab("overview");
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
    const mem = await apiFetch("/api/me/member").catch(() => null);
    if (mem && !mem.qr_payload && mem.id && mem.qr_token) {
      mem.qr_payload = `VY-MEM:${mem.id}:${mem.qr_token}`;
    }
    setMyProfile(mem);
    return mem;
  }

  async function loadMembers() {
    if (!token) return;
    const params = new URLSearchParams();
    if (memberBranchFilter) params.set("branch_id", memberBranchFilter);
    if (memberStatusFilter) params.set("membership_status", memberStatusFilter);
    if (memberSearch.trim()) params.set("q", memberSearch.trim());
    const qs = params.toString() ? `?${params.toString()}` : "";
    const rows = await apiFetch(`/api/members${qs}`).catch(() => []);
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

  async function loadDepartmentsAndWorkspace(deptIdOverride = null, openWorkspace = false) {
    if (!token) return;
    const [deptRows, causeRows] = await Promise.all([
      apiFetch("/api/departments").catch(() => []),
      apiFetch("/api/department-finance/causes").catch(() => []),
    ]);
    const list = Array.isArray(deptRows) ? deptRows : [];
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
      setDeptWorkspace(null);
    }
  }

  async function handleEnterDepartmentWorkspace(dept) {
    setDeptMsg("");
    const idStr = String(dept.id);
    setWorkspaceDeptId(idStr);
    setSelectedDeptId(idStr);
    setAssignDeptId(idStr);
    setProjectDeptId(idStr);
    if (dept.branch_id) setProjectBranchId(String(dept.branch_id));
    try {
      const ws = await apiFetch(`/api/departments/${dept.id}/workspace`);
      setDeptWorkspace(ws);
    } catch (err) {
      setDeptMsg(err.message);
    }
  }

  function handleExitDepartmentWorkspace() {
    setWorkspaceDeptId("");
    setDeptMsg("");
  }

  async function loadTruancyMembers(streakOverride = null) {
    if (!token || !isGlobalAdmin) return;
    const streak = streakOverride ?? truancyStreakFilter;
    const rows = await apiFetch(
      `/api/attendance/truancy?missed_streak=${encodeURIComponent(streak)}`
    ).catch(() => []);
    setTruantMembers(Array.isArray(rows) ? rows : []);
  }

  async function handleFollowUpTruantMember(truant) {
    setAttendanceMsg("");
    try {
      await apiFetch(`/api/attendance/truancy/${truant.member_id}/follow-up`, {
        method: "POST",
        body: JSON.stringify({
          missed_streak: truant.missed_streak,
          notes: `Missed ${truant.missed_streak} consecutive event(s). Last attended: ${
            truant.last_attended_date || "Never"
          }.`,
        }),
      });
      setAttendanceMsg(`Created welfare follow-up for ${truant.full_name}.`);
      await loadTruancyMembers();
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  async function loadEventsAndAttendance(eventIdOverride = null) {
    if (!token) return;
    const evRows = await apiFetch("/api/events").catch(() => []);
    const list = sortEventsNewestFirst(evRows);
    setEvents(list);

    if (!isStaffCheckInOperator) {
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
      return;
    }

    const activeEvId = eventIdOverride || selectedEventId || (list[0] ? String(list[0].id) : "");
    if (activeEvId) {
      setSelectedEventId(activeEvId);
      const attRows = await apiFetch(`/api/events/${activeEvId}/attendance`).catch(() => []);
      setEventAttendance(Array.isArray(attRows) ? attRows : []);
    } else {
      setEventAttendance([]);
    }
    await loadTruancyMembers();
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
        `Copied Usher Check-In Link for "${ev.title}". Send this link to the gate device.`
      );
    } catch {
      setAttendanceMsg(`Usher Check-In Link: ${link}`);
    }
  }

  async function handleCopyMemberSignupLink(branchId = "") {
    const churchId = church?.id || me?.church_id;
    if (!churchId) return;
    const base = `${window.location.origin}${window.location.pathname}`;
    const branchParam = branchId ? `&branch=${encodeURIComponent(branchId)}` : "";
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

  async function loadWelfare() {
    if (!token) return;
    const rows = await apiFetch("/api/welfare").catch(() => []);
    setWelfareReports(Array.isArray(rows) ? rows : []);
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
          billing_status: billingStatusInput,
        }),
      });
      setBranchSettingsMsg("Subscription settings saved.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  async function handleUpdateBranchCurrency(e) {
    e.preventDefault();
    if (!editingBranchId) return;
    setBranchSettingsMsg("");
    try {
      await apiFetch(`/api/branches/${editingBranchId}`, {
        method: "PATCH",
        body: JSON.stringify({
          currency: (editBranchCurrency || "GHS").trim().toUpperCase(),
        }),
      });
      setEditingBranchId("");
      setBranchSettingsMsg("Branch currency updated.");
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

    const [contribRows, catList, myContribRows, myReceiptRows] = await Promise.all([
      canViewAllContributions
        ? apiFetch(`/api/contributions${qs}`).catch(() => [])
        : Promise.resolve([]),
      fetchCategoriesWithFallback(),
      apiFetch("/api/me/contributions").catch(() => []),
      apiFetch("/api/me/receipts").catch(() => []),
    ]);
    const cList = Array.isArray(contribRows) ? contribRows : [];
    setContributions(cList);
    if (!memberFilterVal && !categoryFilterVal) {
      setRecentContributions(cList.slice(0, 8));
    }
    setCategories(catList);
    setMyContributions(Array.isArray(myContribRows) ? myContribRows : []);
    setMyReceipts(Array.isArray(myReceiptRows) ? myReceiptRows : []);
    if (!contribCategoryId && catList.length > 0) {
      setContribCategoryId(String(catList[0].id));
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

    const [sumData, mySumData, deptRows, memRows, contribRows, postsData, catList] =
      await Promise.all([
        canViewAllContributions
          ? apiFetch(`/api/reports/contributions-summary${summaryQs}`).catch(() => null)
          : Promise.resolve(null),
        !canViewAllContributions
          ? apiFetch("/api/me/summary").catch(() => null)
          : Promise.resolve(null),
        apiFetch("/api/departments").catch(() => []),
        hasPermission("members.view") ? apiFetch("/api/members").catch(() => []) : Promise.resolve([]),
        canViewAllContributions
          ? apiFetch("/api/contributions").catch(() => [])
          : apiFetch("/api/me/contributions").catch(() => []),
        apiFetch("/api/announcements?category=all").catch(() => []),
        fetchCategoriesWithFallback(),
      ]);
    const deptList = Array.isArray(deptRows) ? deptRows : [];
    setSummary(
      sumData ||
        (mySumData
          ? {
              posted_total: mySumData.posted_total,
              currency: church?.currency || "GHS",
            }
          : null)
    );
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

  async function loadReportsAndAudits(branchIdOverride = undefined) {
    if (!token) return;
    const activeRepBranch =
      branchIdOverride !== undefined ? branchIdOverride : reportBranchFilter;
    const branchParam = activeRepBranch
      ? `${reportType === "departments" || reportType === "voided" ? "&" : "?"}branch_id=${encodeURIComponent(activeRepBranch)}`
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
      apiFetch(endpointMap[reportType] || `/api/reports/monthly${branchParam}`).catch(() => null),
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

      const [rolesData, branchesData, churchData, deptData, postsData, memberSelf] =
        await Promise.all([
          apiFetch("/api/roles").catch(() => []),
          apiFetch("/api/branches").catch(() => []),
          apiFetch("/api/church").catch(() => null),
          apiFetch("/api/departments").catch(() => []),
          apiFetch(`/api/announcements?category=${encodeURIComponent(categoryFilter)}`).catch(
            () => []
          ),
          apiFetch("/api/me/member").catch(() => null),
        ]);

      const branchList = Array.isArray(branchesData) ? branchesData : [];
      const deptList = Array.isArray(deptData) ? deptData : [];
      const roleList = Array.isArray(rolesData) ? rolesData : [];
      setRoles(roleList);
      setBranches(branchList);
      setDepartments(deptList);
      setAnnouncements(Array.isArray(postsData) ? postsData : []);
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

      if (branchList.length > 0) {
        const firstBranchId = String(branchList[0].id);
        setMemberForm((prev) => ({
          ...prev,
          branch_id: prev.branch_id || firstBranchId,
        }));
        setNewDeptBranchId((prev) => prev || firstBranchId);
        setProjectBranchId((prev) => prev || firstBranchId);
        setEventBranchId((prev) => prev || firstBranchId);
        setWelfareBranchId((prev) => prev || firstBranchId);
        setContribBranchId((prev) => prev || firstBranchId);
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
    if (activeTab === "my_profile") loadMyProfile();
    else if (activeTab === "members") {
      loadMembers();
      if (canManageRoles || isGlobalAdmin) loadUsers();
    } else if (activeTab === "departments") {
      if (hasPermission("members.view")) loadMembers();
      loadDepartmentsAndWorkspace();
    } else if (activeTab === "events") {
      if (hasPermission("members.view")) loadMembers();
      loadDepartmentsAndWorkspace();
      loadEventsAndAttendance();
    } else if (activeTab === "welfare") {
      if (hasPermission("members.view")) loadMembers();
      loadDepartmentsAndWorkspace();
      loadWelfare();
    } else if (activeTab === "branches") {
      loadBranchesAndChurch();
    } else if (activeTab === "contributions" || activeTab === "my_contributions") {
      if (hasPermission("members.view")) loadMembers();
      loadContributionsData();
    } else if (activeTab === "overview") loadOverviewData();
    else if (activeTab === "reports") loadReportsAndAudits();
    else if (activeTab === "roles") loadUsers();
  }, [token, activeTab, me, memberBranchFilter, memberStatusFilter, reportType]);

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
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
      applySessionTokens(data);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleChurchSignup(e) {
    e.preventDefault();
    setAuthError("");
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

  async function handleChangePassword(e) {
    e.preventDefault();
    setChangePwError("");
    setChangePwMsg("");
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPasswordInput,
          new_password: newPasswordInput,
        }),
      });
      setCurrentPasswordInput("");
      setNewPasswordInput("");
      setChangePwMsg("Password changed successfully.");
      setTimeout(() => {
        setChangePwOpen(false);
        setChangePwMsg("");
      }, 1000);
    } catch (err) {
      setChangePwError(err.message);
    }
  }

  async function handleLogout() {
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
    setToken("");
    setRefreshToken("");
    setMe(null);
    setMyProfile(null);
    setLeaderDeptIds(new Set());
    setAssignedDeptIds(new Set());
    setWorkspaceDeptId("");
    setOverviewBranchFilter("");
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
    const branchLabel = branchNameById[String(member.branch_id)] || "";
    const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(
      qrPayload
    )}`;

    const printWin = window.open("", "_blank", "width=420,height=560");
    if (!printWin) {
      setMemberMsg("Pop-up blocked. Allow pop-ups to print the member QR pass.");
      return;
    }

    printWin.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Member QR Pass - ${fullName}</title>
          <style>
            body {
              font-family: system-ui, -apple-system, sans-serif;
              display: flex;
              align-items: center;
              justify-content: center;
              min-height: 100vh;
              margin: 0;
              background: #f8fafc;
              color: #064e3b;
            }
            .pass-card {
              width: 320px;
              background: #ffffff;
              border: 2px solid #10b981;
              border-radius: 16px;
              padding: 24px;
              text-align: center;
            }
            .church {
              font-size: 12px;
              font-weight: 700;
              text-transform: uppercase;
              letter-spacing: 0.06em;
              color: #047857;
            }
            .name {
              font-size: 20px;
              font-weight: 700;
              margin: 8px 0 4px;
              color: #022c22;
            }
            .meta {
              font-size: 12px;
              color: #475569;
              margin-bottom: 16px;
            }
            img {
              width: 200px;
              height: 200px;
              border: 1px solid #d1fae5;
              border-radius: 10px;
              padding: 8px;
              background: #fff;
            }
            .payload {
              margin-top: 12px;
              font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
              font-size: 11px;
              word-break: break-all;
              background: #ecfdf5;
              padding: 8px;
              border-radius: 8px;
              color: #064e3b;
            }
          </style>
        </head>
        <body>
          <div class="pass-card">
            <div class="church">${organizationName}</div>
            <div class="name">${fullName}</div>
            <div class="meta">${branchLabel ? `Branch: ${branchLabel}` : "Check-In Pass"}</div>
            <img src="${qrImgUrl}" alt="QR Code for ${fullName}" onload="window.print();" />
            <div class="payload">${qrPayload}</div>
          </div>
        </body>
      </html>
    `);
    printWin.document.close();
  }

  function closeMemberModal() {
    setMemberModalMode(null);
    setEditingMemberId(null);
    setMemberForm({
      ...EMPTY_MEMBER_FORM,
      branch_id: branches[0] ? String(branches[0].id) : "",
    });
  }

  function handleOpenCreateMember() {
    setMemberMsg("");
    setEditingMemberId(null);
    setMemberForm({
      ...EMPTY_MEMBER_FORM,
      branch_id: branches[0] ? String(branches[0].id) : "",
    });
    setMemberModalMode("create");
  }

  function handleStartEditMember(member) {
    setMemberMsg("");
    setViewedMember(null);
    setEditingMemberId(member.id);
    setMemberForm({
      branch_id: member.branch_id ? String(member.branch_id) : "",
      user_id: member.user_id ? String(member.user_id) : "",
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
    const payload = {
      branch_id: memberForm.branch_id || null,
      user_id: memberForm.user_id || null,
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
    try {
      const created = await apiFetch("/api/departments", {
        method: "POST",
        body: JSON.stringify({
          branch_id: newDeptBranchId,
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
    const targetBranchId =
      projectBranchId ||
      activeWorkspaceDept?.branch_id ||
      deptWorkspace?.department?.branch_id ||
      (branches[0] ? String(branches[0].id) : "");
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

  function openCreateEventModal(lockedDeptId = "", lockedBranchId = "") {
    setEventLockedDeptId(lockedDeptId ? String(lockedDeptId) : "");
    setEventDeptId(lockedDeptId ? String(lockedDeptId) : "");
    if (lockedBranchId) {
      setEventBranchId(String(lockedBranchId));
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
    try {
      const created = await apiFetch("/api/events", {
        method: "POST",
        body: JSON.stringify({
          branch_id: eventBranchId,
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

  async function handleRecordManualAttendance(e) {
    e.preventDefault();
    if (!selectedEventId || !manualMemberId) return;
    setAttendanceMsg("");
    try {
      await apiFetch(`/api/events/${selectedEventId}/attendance`, {
        method: "POST",
        body: JSON.stringify({
          member_id: manualMemberId,
          status: manualStatus,
        }),
      });
      setAttendanceMsg("Manual attendance recorded.");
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
    try {
      await apiFetch("/api/welfare", {
        method: "POST",
        body: JSON.stringify({
          branch_id: welfareBranchId,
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
      await loadWelfare();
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
          is_main: newBranchIsMain,
        }),
      });
      setNewBranchName("");
      setNewBranchAddress("");
      setNewBranchPhone("");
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

  async function handleCreateCategory(e) {
    e.preventDefault();
    setContribMsg("");
    const bodyPayload = JSON.stringify({
      name: newCategoryName.trim(),
      description: newCategoryDesc.trim() || null,
      is_active: true,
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
      setNewCategoryName("");
      setNewCategoryDesc("");
      setContribModalMode(null);
      setContribMsg(`Added category "${created?.name || "New Category"}".`);
      await loadContributionsData();
      if (created?.id) setContribCategoryId(String(created.id));
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  function handleOpenRecordContributionModal() {
    setContribMsg("");
    setContribMemberId("");
    setMemberDropdownOpen(false);
    setMemberDropdownSearch("");
    setContributorName("");
    setContribModalMode("record");
  }

  async function handleCreateContribution(e) {
    e.preventDefault();
    setContribMsg("");
    const contributorType = contribMemberId ? "member" : "anonymous";
    const resolvedContributorName = contribMemberId
      ? contributorName.trim() ||
        (selectedContribMember
          ? `${selectedContribMember.first_name} ${selectedContribMember.last_name}`.trim()
          : null)
      : contributorName.trim() || "Whole Church";

    try {
      await apiFetch("/api/contributions", {
        method: "POST",
        body: JSON.stringify({
          branch_id: contribBranchId,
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
      setMemberDropdownOpen(false);
      setMemberDropdownSearch("");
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

  function openNewPostModal() {
    setEditingPostId(null);
    setPostBranchId("");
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
    setPostBranchId(post.branch_id || "");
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
  }

  async function handleSaveAnnouncement(e) {
    e.preventDefault();
    setFeedMsg("");
    const payload = {
      branch_id: postBranchId || null,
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
    } catch (err) {
      setFeedMsg(err.message);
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
        label: "My Contributions",
        allowed: !canViewAllContributions || roleName === "member",
      },
      {
        key: "contributions",
        label: "Contributions",
        allowed: canViewAllContributions,
      },
      {
        key: "reports",
        label: "Reports & Audits",
        allowed: hasPermission("reports.view") || hasPermission("audit.view"),
      },
      { key: "branches", label: "Branches & Settings", allowed: canManageBranchesAndChurch },
      { key: "roles", label: "Roles & Permissions", allowed: canManageRoles },
    ];
    return items.filter((item) => item.allowed);
  }, [
    permissions,
    canViewDepartments,
    isStaffCheckInOperator,
    canViewAllContributions,
    roleName,
    canManageRoles,
    canManageBranchesAndChurch,
  ]);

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
            <p className="text-sm font-medium text-emerald-700 mt-1">
              Member Registration
            </p>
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
              {authMode === "signup"
                ? "Create Church Account"
                : authMode === "forgot"
                ? "Reset Password"
                : "Sign In"}
            </p>
          </div>

          {memberMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
              {memberMsg}
            </div>
          )}
          {authError && <p className="text-sm text-rose-600">{authError}</p>}

          {authMode === "login" && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-emerald-950">Email or Phone</label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500"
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
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="submit"
                className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-emerald-700"
              >
                Sign In
              </button>

              <p className="text-center text-xs text-emerald-900 pt-1">
                Don&apos;t have an account yet?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signup");
                    setAuthError("");
                  }}
                  className="font-semibold text-emerald-700 underline hover:text-emerald-800"
                >
                  Sign up instead
                </button>
              </p>
            </form>
          )}

          {authMode === "forgot" && (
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

          {authMode === "signup" && (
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
      <header className="no-print bg-white border-b border-emerald-100 px-3 sm:px-4 py-2.5 sm:py-3 flex items-center gap-3">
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
      </header>

      {/* Change Password Modal */}
      {changePwOpen && (
        <div className="no-print fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleChangePassword}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">Change Password</h3>
              <button
                type="button"
                onClick={() => {
                  setChangePwOpen(false);
                  setChangePwError("");
                  setChangePwMsg("");
                }}
                className="text-xs text-emerald-700 underline"
              >
                Close
              </button>
            </div>
            {changePwError && <p className="text-xs text-rose-600">{changePwError}</p>}
            {changePwMsg && <p className="text-xs text-emerald-700 font-medium">{changePwMsg}</p>}
            <div>
              <label className="block text-xs font-medium text-emerald-800">Current Password</label>
              <input
                type="password"
                required
                value={currentPasswordInput}
                onChange={(e) => setCurrentPasswordInput(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPasswordInput}
                onChange={(e) => setNewPasswordInput(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setChangePwOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Update Password
              </button>
            </div>
          </form>
        </div>
      )}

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
                <span>
                  {receiptModalData.currency} {receiptModalData.amount}
                </span>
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
                  setChangePwError("");
                  setChangePwMsg("");
                  setChangePwOpen(true);
                }}
                className="w-full text-left px-3 py-2 rounded-lg text-sm font-medium text-emerald-800 hover:bg-emerald-50"
              >
                Change Password
              </button>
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
          {activeTab === "overview" && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Dashboard Overview</h2>
                  <p className="text-sm text-emerald-800/80">
                    {canSwitchDashboardBranches && overviewBranchFilter
                      ? `Viewing ${branchNameById[String(overviewBranchFilter)] || "Branch"} dashboard.`
                      : "Live church directory, department, and contribution totals."}
                  </p>
                </div>

                {canSwitchDashboardBranches && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-emerald-800">Branch View:</label>
                    <select
                      value={overviewBranchFilter}
                      onChange={(e) => {
                        const nextBranchId = e.target.value;
                        setOverviewBranchFilter(nextBranchId);
                        loadOverviewData(nextBranchId);
                      }}
                      className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white text-emerald-950"
                    >
                      <option value="">All Branches (Consolidated)</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.currency || church?.currency || "GHS"})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-white rounded-xl border border-emerald-100 p-4">
                  <span className="text-xs text-emerald-700 block">Posted Contributions</span>
                  <span className="text-xl font-bold text-emerald-950">
                    {overviewCurrencyDisplay} {summary?.posted_total ?? "0.00"}
                  </span>
                </div>
                <div className="bg-white rounded-xl border border-emerald-100 p-4">
                  <span className="text-xs text-emerald-700 block">Members</span>
                  <span className="text-xl font-bold text-emerald-950">{overviewMemberCount}</span>
                </div>
                <div className="bg-white rounded-xl border border-emerald-100 p-4">
                  <span className="text-xs text-emerald-700 block">Departments</span>
                  <span className="text-xl font-bold text-emerald-950">
                    {overviewDepartmentCount}
                  </span>
                </div>
                <div className="bg-white rounded-xl border border-emerald-100 p-4">
                  <span className="text-xs text-emerald-700 block">Announcements</span>
                  <span className="text-xl font-bold text-emerald-950">
                    {overviewAnnouncementCount}
                  </span>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold text-base text-emerald-950">Recent Contributions</h3>
                  <select
                    value={recentContribCategoryFilter}
                    onChange={(e) => setRecentContribCategoryFilter(e.target.value)}
                    className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-emerald-950"
                  >
                    <option value="">All Categories</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                {filteredRecentContributions.length === 0 ? (
                  <p className="text-sm text-emerald-800/70">
                    No recent contributions to display.
                  </p>
                ) : (
                  <div className="divide-y divide-emerald-50 text-sm">
                    {filteredRecentContributions.map((c) => {
                      const catLabel =
                        c.category_name || categoryNameById[String(c.category_id)] || "";
                      const partyLabel =
                        c.contributor_name ||
                        c.member_name ||
                        (catLabel ? "" : "Whole Church");
                      const headingLabel = catLabel || partyLabel || "Contribution";
                      const currCode = getBranchCurrency(c.branch_id, c.currency);
                      return (
                        <div
                          key={c.id}
                          className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-emerald-950 block sm:inline">
                              {headingLabel}
                            </span>
                            {catLabel && partyLabel && (
                              <span className="text-xs text-emerald-800 sm:ml-2">
                                {partyLabel}
                              </span>
                            )}
                            <span className="text-xs text-emerald-700 sm:ml-2">
                              {c.transaction_date} • {c.payment_method}
                            </span>
                          </div>
                          <div className="font-semibold text-emerald-900 whitespace-nowrap shrink-0">
                            {currCode} {c.amount} ({c.status})
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          {activeTab === "my_profile" && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">My Profile & QR Pass</h2>
                  <p className="text-sm text-emerald-800/80">
                    Your member profile and scannable QR code for event check-ins.
                  </p>
                </div>
                {myProfile && (myProfile.qr_payload || myProfile.qr_token) && (
                  <button
                    type="button"
                    onClick={() => handlePrintMemberPass(myProfile)}
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    Print QR Pass
                  </button>
                )}
              </div>

              {!myProfile ? (
                <div className="bg-white rounded-xl border border-emerald-100 p-6 text-sm text-emerald-800/70">
                  No member profile is linked to this account yet.
                </div>
              ) : (
                <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 pb-4 border-b border-emerald-100">
                    {(myProfile.qr_payload || myProfile.qr_token) && (
                      <img
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                          myProfile.qr_payload || `VY-MEM:${myProfile.id}:${myProfile.qr_token}`
                        )}`}
                        alt={`QR pass for ${myProfile.first_name} ${myProfile.last_name}`}
                        className="w-40 h-40 rounded-xl border border-emerald-200 bg-white p-2 shrink-0"
                      />
                    )}
                    <div className="space-y-2 min-w-0 flex-1">
                      <h3 className="text-lg font-bold text-emerald-950">
                        {myProfile.first_name} {myProfile.last_name}
                      </h3>
                      <p className="text-xs text-emerald-700">
                        Branch: {branchNameById[String(myProfile.branch_id)] || "Main Branch"} •
                        Status: {myProfile.membership_status || "active"}
                      </p>
                      <div>
                        <span className="text-xs text-emerald-700 block">Check-In QR Payload</span>
                        <code className="text-xs bg-emerald-50 text-emerald-950 px-2.5 py-1 rounded inline-block mt-1 break-all">
                          {myProfile.qr_payload ||
                            (myProfile.qr_token
                              ? `VY-MEM:${myProfile.id}:${myProfile.qr_token}`
                              : "—")}
                        </code>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                    <div>
                      <span className="text-xs text-emerald-700 block">Phone</span>
                      <span className="font-medium">{myProfile.phone || "—"}</span>
                    </div>
                    <div>
                      <span className="text-xs text-emerald-700 block">Email</span>
                      <span className="font-medium">{myProfile.email || "—"}</span>
                    </div>
                    <div>
                      <span className="text-xs text-emerald-700 block">Gender</span>
                      <span className="font-medium">{myProfile.gender || "—"}</span>
                    </div>
                    <div>
                      <span className="text-xs text-emerald-700 block">Date of Birth</span>
                      <span className="font-medium">{myProfile.date_of_birth || "—"}</span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-xs text-emerald-700 block">Address</span>
                      <span className="font-medium">{myProfile.address || "—"}</span>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {activeTab === "my_contributions" && (
            <section className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-emerald-950">My Contributions</h2>
                <p className="text-sm text-emerald-800/80">
                  Your personal giving history and receipts.
                </p>
              </div>

              {contribMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  {contribMsg}
                </div>
              )}

              <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
                    <tr>
                      <th className="py-3 px-4 whitespace-nowrap">Date</th>
                      <th className="py-3 px-4 whitespace-nowrap">Category</th>
                      <th className="py-3 px-4 whitespace-nowrap">Method</th>
                      <th className="py-3 px-4 whitespace-nowrap">Amount</th>
                      <th className="py-3 px-4 whitespace-nowrap">Status</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Receipt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-50">
                    {myContributions.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 px-4 text-center text-emerald-800/70">
                          No personal contributions found yet.
                        </td>
                      </tr>
                    ) : (
                      myContributions.map((c) => {
                        const matchedReceipt =
                          c.receipt ||
                          myReceipts.find((r) => String(r.contribution_id) === String(c.id));
                        const currCode = getBranchCurrency(c.branch_id, c.currency);
                        return (
                          <tr key={c.id} className="hover:bg-emerald-50/40">
                            <td className="py-3 px-4 whitespace-nowrap">{c.transaction_date}</td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              {c.category_name || categoryNameById[String(c.category_id)] || "—"}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">{c.payment_method}</td>
                            <td className="py-3 px-4 font-medium whitespace-nowrap">
                              {currCode} {c.amount}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">{c.status}</td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {matchedReceipt ? (
                                <button
                                  type="button"
                                  onClick={() => handleOpenPrintableReceipt(c, matchedReceipt)}
                                  className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                                >
                                  {matchedReceipt.receipt_number || "View Receipt"}
                                </button>
                              ) : (
                                <span className="text-xs text-emerald-700/70">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === "departments" && (
            <section className="space-y-6">
              {workspaceDeptId && activeWorkspaceDept ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold uppercase text-emerald-700">
                        {canManageDeptWorkspace(activeWorkspaceDept.id)
                          ? "Department Workspace"
                          : "Department Workspace (View Only)"}
                      </span>
                      <h2 className="text-xl font-bold text-emerald-950">
                        {activeWorkspaceDept.name}
                      </h2>
                      <p className="text-sm text-emerald-800/80">
                        {activeWorkspaceDept.description ||
                          (canManageDeptWorkspace(activeWorkspaceDept.id)
                            ? "Manage department members, events, and projects."
                            : "View department members, events, and projects.")}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {canManageDeptWorkspace(activeWorkspaceDept.id) && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              openCreateEventModal(
                                String(activeWorkspaceDept.id),
                                String(activeWorkspaceDept.branch_id || "")
                              )
                            }
                            className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                          >
                            Create Department Event
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAssignDeptId(String(activeWorkspaceDept.id));
                              setDeptModalMode("assign");
                            }}
                            className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                          >
                            Assign Member / Role
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setProjectDeptId(String(activeWorkspaceDept.id));
                              if (activeWorkspaceDept.branch_id) {
                                setProjectBranchId(String(activeWorkspaceDept.branch_id));
                              }
                              setDeptModalMode("project");
                            }}
                            className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                          >
                            New Project / Cause
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={handleExitDepartmentWorkspace}
                        className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                      >
                        ← All Departments
                      </button>
                    </div>
                  </div>

                  {deptMsg && (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                      {deptMsg}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                      <h3 className="font-semibold text-base text-emerald-950">
                        Department Members ({sortedWorkspaceMembers.length})
                      </h3>
                      {sortedWorkspaceMembers.length === 0 ? (
                        <p className="text-sm text-emerald-800/70">No members assigned yet.</p>
                      ) : (
                        <div className="divide-y divide-emerald-50 text-sm">
                          {sortedWorkspaceMembers.map((dm) => (
                            <div
                              key={dm.member_id}
                              className="py-2 flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-medium text-emerald-950">{dm.full_name}</div>
                                <div className="text-xs text-emerald-700">{dm.phone || "—"}</div>
                              </div>
                              <span className="px-2.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-xs font-medium">
                                {dm.role}
                                {dm.is_primary ? " • Primary" : ""}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                      <h3 className="font-semibold text-base text-emerald-950">
                        Department Events ({sortedWorkspaceEvents.length})
                      </h3>
                      {sortedWorkspaceEvents.length === 0 ? (
                        <p className="text-sm text-emerald-800/70">
                          No events for this department yet.
                        </p>
                      ) : (
                        <div className="divide-y divide-emerald-50 text-sm">
                          {sortedWorkspaceEvents.map((ev) => (
                            <div
                              key={ev.id}
                              className="py-2 flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="font-medium text-emerald-950">{ev.title}</div>
                                <div className="text-xs text-emerald-700">
                                  {ev.event_date}
                                  {ev.start_time ? ` • ${ev.start_time}` : ""} • {ev.event_type}
                                </div>
                              </div>
                              {canManageDeptWorkspace(activeWorkspaceDept.id) && (
                                <span className="text-xs font-semibold text-emerald-900">
                                  {ev.attendance_count ?? 0} checked in
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                    <h3 className="font-semibold text-base text-emerald-950">
                      Department Projects / Causes
                    </h3>
                    {deptCauses.filter(
                      (c) => String(c.department_id) === String(activeWorkspaceDept.id)
                    ).length === 0 ? (
                      <p className="text-sm text-emerald-800/70">
                        No projects for this department yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-emerald-50 text-sm">
                        {deptCauses
                          .filter((c) => String(c.department_id) === String(activeWorkspaceDept.id))
                          .map((c) => {
                            const projCurr = getBranchCurrency(c.branch_id, c.currency);
                            return (
                              <div
                                key={c.id}
                                className="py-2 flex items-center justify-between gap-2"
                              >
                                <div>
                                  <div className="font-medium text-emerald-950">{c.title}</div>
                                  {c.description && (
                                    <div className="text-xs text-emerald-700">{c.description}</div>
                                  )}
                                </div>
                                <span className="text-xs font-semibold text-emerald-900">
                                  {projCurr} {c.collected_amount ?? "0.00"} /{" "}
                                  {c.target_amount ?? "0.00"}
                                </span>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-emerald-950">Departments & Projects</h2>
                      <p className="text-sm text-emerald-800/80">
                        {isAnyDeptLeader || canWriteDepartments
                          ? "View existing departments, open department workspaces, assign roles, and track departmental projects."
                          : "View your assigned department workspace, members, events, and projects."}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {canWriteDepartments && (
                        <button
                          type="button"
                          onClick={() => setDeptModalMode("create")}
                          className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                        >
                          Create Department
                        </button>
                      )}
                      {canAssignDeptRoles && (
                        <button
                          type="button"
                          onClick={() => setDeptModalMode("assign")}
                          className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                        >
                          Assign Role
                        </button>
                      )}
                      {(canWriteDepartments || isAnyDeptLeader) && (
                        <button
                          type="button"
                          onClick={() => setDeptModalMode("project")}
                          className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                        >
                          New Project / Cause
                        </button>
                      )}
                    </div>
                  </div>

                  {deptMsg && (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                      {deptMsg}
                    </div>
                  )}

                  <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
                        <tr>
                          <th className="py-3 px-4 whitespace-nowrap">Department</th>
                          <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                          <th className="py-3 px-4 whitespace-nowrap">Description</th>
                          <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-emerald-50">
                        {departments.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-6 px-4 text-center text-emerald-800/70">
                              No departments available yet.
                            </td>
                          </tr>
                        ) : (
                          departments.map((d) => (
                            <tr key={d.id} className="hover:bg-emerald-50/40">
                              <td className="py-3 px-4 font-medium whitespace-nowrap">
                                <span>{d.name}</span>
                                {leaderDeptIds.has(String(d.id)) ? (
                                  <span className="ml-2 text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                    Department Leader
                                  </span>
                                ) : (
                                  !isGlobalAdmin && (
                                    <span className="ml-2 text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                                      View Only
                                    </span>
                                  )
                                )}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                {branchNameById[String(d.branch_id)] || "—"}
                              </td>
                              <td className="py-3 px-4">{d.description || "—"}</td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleEnterDepartmentWorkspace(d)}
                                  className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                                >
                                  Open Workspace
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {deptCauses.length > 0 && (
                    <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                      <h3 className="font-semibold text-base text-emerald-950">
                        Department Projects & Causes
                      </h3>
                      <div className="divide-y divide-emerald-50 text-sm">
                        {deptCauses
                          .filter(
                            (c) =>
                              isGlobalAdmin ||
                              assignedDeptIds.has(String(c.department_id))
                          )
                          .map((c) => {
                            const projCurr = getBranchCurrency(c.branch_id, c.currency);
                            return (
                              <div
                                key={c.id}
                                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                              >
                                <div>
                                  <span className="font-medium text-emerald-950">{c.title}</span>
                                  <span className="text-xs text-emerald-700 ml-2">
                                    {c.department_name ||
                                      branchNameById[String(c.department_id)] ||
                                      "Department"}
                                  </span>
                                  {c.description && (
                                    <p className="text-xs text-emerald-800/75 mt-0.5">
                                      {c.description}
                                    </p>
                                  )}
                                </div>
                                <div className="text-right text-xs">
                                  <span className="font-semibold text-emerald-900">
                                    {projCurr} {c.collected_amount ?? "0.00"} /{" "}
                                    {c.target_amount ?? "0.00"}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Create Department Modal */}
              {deptModalMode === "create" && canWriteDepartments && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleCreateDepartment}
                    className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-base text-emerald-950">Create Department</h3>
                      <button
                        type="button"
                        onClick={() => setDeptModalMode(null)}
                        className="text-xs text-emerald-700 underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Branch</label>
                      <select
                        required
                        value={newDeptBranchId}
                        onChange={(e) => setNewDeptBranchId(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      >
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Department Name
                      </label>
                      <input
                        type="text"
                        required
                        value={newDeptName}
                        onChange={(e) => setNewDeptName(e.target.value)}
                        placeholder="e.g., Choir, Ushering, Media"
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Description
                      </label>
                      <input
                        type="text"
                        value={newDeptDesc}
                        onChange={(e) => setNewDeptDesc(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setDeptModalMode(null)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        Create Department
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Assign Department Role Modal */}
              {deptModalMode === "assign" && canAssignDeptRoles && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleAssignDeptRole}
                    className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-base text-emerald-950">
                        Assign Department Role
                      </h3>
                      <button
                        type="button"
                        onClick={() => setDeptModalMode(null)}
                        className="text-xs text-emerald-700 underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Member</label>
                      <select
                        value={assignMemberId}
                        onChange={(e) => setAssignMemberId(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      >
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.first_name} {m.last_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Department
                        </label>
                        <select
                          value={assignDeptId}
                          onChange={(e) => setAssignDeptId(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          {departments
                            .filter((d) => isGlobalAdmin || leaderDeptIds.has(String(d.id)))
                            .map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Role</label>
                        <select
                          value={assignDeptRole}
                          onChange={(e) => setAssignDeptRole(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          <option value="hod">HOD</option>
                          <option value="assistant_hod">Assistant HOD</option>
                          <option value="coordinator">Coordinator</option>
                          <option value="member">Member</option>
                        </select>
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-emerald-900">
                      <input
                        type="checkbox"
                        checked={assignPrimary}
                        onChange={(e) => setAssignPrimary(e.target.checked)}
                      />
                      <span>Set as primary department</span>
                    </label>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setDeptModalMode(null)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                      >
                        Save Assignment
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Create Department Project / Cause Modal */}
              {deptModalMode === "project" && (canWriteDepartments || isAnyDeptLeader) && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleCreateDepartmentProject}
                    className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-base text-emerald-950">
                        Create Department Project
                      </h3>
                      <button
                        type="button"
                        onClick={() => setDeptModalMode(null)}
                        className="text-xs text-emerald-700 underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Branch</label>
                        <select
                          required
                          value={projectBranchId}
                          onChange={(e) => setProjectBranchId(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Department
                        </label>
                        <select
                          required
                          value={projectDeptId}
                          onChange={(e) => setProjectDeptId(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          {departments
                            .filter((d) => isGlobalAdmin || leaderDeptIds.has(String(d.id)))
                            .map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Project Title
                      </label>
                      <input
                        type="text"
                        required
                        value={projectTitle}
                        onChange={(e) => setProjectTitle(e.target.value)}
                        placeholder="e.g., Sound System Upgrade"
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Target Amount ({getBranchCurrency(projectBranchId)})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={projectTarget}
                        onChange={(e) => setProjectTarget(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Description
                      </label>
                      <textarea
                        rows={2}
                        value={projectDesc}
                        onChange={(e) => setProjectDesc(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setDeptModalMode(null)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        Save Project
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </section>
          )}

          {activeTab === "events" && (
            <section className="space-y-6">
              {!isStaffCheckInOperator ? (
                <>
                  <div>
                    <h2 className="text-xl font-bold text-emerald-950">Events</h2>
                    <p className="text-sm text-emerald-800/80">
                      Upcoming and past church events. Your attendance updates automatically to
                      Attended or Missed once an event&apos;s date and time pass.
                    </p>
                  </div>

                  <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
                        <tr>
                          <th className="py-3 px-4 whitespace-nowrap">Event</th>
                          <th className="py-3 px-4 whitespace-nowrap">Date & Time</th>
                          <th className="py-3 px-4 whitespace-nowrap">Type</th>
                          <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                          <th className="py-3 px-4 text-right whitespace-nowrap">My Attendance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-emerald-50">
                        {sortedEvents.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 px-4 text-center text-emerald-800/70">
                              No events scheduled yet.
                            </td>
                          </tr>
                        ) : (
                          sortedEvents.map((ev) => {
                            const recordedStatus = (
                              memberAttendanceByEventId[String(ev.id)] || ""
                            ).toLowerCase();
                            const isAttended =
                              recordedStatus === "present" ||
                              recordedStatus === "late" ||
                              recordedStatus === "attended";
                            const elapsed = hasEventElapsed(ev);

                            let badgeLabel = "Upcoming";
                            let badgeClass = "bg-emerald-50 text-emerald-800";
                            if (isAttended) {
                              badgeLabel =
                                recordedStatus === "late" ? "Attended (Late)" : "Attended";
                              badgeClass = "bg-emerald-100 text-emerald-900";
                            } else if (recordedStatus === "excused") {
                              badgeLabel = "Excused";
                              badgeClass = "bg-amber-50 text-amber-800";
                            } else if (elapsed) {
                              badgeLabel = "Missed";
                              badgeClass = "bg-rose-50 text-rose-700";
                            }

                            return (
                              <tr key={ev.id} className="hover:bg-emerald-50/40">
                                <td className="py-3 px-4 font-medium whitespace-nowrap">
                                  {ev.title}
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  {ev.event_date}
                                  {ev.start_time ? ` • ${ev.start_time}` : ""}
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">{ev.event_type}</td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  {branchNameById[String(ev.branch_id)] || "—"}
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <span
                                    className={`inline-block text-xs font-semibold px-2.5 py-0.5 rounded-full ${badgeClass}`}
                                  >
                                    {badgeLabel}
                                  </span>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-emerald-950">Events & Attendance</h2>
                      <p className="text-sm text-emerald-800/80">
                        View scheduled events (newest first), scan member QR codes with front/back
                        camera, share usher check-in links, and follow up on truant members.
                      </p>
                    </div>
                    {canWriteEvents && (
                      <button
                        type="button"
                        onClick={() => openCreateEventModal("", "")}
                        className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
                      >
                        Create Event
                      </button>
                    )}
                  </div>

                  {attendanceMsg && (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-all">
                      {attendanceMsg}
                    </div>
                  )}

                  <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
                        <tr>
                          <th className="py-3 px-4 whitespace-nowrap">Event</th>
                          <th className="py-3 px-4 whitespace-nowrap">Date</th>
                          <th className="py-3 px-4 whitespace-nowrap">Type</th>
                          <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                          <th className="py-3 px-4 text-right whitespace-nowrap">Attendance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-emerald-50">
                        {sortedEvents.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 px-4 text-center text-emerald-800/70">
                              No events scheduled yet.
                            </td>
                          </tr>
                        ) : (
                          sortedEvents.map((ev) => (
                            <tr
                              key={ev.id}
                              onClick={() => loadEventsAndAttendance(String(ev.id))}
                              className={`cursor-pointer hover:bg-emerald-50/40 ${
                                String(selectedEventId) === String(ev.id) ? "bg-emerald-50/60" : ""
                              }`}
                            >
                              <td className="py-3 px-4 font-medium whitespace-nowrap">
                                {ev.title}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                {ev.event_date}
                                {ev.start_time ? ` • ${ev.start_time}` : ""}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">{ev.event_type}</td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                {branchNameById[String(ev.branch_id)] || "—"}
                              </td>
                              <td className="py-3 px-4 text-right font-semibold whitespace-nowrap">
                                {ev.attendance_count ?? 0}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {selectedEventId && (
                    <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold text-base text-emerald-950">
                          Event Check-In & Attendees ({eventAttendance.length})
                        </h3>
                        <div className="flex flex-wrap items-center gap-2">
                          {selectedEventObj?.qr_token && (
                            <button
                              type="button"
                              onClick={() => handleCopyUsherCheckInLink(selectedEventObj)}
                              className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                            >
                              Copy Usher Check-In Link
                            </button>
                          )}
                          <select
                            value={selectedEventId}
                            onChange={(e) => loadEventsAndAttendance(e.target.value)}
                            className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm"
                          >
                            {sortedEvents.map((ev) => (
                              <option key={ev.id} value={ev.id}>
                                {ev.title} ({ev.event_date})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-emerald-100">
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <label className="block text-xs font-medium text-emerald-900">
                              QR Code Check-In
                            </label>
                            <button
                              type="button"
                              onClick={() => setQrCameraOpen((v) => !v)}
                              className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                            >
                              {qrCameraOpen ? "Close Camera" : "Scan with Camera"}
                            </button>
                          </div>

                          <CameraQrScanner
                            active={qrCameraOpen}
                            onDetected={submitScannedQrPayload}
                            onStop={() => setQrCameraOpen(false)}
                          />

                          <form onSubmit={handleScanMemberQr} className="flex gap-2">
                            <input
                              type="text"
                              value={memberQrPayloadInput}
                              onChange={(e) => setMemberQrPayloadInput(e.target.value)}
                              placeholder="Camera auto-fills or use scanner..."
                              className="flex-1 border border-emerald-200 rounded-lg px-3 py-1.5 text-xs"
                            />
                            <select
                              value={scanStatus}
                              onChange={(e) => setScanStatus(e.target.value)}
                              className="border border-emerald-200 rounded-lg px-2 py-1.5 text-xs"
                            >
                              <option value="present">Present</option>
                              <option value="late">Late</option>
                              <option value="excused">Excused</option>
                            </select>
                            <button
                              type="submit"
                              className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                            >
                              Check In
                            </button>
                          </form>
                        </div>

                        <form onSubmit={handleRecordManualAttendance} className="space-y-2">
                          <label className="block text-xs font-medium text-emerald-900">
                            Manual Attendance Check-In
                          </label>
                          <div className="flex gap-2">
                            <select
                              value={manualMemberId}
                              onChange={(e) => setManualMemberId(e.target.value)}
                              className="flex-1 border border-emerald-200 rounded-lg px-2 py-1.5 text-xs"
                            >
                              {members.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.first_name} {m.last_name}
                                </option>
                              ))}
                            </select>
                            <select
                              value={manualStatus}
                              onChange={(e) => setManualStatus(e.target.value)}
                              className="border border-emerald-200 rounded-lg px-2 py-1.5 text-xs"
                            >
                              <option value="present">Present</option>
                              <option value="late">Late</option>
                              <option value="excused">Excused</option>
                            </select>
                            <button
                              type="submit"
                              className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                            >
                              Record
                            </button>
                          </div>
                        </form>
                      </div>

                      {/* All Attendees List for Selected Event */}
                      <div className="border-t border-emerald-100 pt-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-emerald-900">
                            Event Attendees ({filteredAttendees.length})
                          </span>
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={attendeeSearch}
                              onChange={(e) => setAttendeeSearch(e.target.value)}
                              placeholder="Search attendee name or phone..."
                              className="border border-emerald-200 rounded-lg px-2.5 py-1 text-xs"
                            />
                            <select
                              value={attendeeStatusFilter}
                              onChange={(e) => setAttendeeStatusFilter(e.target.value)}
                              className="border border-emerald-200 rounded-lg px-2 py-1 text-xs"
                            >
                              <option value="">All Statuses</option>
                              <option value="present">Present</option>
                              <option value="late">Late</option>
                              <option value="excused">Excused</option>
                            </select>
                          </div>
                        </div>

                        <div className="divide-y divide-emerald-50 text-sm">
                          {filteredAttendees.length === 0 ? (
                            <p className="py-3 text-emerald-800/70">
                              No attendance records for this event yet.
                            </p>
                          ) : (
                            filteredAttendees.map((rec) => (
                              <div
                                key={rec.id}
                                className="py-2 flex items-center justify-between gap-2"
                              >
                                <div>
                                  <span className="font-medium">{rec.member_name}</span>
                                  {rec.member_phone && (
                                    <span className="text-xs text-emerald-800 ml-2">
                                      {rec.member_phone}
                                    </span>
                                  )}
                                  <span className="text-xs text-emerald-700 ml-2">
                                    {rec.check_in_method} • {rec.status}
                                  </span>
                                </div>
                                <span className="text-xs text-emerald-700">{rec.checked_in_at}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Attendance Tracking & Truant Members Follow-Up */}
                  {isGlobalAdmin && (
                    <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-semibold text-base text-emerald-950">
                            Attendance Tracking & Truancy Follow-Up
                          </h3>
                          <p className="text-xs text-emerald-800/80">
                            Active members who missed consecutive events and need follow-up.
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <label className="text-xs text-emerald-800">Missed streak ≥</label>
                          <select
                            value={truancyStreakFilter}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setTruancyStreakFilter(val);
                              loadTruancyMembers(val);
                            }}
                            className="border border-emerald-200 rounded-lg px-2.5 py-1 text-xs bg-white"
                          >
                            <option value={1}>1 event</option>
                            <option value={2}>2 events</option>
                            <option value={3}>3 events</option>
                            <option value={4}>4+ events</option>
                          </select>
                        </div>
                      </div>

                      {truantMembers.length === 0 ? (
                        <p className="text-sm text-emerald-800/70 py-2">
                          No truant members match a streak of {truancyStreakFilter} or more missed
                          events.
                        </p>
                      ) : (
                        <div className="divide-y divide-emerald-50 text-sm">
                          {truantMembers.map((tm) => (
                            <div
                              key={tm.member_id}
                              className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                            >
                              <div>
                                <span className="font-medium text-emerald-950">{tm.full_name}</span>
                                <span className="text-xs text-emerald-800 ml-2">{tm.phone}</span>
                                <span className="ml-2 text-xs font-medium px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                                  Missed {tm.missed_streak} in a row
                                </span>
                                <span className="block text-xs text-emerald-700 mt-0.5">
                                  Last attended: {tm.last_attended_date || "No prior check-in"}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleFollowUpTruantMember(tm)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                              >
                                Follow Up (Welfare)
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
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
                        placeholder="e.g., 08:00 AM"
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

          {activeTab === "welfare" && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Welfare & Care</h2>
                  <p className="text-sm text-emerald-800/80">
                    View existing welfare reports and submit new care cases in a modal.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWelfareModalOpen(true)}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
                >
                  New Welfare Report
                </button>
              </div>

              {welfareMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  {welfareMsg}
                </div>
              )}

              <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                {welfareReports.length === 0 ? (
                  <p className="text-sm text-emerald-800/70">No welfare reports recorded yet.</p>
                ) : (
                  <div className="divide-y divide-emerald-50 text-sm">
                    {welfareReports.map((w) => (
                      <div key={w.id} className="py-3 flex items-start justify-between gap-3">
                        <div>
                          <div className="font-medium">{w.summary}</div>
                          {w.details && (
                            <p className="text-xs text-emerald-800/75 mt-0.5">{w.details}</p>
                          )}
                        </div>
                        <span className="text-xs font-medium px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                          {w.wellbeing_status || w.status || "open"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {welfareModalOpen && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleCreateWelfareReport}
                    className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-xl w-full p-6 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-base text-emerald-950">
                        Submit Welfare Report
                      </h3>
                      <button
                        type="button"
                        onClick={() => setWelfareModalOpen(false)}
                        className="text-xs text-emerald-700 underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Branch</label>
                        <select
                          required
                          value={welfareBranchId}
                          onChange={(e) => setWelfareBranchId(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Member (Optional)
                        </label>
                        <select
                          value={welfareMemberId}
                          onChange={(e) => setWelfareMemberId(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          <option value="">General / Unlinked</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.first_name} {m.last_name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Wellbeing Status
                        </label>
                        <select
                          value={wellbeingStatus}
                          onChange={(e) => setWellbeingStatus(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          <option value="needs_support">Needs Support</option>
                          <option value="hospitalized">Hospitalized</option>
                          <option value="bereavement">Bereavement</option>
                          <option value="stable">Stable</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Summary</label>
                      <input
                        type="text"
                        required
                        value={welfareSummary}
                        onChange={(e) => setWelfareSummary(e.target.value)}
                        placeholder="Brief summary of welfare need or update"
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Details (Optional)
                      </label>
                      <textarea
                        rows={2}
                        value={welfareDetails}
                        onChange={(e) => setWelfareDetails(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setWelfareModalOpen(false)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        Save Welfare Report
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </section>
          )}

          {activeTab === "branches" && canManageBranchesAndChurch && (
            <section className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-emerald-950">
                  Branches, Subscription & Settings
                </h2>
                <p className="text-sm text-emerald-800/80">
                  Manage church branches and branch currencies, subscription status, and
                  organization profile.
                </p>
              </div>

              {branchSettingsMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  {branchSettingsMsg}
                </div>
              )}

              {/* Organization Subscription Card (Tenant View Only) */}
              <form
                onSubmit={handleSaveBillingAndExemption}
                className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-base text-emerald-950">
                      Organization Subscription
                    </h3>
                    <p className="text-xs text-emerald-800/80">
                      Current status:{" "}
                      <span className="font-semibold uppercase">
                        {church?.is_exempt ? "Exempt" : church?.billing_status || "active"}
                      </span>{" "}
                      • Plan:{" "}
                      <span className="font-semibold">{church?.plan_name || "pilot"}</span>
                    </p>
                  </div>
                  {church?.is_exempt && (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900">
                      Exempt
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Plan Tier</label>
                    <select
                      value={planNameInput}
                      onChange={(e) => setPlanNameInput(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                    >
                      <option value="pilot">Pilot</option>
                      <option value="growth">Growth</option>
                      <option value="enterprise">Enterprise</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">
                      Billing Status
                    </label>
                    <select
                      disabled={Boolean(church?.is_exempt)}
                      value={billingStatusInput}
                      onChange={(e) => setBillingStatusInput(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-emerald-50"
                    >
                      <option value="active">Active</option>
                      <option value="trialing">Trialing</option>
                      <option value="past_due">Past Due</option>
                      <option value="suspended">Suspended</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  Save Subscription Settings
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <form
                  onSubmit={handleSaveChurchSettings}
                  className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3"
                >
                  <h3 className="font-semibold text-base text-emerald-950">
                    Organization Settings
                  </h3>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">
                      Church Name
                    </label>
                    <input
                      type="text"
                      required
                      value={churchNameInput}
                      onChange={(e) => setChurchNameInput(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Default Currency
                      </label>
                      <input
                        type="text"
                        required
                        value={churchCurrencyInput}
                        onChange={(e) => setChurchCurrencyInput(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Timezone</label>
                      <input
                        type="text"
                        value={churchTimezoneInput}
                        onChange={(e) => setChurchTimezoneInput(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Address</label>
                    <input
                      type="text"
                      value={churchAddressInput}
                      onChange={(e) => setChurchAddressInput(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Phone</label>
                    <input
                      type="text"
                      value={churchPhoneInput}
                      onChange={(e) => setChurchPhoneInput(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
                  >
                    Save Organization Settings
                  </button>
                </form>

                <form
                  onSubmit={handleCreateBranch}
                  className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3"
                >
                  <h3 className="font-semibold text-base text-emerald-950">Create Branch</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-emerald-800">
                        Branch Name
                      </label>
                      <input
                        type="text"
                        required
                        value={newBranchName}
                        onChange={(e) => setNewBranchName(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Currency
                      </label>
                      <input
                        type="text"
                        required
                        value={newBranchCurrency}
                        onChange={(e) => setNewBranchCurrency(e.target.value)}
                        placeholder="GHS, USD, GBP"
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Address</label>
                    <input
                      type="text"
                      value={newBranchAddress}
                      onChange={(e) => setNewBranchAddress(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Phone</label>
                    <input
                      type="text"
                      value={newBranchPhone}
                      onChange={(e) => setNewBranchPhone(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-emerald-900">
                    <input
                      type="checkbox"
                      checked={newBranchIsMain}
                      onChange={(e) => setNewBranchIsMain(e.target.checked)}
                    />
                    <span>Set as main branch</span>
                  </label>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
                  >
                    Create Branch
                  </button>
                </form>
              </div>

              <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                <h3 className="font-semibold text-base text-emerald-950">
                  Branches & Currencies
                </h3>
                <div className="divide-y divide-emerald-50 text-sm">
                  {branches.map((b) => {
                    const bCurr = (b.currency || churchCurrencyInput || "GHS").toUpperCase();
                    const isEditingCurr = String(editingBranchId) === String(b.id);
                    return (
                      <div
                        key={b.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <span className="font-medium">{b.name}</span>
                          <span className="ml-2 text-xs font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">
                            {bCurr}
                          </span>
                          {b.is_main && (
                            <span className="ml-2 text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                              Main Branch
                            </span>
                          )}
                          {b.address && (
                            <span className="block text-xs text-emerald-700">{b.address}</span>
                          )}
                        </div>

                        {isEditingCurr ? (
                          <form onSubmit={handleUpdateBranchCurrency} className="flex items-center gap-2">
                            <input
                              type="text"
                              required
                              value={editBranchCurrency}
                              onChange={(e) => setEditBranchCurrency(e.target.value)}
                              className="w-24 border border-emerald-200 rounded-lg px-2 py-1 text-xs uppercase"
                            />
                            <button
                              type="submit"
                              className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingBranchId("")}
                              className="px-2 py-1 rounded border border-emerald-200 text-xs"
                            >
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <div className="flex items-center gap-3">
                            <span className="text-xs text-emerald-800">{b.status}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBranchId(String(b.id));
                                setEditBranchCurrency(bCurr);
                              }}
                              className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                            >
                              Edit Currency
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {activeTab === "contributions" && canViewAllContributions && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Contributions & Categories</h2>
                  <p className="text-sm text-emerald-800/80">
                    Filter by member or category, manage giving categories, and record entries in a
                    modal.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canManageCategories && (
                    <button
                      type="button"
                      onClick={() => setContribModalMode("category")}
                      className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                    >
                      Add Category
                    </button>
                  )}
                  {canWriteContributions && (
                    <button
                      type="button"
                      onClick={handleOpenRecordContributionModal}
                      className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                    >
                      Record Contribution
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 bg-white rounded-xl border border-emerald-100 p-3">
                <select
                  value={contribMemberFilter}
                  onChange={(e) => {
                    const mId = e.target.value;
                    setContribMemberFilter(mId);
                    loadContributionsData({ memberId: mId });
                  }}
                  className="border border-emerald-200 rounded-lg px-3 py-1.5 text-xs bg-white"
                >
                  <option value="">All Members</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.first_name} {m.last_name}
                    </option>
                  ))}
                </select>

                <select
                  value={contribCategoryFilter}
                  onChange={(e) => {
                    const cId = e.target.value;
                    setContribCategoryFilter(cId);
                    loadContributionsData({ categoryId: cId });
                  }}
                  className="border border-emerald-200 rounded-lg px-3 py-1.5 text-xs bg-white"
                >
                  <option value="">All Categories</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>

                {(contribMemberFilter || contribCategoryFilter) && (
                  <button
                    type="button"
                    onClick={() => {
                      setContribMemberFilter("");
                      setContribCategoryFilter("");
                      loadContributionsData({ memberId: "", categoryId: "" });
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-emerald-200 text-xs text-emerald-800 hover:bg-emerald-50"
                  >
                    Clear Filters
                  </button>
                )}
              </div>

              {contribMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  {contribMsg}
                </div>
              )}

              {categories.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {categories.map((cat) => (
                    <span
                      key={cat.id}
                      className="text-xs font-medium px-2.5 py-1 rounded-full bg-white border border-emerald-200 text-emerald-900"
                    >
                      {cat.name}
                    </span>
                  ))}
                </div>
              )}

              <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
                    <tr>
                      <th className="py-3 px-4 whitespace-nowrap">Date</th>
                      <th className="py-3 px-4 whitespace-nowrap">Contributor</th>
                      <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                      <th className="py-3 px-4 whitespace-nowrap">Category</th>
                      <th className="py-3 px-4 whitespace-nowrap">Method</th>
                      <th className="py-3 px-4 whitespace-nowrap">Amount</th>
                      <th className="py-3 px-4 whitespace-nowrap">Status</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-50">
                    {contributions.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-6 px-4 text-center text-emerald-800/70">
                          No contributions match the current filter.
                        </td>
                      </tr>
                    ) : (
                      contributions.map((c) => {
                        const currCode = getBranchCurrency(c.branch_id, c.currency);
                        return (
                          <tr key={c.id} className="hover:bg-emerald-50/40">
                            <td className="py-3 px-4 whitespace-nowrap">{c.transaction_date}</td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              {c.contributor_name || c.member_name || "Whole Church"}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              {branchNameById[String(c.branch_id)] || "—"}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              {c.category_name || categoryNameById[String(c.category_id)] || "—"}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">{c.payment_method}</td>
                            <td className="py-3 px-4 font-medium whitespace-nowrap">
                              {currCode} {c.amount}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">{c.status}</td>
                            <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                              {hasPermission("receipts.view") && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenPrintableReceipt(c, c.receipt || null)}
                                  className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                                >
                                  Receipt
                                </button>
                              )}
                              {canVoidContributions && c.status !== "voided" && (
                                <button
                                  type="button"
                                  onClick={() => handleVoidContribution(c)}
                                  className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-xs font-medium hover:bg-rose-100"
                                >
                                  Void
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Record Contribution Modal */}
              {contribModalMode === "record" && canWriteContributions && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleCreateContribution}
                    className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-base text-emerald-950">
                        Record Contribution
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setMemberDropdownOpen(false);
                          setContribModalMode(null);
                        }}
                        className="text-xs text-emerald-700 underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Branch</label>
                        <select
                          required
                          value={contribBranchId}
                          onChange={(e) => setContribBranchId(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.currency || church?.currency || "GHS"})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Category
                        </label>
                        <select
                          required
                          value={contribCategoryId}
                          onChange={(e) => setContribCategoryId(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div ref={memberDropdownRef} className="relative">
                        <label className="block text-xs font-medium text-emerald-800">
                          Member / Whole Church
                        </label>
                        <button
                          type="button"
                          onClick={() => setMemberDropdownOpen((open) => !open)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white text-left flex items-center justify-between gap-2"
                        >
                          <span className="truncate">
                            {selectedContribMember
                              ? `${selectedContribMember.first_name} ${selectedContribMember.last_name}`
                              : "Whole Church"}
                          </span>
                          <span className="text-xs text-emerald-700">▾</span>
                        </button>

                        {memberDropdownOpen && (
                          <div className="absolute z-30 mt-1 w-full bg-white border border-emerald-200 rounded-lg shadow-lg p-2 space-y-1.5">
                            <input
                              type="text"
                              value={memberDropdownSearch}
                              onChange={(e) => setMemberDropdownSearch(e.target.value)}
                              placeholder="Type to search member..."
                              autoFocus
                              className="w-full border border-emerald-200 rounded-md px-2.5 py-1.5 text-xs focus:outline-none focus:border-emerald-500"
                            />
                            <div className="max-h-44 overflow-y-auto divide-y divide-emerald-50 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  setContribMemberId("");
                                  setMemberDropdownOpen(false);
                                }}
                                className={`w-full text-left px-2.5 py-1.5 rounded font-medium hover:bg-emerald-50 ${
                                  !contribMemberId
                                    ? "bg-emerald-50 text-emerald-900"
                                    : "text-emerald-950"
                                }`}
                              >
                                Whole Church
                              </button>
                              {filteredDropdownMembers.length === 0 ? (
                                <div className="px-2.5 py-2 text-emerald-700/70">
                                  No matching members
                                </div>
                              ) : (
                                filteredDropdownMembers.map((m) => {
                                  const isSelected = String(m.id) === String(contribMemberId);
                                  return (
                                    <button
                                      key={m.id}
                                      type="button"
                                      onClick={() => {
                                        setContribMemberId(String(m.id));
                                        setMemberDropdownOpen(false);
                                      }}
                                      className={`w-full text-left px-2.5 py-1.5 rounded hover:bg-emerald-50 ${
                                        isSelected
                                          ? "bg-emerald-50 font-semibold text-emerald-900"
                                          : "text-emerald-950"
                                      }`}
                                    >
                                      <div>
                                        {m.first_name} {m.last_name}
                                      </div>
                                      {m.phone && (
                                        <div className="text-[11px] text-emerald-700">
                                          {m.phone}
                                        </div>
                                      )}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Contributor Label
                        </label>
                        <input
                          type="text"
                          value={contributorName}
                          onChange={(e) => setContributorName(e.target.value)}
                          placeholder={
                            contribMemberId ? "Optional override" : "Defaults to Whole Church"
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Amount ({getBranchCurrency(contribBranchId)})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={contribAmount}
                          onChange={(e) => setContribAmount(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Payment Method
                        </label>
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          <option value="cash">Cash</option>
                          <option value="mobile_money">Mobile Money</option>
                          <option value="bank_transfer">Bank Transfer</option>
                          <option value="card">Card</option>
                          <option value="cheque">Cheque</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Date</label>
                        <input
                          type="date"
                          required
                          value={transactionDate}
                          onChange={(e) => setTransactionDate(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Reference Number
                        </label>
                        <input
                          type="text"
                          value={referenceNumber}
                          onChange={(e) => setReferenceNumber(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Notes</label>
                        <input
                          type="text"
                          value={contribNotes}
                          onChange={(e) => setContribNotes(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setMemberDropdownOpen(false);
                          setContribModalMode(null);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        Save Contribution
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* Add Category Modal */}
              {contribModalMode === "category" && canManageCategories && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleCreateCategory}
                    className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-base text-emerald-950">
                        Add Contribution Category
                      </h3>
                      <button
                        type="button"
                        onClick={() => setContribModalMode(null)}
                        className="text-xs text-emerald-700 underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Category Name
                      </label>
                      <input
                        type="text"
                        required
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="e.g., Welfare Fund, Youth Ministry"
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Description (Optional)
                      </label>
                      <input
                        type="text"
                        value={newCategoryDesc}
                        onChange={(e) => setNewCategoryDesc(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setContribModalMode(null)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        Add Category
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </section>
          )}

          {activeTab === "reports" && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Reports & Audits</h2>
                  <p className="text-sm text-emerald-800/80">
                    Run contribution reports by branch and period, download CSV exports, and inspect
                    audit logs.
                  </p>
                </div>
                {hasPermission("exports.download") && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadCsv("/api/exports/contributions.csv", "contributions.csv")
                      }
                      className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium hover:bg-emerald-50"
                    >
                      Export Contributions CSV
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleDownloadCsv("/api/exports/audit-logs.csv", "audit-logs.csv")
                      }
                      className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium hover:bg-emerald-50"
                    >
                      Export Audit Logs CSV
                    </button>
                  </div>
                )}
              </div>

              {reportMsg && (
                <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-sm">{reportMsg}</div>
              )}

              {hasPermission("reports.view") && (
                <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-base text-emerald-950">
                      Contribution Report
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {canSwitchDashboardBranches && (
                        <select
                          value={reportBranchFilter}
                          onChange={(e) => {
                            const nextBr = e.target.value;
                            setReportBranchFilter(nextBr);
                            loadReportsAndAudits(nextBr);
                          }}
                          className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
                        >
                          <option value="">All Branches</option>
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.currency || church?.currency || "GHS"})
                            </option>
                          ))}
                        </select>
                      )}
                      <select
                        value={reportType}
                        onChange={(e) => setReportType(e.target.value)}
                        className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
                      >
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly (Sun–Sat)</option>
                        <option value="monthly">Monthly</option>
                        <option value="yearly">Yearly</option>
                        <option value="categories">Summary & Branches</option>
                        <option value="departments">By Department</option>
                        <option value="voided">Voided Entries</option>
                      </select>
                    </div>
                  </div>
                  <pre className="bg-emerald-50/40 border border-emerald-100 rounded-lg p-3 text-xs overflow-x-auto">
                    {JSON.stringify(reportResult, null, 2)}
                  </pre>
                </div>
              )}

              {hasPermission("audit.view") && (
                <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-base text-emerald-950">Audit Logs</h3>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={auditFilter}
                        onChange={(e) => setAuditFilter(e.target.value)}
                        placeholder="Filter by action (e.g., member.updated)"
                        className="border border-emerald-200 rounded-lg px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => loadReportsAndAudits()}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                      >
                        Apply
                      </button>
                    </div>
                  </div>

                  <div className="divide-y divide-emerald-50 text-xs">
                    {auditLogs.length === 0 ? (
                      <p className="py-4 text-emerald-800/70">No audit log entries found.</p>
                    ) : (
                      auditLogs.map((log) => (
                        <div
                          key={log.id}
                          className="py-2.5 flex items-center justify-between gap-3"
                        >
                          <div>
                            <span className="font-semibold text-emerald-950">{log.action}</span>
                            <span className="text-emerald-700 ml-2">
                              {log.table_name || "system"} • {log.created_at}
                            </span>
                          </div>
                          <span className="text-emerald-800/80 truncate max-w-md">
                            {log.new_value ? JSON.stringify(log.new_value) : ""}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {activeTab === "members" && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Members & Directory</h2>
                  <p className="text-sm text-emerald-800/80">
                    Sheet-style member directory (A–Z) with single-line rows; click View for full
                    details and actions.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                  {canWriteMembers && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleCopyMemberSignupLink(memberBranchFilter)}
                        className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-sm font-medium hover:bg-emerald-50"
                      >
                        Copy Member Signup Link
                      </button>
                      <button
                        type="button"
                        onClick={handleOpenCreateMember}
                        className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
                      >
                        Create Member
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search name, phone, email..."
                  className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
                />
                <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                  <select
                    value={memberBranchFilter}
                    onChange={(e) => setMemberBranchFilter(e.target.value)}
                    className="w-full sm:w-auto border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
                  >
                    <option value="">All Branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={memberStatusFilter}
                    onChange={(e) => setMemberStatusFilter(e.target.value)}
                    className="w-full sm:w-auto border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
                  >
                    <option value="">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                  <button
                    type="button"
                    onClick={loadMembers}
                    className="w-full sm:w-auto px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800 shrink-0"
                  >
                    Search
                  </button>
                </div>
              </div>

              {memberMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-all">
                  {memberMsg}
                </div>
              )}

              {latestCreatedInvite && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-emerald-950">
                      Member Login Link ({latestCreatedInvite.memberName}):{" "}
                    </span>
                    <a
                      href={latestCreatedInvite.inviteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline text-emerald-800 break-all"
                    >
                      {latestCreatedInvite.inviteUrl}
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyText(latestCreatedInvite.inviteUrl, "Invite link")}
                      className="px-2.5 py-1 rounded border border-emerald-300 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                    >
                      Copy Link
                    </button>
                    <button
                      type="button"
                      onClick={() => setLatestCreatedInvite(null)}
                      className="text-xs text-emerald-800 underline"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {/* Sheet-Style One-Line Member Table */}
              <div className="bg-white rounded-xl border border-emerald-200 overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead className="bg-emerald-50 border-b border-emerald-200 text-xs font-semibold text-emerald-950">
                    <tr>
                      <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">
                        Name
                      </th>
                      <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">
                        Phone
                      </th>
                      <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">
                        Email
                      </th>
                      <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">
                        Branch
                      </th>
                      <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">
                        Address
                      </th>
                      <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">
                        Status
                      </th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-100">
                    {members.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 px-4 text-center text-emerald-800/70">
                          No members found.
                        </td>
                      </tr>
                    ) : (
                      members.map((m) => {
                        const fullName = `${m.first_name || ""} ${m.last_name || ""}`.trim();
                        return (
                          <tr key={m.id} className="hover:bg-emerald-50/40">
                            <td className="py-2 px-3.5 border-r border-emerald-50 font-medium whitespace-nowrap max-w-[200px] truncate">
                              {fullName}
                            </td>
                            <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap">
                              {m.phone || "—"}
                            </td>
                            <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap max-w-[210px] truncate">
                              {m.email || "—"}
                            </td>
                            <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap">
                              {branchNameById[String(m.branch_id)] || "—"}
                            </td>
                            <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap max-w-[220px] truncate">
                              {m.address || "—"}
                            </td>
                            <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap">
                              <span
                                className={`inline-block text-xs font-medium px-2 py-0.5 rounded ${
                                  m.membership_status === "inactive"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                {m.membership_status}
                              </span>
                            </td>
                            <td className="py-2 px-3.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleViewMemberDetails(m)}
                                className="px-2.5 py-1 rounded border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                              >
                                View
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Member Details Modal */}
              {viewedMember && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <div className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-bold text-emerald-950">
                          {viewedMember.first_name} {viewedMember.last_name}
                        </h3>
                        <p className="text-xs text-emerald-700">
                          Member Details & Vital Information
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {canViewAllContributions && (
                          <button
                            type="button"
                            onClick={() => handleViewMemberContributions(viewedMember)}
                            className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                          >
                            View Contributions
                          </button>
                        )}
                        {(viewedMember.qr_payload || viewedMember.qr_token) && (
                          <button
                            type="button"
                            onClick={() => handlePrintMemberPass(viewedMember)}
                            className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                          >
                            Print QR Pass
                          </button>
                        )}
                        {canWriteMembers && (
                          <button
                            type="button"
                            onClick={() => handleGenerateInviteLink(viewedMember)}
                            className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                          >
                            Resend Invite Link
                          </button>
                        )}
                        {canWriteMembers && viewedMember.membership_status !== "inactive" && (
                          <button
                            type="button"
                            onClick={() => openMarkInactiveModal(viewedMember)}
                            className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-medium hover:bg-amber-200"
                          >
                            Mark Inactive
                          </button>
                        )}
                        {canWriteMembers && (
                          <button
                            type="button"
                            onClick={() => handleStartEditMember(viewedMember)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                          >
                            Edit Member
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setViewedMember(null)}
                          className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                        >
                          Close
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-sm pt-3 border-t border-emerald-100">
                      <div>
                        <span className="text-xs text-emerald-700 block">Branch</span>
                        <span className="font-medium">
                          {branchNameById[String(viewedMember.branch_id)] ||
                            viewedMember.branch_id ||
                            "—"}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-emerald-700 block">Phone</span>
                        <span className="font-medium">{viewedMember.phone || "—"}</span>
                      </div>
                      <div>
                        <span className="text-xs text-emerald-700 block">Email</span>
                        <span className="font-medium">{viewedMember.email || "—"}</span>
                      </div>
                      <div>
                        <span className="text-xs text-emerald-700 block">Gender</span>
                        <span className="font-medium">{viewedMember.gender || "—"}</span>
                      </div>
                      <div>
                        <span className="text-xs text-emerald-700 block">Date of Birth</span>
                        <span className="font-medium">{viewedMember.date_of_birth || "—"}</span>
                      </div>
                      <div>
                        <span className="text-xs text-emerald-700 block">Membership Status</span>
                        <span className="font-medium">
                          {viewedMember.membership_status || "active"}
                        </span>
                      </div>
                      {(viewedMember.inactive_reason ||
                        inactiveReasons[String(viewedMember.id)]) && (
                        <div className="sm:col-span-2 md:col-span-3">
                          <span className="text-xs text-emerald-700 block">Inactive Reason</span>
                          <span className="font-medium text-amber-800">
                            {viewedMember.inactive_reason ||
                              inactiveReasons[String(viewedMember.id)]}
                          </span>
                        </div>
                      )}
                      <div className="sm:col-span-2 md:col-span-3">
                        <span className="text-xs text-emerald-700 block">Address</span>
                        <span className="font-medium">{viewedMember.address || "—"}</span>
                      </div>
                      <div className="sm:col-span-2 md:col-span-3">
                        <span className="text-xs text-emerald-700 block">Departments</span>
                        <span className="font-medium">
                          {viewedMemberDepts.length > 0
                            ? viewedMemberDepts
                                .map(
                                  (d) =>
                                    `${d.department_name}${d.role ? ` (${d.role})` : ""}${
                                      d.is_primary ? " • Primary" : ""
                                    }`
                                )
                                .join(", ")
                            : "No departments assigned"}
                        </span>
                      </div>

                      <div className="sm:col-span-2 md:col-span-3 pt-2 border-t border-emerald-100 flex flex-col sm:flex-row items-start sm:items-center gap-4">
                        {(viewedMember.qr_payload || viewedMember.qr_token) && (
                          <img
                            src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(
                              viewedMember.qr_payload ||
                                `VY-MEM:${viewedMember.id}:${viewedMember.qr_token}`
                            )}`}
                            alt={`QR pass for ${viewedMember.first_name} ${viewedMember.last_name}`}
                            className="w-36 h-36 rounded-lg border border-emerald-200 bg-white p-1.5 shrink-0"
                          />
                        )}
                        <div className="space-y-2 flex-1 min-w-0">
                          <div>
                            <span className="text-xs text-emerald-700 block">
                              Member QR Pass Payload
                            </span>
                            <code className="text-xs bg-emerald-50 text-emerald-950 px-2 py-1 rounded inline-block mt-0.5 break-all">
                              {viewedMember.qr_payload ||
                                (viewedMember.qr_token
                                  ? `VY-MEM:${viewedMember.id}:${viewedMember.qr_token}`
                                  : "—")}
                            </code>
                          </div>
                          {(viewedMember.invite_url ||
                            memberInviteLinks[String(viewedMember.id)]) && (
                            <div>
                              <span className="text-xs text-emerald-700 block">
                                Member Invite / Set-Password Link
                              </span>
                              <div className="flex flex-wrap items-center gap-2 mt-1">
                                <a
                                  href={
                                    viewedMember.invite_url ||
                                    memberInviteLinks[String(viewedMember.id)]
                                  }
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-xs text-emerald-700 underline break-all"
                                >
                                  {viewedMember.invite_url ||
                                    memberInviteLinks[String(viewedMember.id)]}
                                </a>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyText(
                                      viewedMember.invite_url ||
                                        memberInviteLinks[String(viewedMember.id)],
                                      "Invite link"
                                    )
                                  }
                                  className="px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                                >
                                  Copy Link
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {inactiveTargetMember && canWriteMembers && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleConfirmMarkInactive}
                    className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
                  >
                    <div>
                      <h3 className="text-base font-bold text-emerald-950">
                        Mark Member as Inactive
                      </h3>
                      <p className="text-xs text-emerald-800 mt-1">
                        Member:{" "}
                        <span className="font-semibold">
                          {inactiveTargetMember.first_name} {inactiveTargetMember.last_name}
                        </span>
                      </p>
                    </div>

                    {inactiveError && <p className="text-xs text-rose-600">{inactiveError}</p>}

                    <div>
                      <label className="block text-xs font-medium text-emerald-900">
                        Reason for Marking Inactive (Required)
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={inactiveReasonInput}
                        onChange={(e) => setInactiveReasonInput(e.target.value)}
                        placeholder="e.g., Relocated to another city, requested transfer, or extended absence..."
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setInactiveTargetMember(null);
                          setInactiveReasonInput("");
                          setInactiveError("");
                        }}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-medium hover:bg-amber-700"
                      >
                        Confirm Inactive
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {memberModalMode && canWriteMembers && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleSaveMember}
                    className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-base text-emerald-950">
                        {memberModalMode === "edit"
                          ? "Edit Member Information"
                          : "Create New Member"}
                      </h3>
                      <button
                        type="button"
                        onClick={closeMemberModal}
                        className="px-3 py-1 rounded-lg border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          First Name
                        </label>
                        <input
                          type="text"
                          required
                          value={memberForm.first_name}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, first_name: e.target.value }))
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Last Name
                        </label>
                        <input
                          type="text"
                          required
                          value={memberForm.last_name}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, last_name: e.target.value }))
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Branch</label>
                        <select
                          required
                          value={memberForm.branch_id}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, branch_id: e.target.value }))
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Phone</label>
                        <input
                          type="text"
                          required
                          value={memberForm.phone}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, phone: e.target.value }))
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Email</label>
                        <input
                          type="email"
                          value={memberForm.email}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, email: e.target.value }))
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Membership Status
                        </label>
                        <select
                          value={memberForm.membership_status}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, membership_status: e.target.value }))
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                        </select>
                      </div>
                    </div>

                    {memberForm.membership_status === "inactive" && (
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Inactive Reason
                        </label>
                        <input
                          type="text"
                          value={memberForm.inactive_reason}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, inactive_reason: e.target.value }))
                          }
                          placeholder="Reason for inactive status"
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Gender</label>
                        <select
                          value={memberForm.gender}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, gender: e.target.value }))
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          <option value="">Select gender</option>
                          <option value="male">Male</option>
                          <option value="female">Female</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Date of Birth
                        </label>
                        <input
                          type="date"
                          value={memberForm.date_of_birth}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, date_of_birth: e.target.value }))
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Link User Account (Optional)
                        </label>
                        <select
                          value={memberForm.user_id}
                          onChange={(e) =>
                            setMemberForm((p) => ({ ...p, user_id: e.target.value }))
                          }
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                        >
                          <option value="">No linked user account</option>
                          {users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.full_name} ({u.email || u.phone || "user"})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Residential Address
                      </label>
                      <input
                        type="text"
                        value={memberForm.address}
                        onChange={(e) =>
                          setMemberForm((p) => ({ ...p, address: e.target.value }))
                        }
                        placeholder="Street, house/GPS, suburb, city"
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={closeMemberModal}
                        className="px-4 py-2 rounded-lg border border-emerald-200 text-sm font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
                      >
                        {memberModalMode === "edit" ? "Save Member Changes" : "Create Member"}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </section>
          )}

          {activeTab === "announcements" && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">
                    Newsletter & Announcements
                  </h2>
                  <p className="text-sm text-emerald-800/80">
                    Scriptures, church fliers, and updates for the congregation. Everyone can like
                    and comment.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
                  >
                    <option value="all">All Posts</option>
                    <option value="newsletter">Newsletter</option>
                    <option value="scripture">Scriptures</option>
                    <option value="flier">Fliers</option>
                    <option value="announcement">Announcements</option>
                  </select>
                  {canEditAnnouncements && (
                    <button
                      type="button"
                      onClick={openNewPostModal}
                      className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
                    >
                      New Post
                    </button>
                  )}
                </div>
              </div>

              {feedMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  {feedMsg}
                </div>
              )}

              {postModalOpen && canEditAnnouncements && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <form
                    onSubmit={handleSaveAnnouncement}
                    className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-base text-emerald-950">
                        {editingPostId
                          ? "Edit Post / Flier / Scripture"
                          : "Post Scripture, Flier, or Newsletter"}
                      </h3>
                      <button
                        type="button"
                        onClick={closePostModal}
                        className="text-xs text-emerald-700 underline"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Post Type
                        </label>
                        <select
                          value={postCategory}
                          onChange={(e) => setPostCategory(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          <option value="announcement">Announcement</option>
                          <option value="newsletter">Newsletter</option>
                          <option value="scripture">Scripture of the Week</option>
                          <option value="flier">Event Flier</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Branch Scope (Optional)
                        </label>
                        <select
                          value={postBranchId}
                          onChange={(e) => setPostBranchId(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          <option value="">All Branches (Church-Wide)</option>
                          {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Title</label>
                        <input
                          type="text"
                          required
                          value={postTitle}
                          onChange={(e) => setPostTitle(e.target.value)}
                          placeholder="e.g., Sunday Revival & Weekly Word"
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Scripture Reference
                        </label>
                        <input
                          type="text"
                          value={scriptureRef}
                          onChange={(e) => setScriptureRef(e.target.value)}
                          placeholder="e.g., Psalm 23:1-3"
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Flier Image URL or Upload
                        </label>
                        <div className="mt-1 flex gap-2">
                          <input
                            type="text"
                            value={flierUrl}
                            onChange={(e) => setFlierUrl(e.target.value)}
                            placeholder="https://... or upload image"
                            className="flex-1 border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                          />
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleFlierFileChange}
                            className="text-xs w-40"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Scripture Passage (Optional)
                      </label>
                      <textarea
                        rows={2}
                        value={scriptureText}
                        onChange={(e) => setScriptureText(e.target.value)}
                        placeholder="Paste scripture verse text..."
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-emerald-800">
                        Message / Newsletter Body
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={postBody}
                        onChange={(e) => setPostBody(e.target.value)}
                        placeholder="Write announcement or newsletter details..."
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={closePostModal}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        {editingPostId ? "Save Changes" : "Publish Post"}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              <div className="space-y-4">
                {announcements.length === 0 ? (
                  <div className="bg-white rounded-xl border border-emerald-100 p-6 text-sm text-emerald-800/70">
                    No announcements or newsletter posts yet.
                  </div>
                ) : (
                  announcements.map((post) => (
                    <article
                      key={post.id}
                      className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="inline-block text-xs uppercase font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                            {post.category}
                          </span>
                          <h3 className="text-lg font-bold mt-1 text-emerald-950">{post.title}</h3>
                          <p className="text-xs text-emerald-700">Posted by {post.author_name}</p>
                        </div>
                        {canEditAnnouncements && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => startEditingPost(post)}
                              className="px-3 py-1 rounded-lg border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteAnnouncement(post)}
                              className="px-3 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100"
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>

                      {(post.scripture_reference || post.scripture_text) && (
                        <blockquote className="border-l-4 border-emerald-500 bg-emerald-50/50 p-3 rounded-r-lg">
                          {post.scripture_reference && (
                            <div className="text-xs font-bold text-emerald-800 mb-1">
                              {post.scripture_reference}
                            </div>
                          )}
                          {post.scripture_text && (
                            <p className="text-sm italic text-emerald-950">{post.scripture_text}</p>
                          )}
                        </blockquote>
                      )}

                      {post.flier_url && (
                        <div className="rounded-lg overflow-hidden border border-emerald-100 bg-emerald-50/30">
                          <img
                            src={post.flier_url}
                            alt={post.title}
                            className="max-h-96 w-full object-contain mx-auto"
                          />
                        </div>
                      )}

                      <p className="text-sm text-emerald-950/90 whitespace-pre-line">{post.body}</p>

                      <div className="pt-2 border-t border-emerald-100 flex items-center gap-4">
                        <button
                          type="button"
                          onClick={() => handleToggleLike(post.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                            post.liked_by_me
                              ? "bg-emerald-600 border-emerald-600 text-white"
                              : "bg-white border-emerald-200 text-emerald-900 hover:bg-emerald-50"
                          }`}
                        >
                          {post.liked_by_me ? "Liked" : "Like"} ({post.likes_count})
                        </button>
                        <span className="text-xs text-emerald-700">
                          {post.comments?.length || 0} comments
                        </span>
                      </div>

                      <div className="space-y-2 pt-2">
                        {(post.comments || []).map((c) => (
                          <div
                            key={c.id}
                            className="bg-emerald-50/50 rounded-lg px-3 py-2 text-xs"
                          >
                            <span className="font-semibold text-emerald-950">{c.author_name}: </span>
                            <span className="text-emerald-900">{c.content}</span>
                          </div>
                        ))}

                        <form
                          onSubmit={(e) => handleAddComment(e, post.id)}
                          className="flex gap-2 pt-1"
                        >
                          <input
                            type="text"
                            value={commentDrafts[post.id] || ""}
                            onChange={(e) =>
                              setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                            }
                            placeholder="Write a comment..."
                            className="flex-1 border border-emerald-200 rounded-lg px-3 py-1.5 text-xs"
                          />
                          <button
                            type="submit"
                            className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                          >
                            Comment
                          </button>
                        </form>
                      </div>
                    </article>
                  ))
                )}
              </div>
            </section>
          )}

          {activeTab === "roles" && canManageRoles && (
            <section className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-emerald-950">Roles & Permissions</h2>
                <p className="text-sm text-emerald-800/80">
                  Assign system roles to users, create custom roles, and configure role permissions.
                </p>
              </div>

              {roleStatusMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  {roleStatusMsg}
                </div>
              )}

              <form
                onSubmit={handleAssignUserRole}
                className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
              >
                <h3 className="font-semibold text-base text-emerald-950">
                  Assign System Role to User
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Select User</label>
                    <select
                      value={selectedUserId}
                      onChange={(e) => onSelectUserToAssign(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    >
                      {users.length === 0 ? (
                        <option value="">No users loaded</option>
                      ) : (
                        users.map((u) => {
                          const currentRole = roles.find(
                            (r) => String(r.id) === String(u.role_id)
                          );
                          return (
                            <option key={u.id} value={u.id}>
                              {u.full_name} ({u.email || u.phone || "no contact"})
                              {currentRole ? ` — ${currentRole.name}` : ""}
                            </option>
                          );
                        })
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Assign Role</label>
                    <select
                      value={selectedUserRoleId}
                      onChange={(e) => setSelectedUserRoleId(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} {r.is_system ? "(system)" : "(custom)"}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <button
                      type="submit"
                      disabled={!selectedUserId || !selectedUserRoleId}
                      className="w-full px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
                    >
                      Assign User Role
                    </button>
                  </div>
                </div>
              </form>

              <form
                onSubmit={handleCreateCustomRole}
                className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
              >
                <h3 className="font-semibold text-base text-emerald-950">Create Custom Role</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Role Name</label>
                    <input
                      type="text"
                      required
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="e.g., media_lead or welfare_officer"
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">
                      Description
                    </label>
                    <input
                      type="text"
                      value={newRoleDesc}
                      onChange={(e) => setNewRoleDesc(e.target.value)}
                      placeholder="What this role is responsible for"
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {ALL_PERMISSIONS.map((perm) => (
                    <label
                      key={perm}
                      className="flex items-center gap-2 text-xs bg-emerald-50/50 p-2 rounded border border-emerald-100"
                    >
                      <input
                        type="checkbox"
                        checked={newRolePerms.includes(perm)}
                        onChange={() => setNewRolePerms((prev) => togglePermInList(prev, perm))}
                      />
                      <span>{perm}</span>
                    </label>
                  ))}
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
                >
                  Create Role
                </button>
              </form>

              <form
                onSubmit={handleSaveRolePermissions}
                className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
              >
                <h3 className="font-semibold text-base text-emerald-950">
                  Configure Role Permissions
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Select Role</label>
                    <select
                      value={selectedRoleId}
                      onChange={(e) => onSelectRoleToEdit(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} {r.is_system ? "(system)" : "(custom)"}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">
                      Description
                    </label>
                    <input
                      type="text"
                      value={editRoleDesc}
                      onChange={(e) => setEditRoleDesc(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {ALL_PERMISSIONS.map((perm) => (
                    <label
                      key={perm}
                      className="flex items-center gap-2 text-xs bg-emerald-50/50 p-2 rounded border border-emerald-100"
                    >
                      <input
                        type="checkbox"
                        checked={editRolePerms.includes(perm)}
                        onChange={() => setEditRolePerms((prev) => togglePermInList(prev, perm))}
                      />
                      <span>{perm}</span>
                    </label>
                  ))}
                </div>

                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
                >
                  Save Role Permissions
                </button>
              </form>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}