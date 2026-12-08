import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

const ALL_PERMISSIONS = [
  "church.manage",
  "branches.manage",
  "users.manage",
  "roles.manage",
  "members.view",
  "members.write",
  "departments.view",
  "departments.write",
  "contributions.view",
  "contributions.write",
  "contributions.void",
  "categories.manage",
  "receipts.view",
  "reports.view",
  "exports.download",
  "audit.view",
  "events.view",
  "events.write",
  "attendance.write",
  "welfare.view",
  "welfare.write",
  "announcements.view",
  "announcements.write",
];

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

function getStoredTokens() {
  return {
    accessToken: localStorage.getItem("vineyard_access_token") || "",
    refreshToken: localStorage.getItem("vineyard_refresh_token") || "",
  };
}

function storeTokens(accessToken, refreshToken) {
  if (accessToken) localStorage.setItem("vineyard_access_token", accessToken);
  if (refreshToken) localStorage.setItem("vineyard_refresh_token", refreshToken);
}

function clearTokens() {
  localStorage.removeItem("vineyard_access_token");
  localStorage.removeItem("vineyard_refresh_token");
}

function getQueryParam(name) {
  const params = new URLSearchParams(window.location.search);
  return params.get(name) || "";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function CameraQrScanner({ active, onDetected, onStop }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const lastScanRef = useRef({ value: "", ts: 0 });
  const [facingMode, setFacingMode] = useState("environment");
  const [cameraError, setCameraError] = useState("");
  const [cameraStatus, setCameraStatus] = useState("");

  useEffect(() => {
    if (!active) return undefined;

    let cancelled = false;
    setCameraError("");
    setCameraStatus("Starting camera...");

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError("Camera access is not supported in this browser or requires HTTPS.");
        setCameraStatus("");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraStatus(
          "Point camera at a member QR pass. Detection triggers automatically."
        );

        const DetectorClass = window.BarcodeDetector;
        if (!DetectorClass) {
          setCameraStatus(
            "Camera active. Automatic QR decoding requires Chrome/Edge/Android BarcodeDetector or a handheld scanner."
          );
          return;
        }

        const detector = new DetectorClass({ formats: ["qr_code"] });
        const scanLoop = async () => {
          if (cancelled) return;
          const videoEl = videoRef.current;
          if (videoEl && videoEl.readyState >= 2) {
            try {
              const codes = await detector.detect(videoEl);
              if (codes && codes.length > 0 && codes[0].rawValue) {
                const raw = codes[0].rawValue.trim();
                const now = Date.now();
                if (
                  raw &&
                  (raw !== lastScanRef.current.value ||
                    now - lastScanRef.current.ts > 3000)
                ) {
                  lastScanRef.current = { value: raw, ts: now };
                  onDetected(raw);
                }
              }
            } catch {
              // Ignore single-frame decode errors
            }
          }
          rafRef.current = requestAnimationFrame(scanLoop);
        };
        rafRef.current = requestAnimationFrame(scanLoop);
      } catch (err) {
        setCameraError(
          err?.message || "Unable to access camera. Check browser camera permissions."
        );
        setCameraStatus("");
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [active, facingMode, onDetected]);

  if (!active) return null;

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-emerald-950">
          Camera QR Scanner ({facingMode === "environment" ? "Back Camera" : "Front Camera"})
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setFacingMode((prev) => (prev === "environment" ? "user" : "environment"))
            }
            className="px-2.5 py-1 rounded border border-emerald-300 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
          >
            Switch to {facingMode === "environment" ? "Front" : "Back"} Camera
          </button>
          <button
            type="button"
            onClick={onStop}
            className="px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100"
          >
            Stop Camera
          </button>
        </div>
      </div>

      <div className="relative rounded-lg overflow-hidden bg-black max-h-64 flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className="w-full max-h-64 object-cover"
        />
      </div>

      {cameraStatus && <p className="text-xs text-emerald-800">{cameraStatus}</p>}
      {cameraError && <p className="text-xs text-rose-600">{cameraError}</p>}
    </div>
  );
}

export default function App() {
  const [tokens, setTokens] = useState(getStoredTokens);
  const [profile, setProfile] = useState(null);
  const [loadingAuth, setLoadingAuth] = useState(Boolean(getStoredTokens().accessToken));
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");

  // Public flows: "login" | "signup" | "forgot" | "reset" | "invite" | "member_signup" | "usher_checkin"
  const initialInviteToken = getQueryParam("token");
  const isSetPasswordPath = window.location.pathname.includes("set-password");
  const initialJoinChurchId = getQueryParam("join_church");
  const initialJoinBranchId = getQueryParam("join_branch");
  const initialCheckinEventId = getQueryParam("checkin_event");
  const initialCheckinToken = getQueryParam("checkin_token");

  const [authMode, setAuthMode] = useState(() => {
    if (initialCheckinEventId && initialCheckinToken) return "usher_checkin";
    if (initialJoinChurchId) return "member_signup";
    if (initialInviteToken && isSetPasswordPath) return "invite";
    if (initialInviteToken) return "reset";
    return "login";
  });

  // Login form
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  // Church Sign Up form (currency configured per branch, not on sign up)
  const [signupChurchName, setSignupChurchName] = useState("");
  const [signupBranchName, setSignupBranchName] = useState("Main Branch");
  const [signupBranchAddress, setSignupBranchAddress] = useState("");
  const [signupBranchPhone, setSignupBranchPhone] = useState("");
  const [signupAdminName, setSignupAdminName] = useState("");
  const [signupAdminEmail, setSignupAdminEmail] = useState("");
  const [signupAdminPhone, setSignupAdminPhone] = useState("");
  const [signupPassword, setSignupPassword] = useState("");

  // Member Self-Signup form (?join_church=...&join_branch=...)
  const [selfFirstName, setSelfFirstName] = useState("");
  const [selfLastName, setSelfLastName] = useState("");
  const [selfPhone, setSelfPhone] = useState("");
  const [selfEmail, setSelfEmail] = useState("");
  const [selfGender, setSelfGender] = useState("");
  const [selfDob, setSelfDob] = useState("");
  const [selfAddress, setSelfAddress] = useState("");
  const [selfSignupResult, setSelfSignupResult] = useState(null);

  // Public Usher Check-In form (?checkin_event=...&checkin_token=...)
  const [usherQrInput, setUsherQrInput] = useState("");
  const [usherStatus, setUsherStatus] = useState("present");
  const [usherCameraOpen, setUsherCameraOpen] = useState(false);
  const [usherCheckinMsg, setUsherCheckinMsg] = useState("");
  const [usherCheckinError, setUsherCheckinError] = useState("");

  // Forgot / Reset / Invite password state
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [resetTokenInput, setResetTokenInput] = useState(initialInviteToken);
  const [newPasswordInput, setNewPasswordInput] = useState("");

  // Navigation & Drawer
  const [activeTab, setActiveTab] = useState("dashboard");
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Church & Branches state
  const [church, setChurch] = useState(null);
  const [branches, setBranches] = useState([]);
  const [dashboardBranchFilter, setDashboardBranchFilter] = useState("");
  const [churchNameInput, setChurchNameInput] = useState("");
  const [churchTimezoneInput, setChurchTimezoneInput] = useState("Africa/Accra");
  const [churchAddressInput, setChurchAddressInput] = useState("");
  const [churchPhoneInput, setChurchPhoneInput] = useState("");
  const [planNameInput, setPlanNameInput] = useState("pilot");
  const [billingStatusInput, setBillingStatusInput] = useState("active");
  const [newBranchName, setNewBranchName] = useState("");
  const [newBranchCurrency, setNewBranchCurrency] = useState("GHS");
  const [newBranchAddress, setNewBranchAddress] = useState("");
  const [newBranchPhone, setNewBranchPhone] = useState("");
  const [newBranchIsMain, setNewBranchIsMain] = useState(false);
  const [editingBranchId, setEditingBranchId] = useState(null);
  const [editBranchName, setEditBranchName] = useState("");
  const [editBranchCurrency, setEditBranchCurrency] = useState("GHS");
  const [editBranchAddress, setEditBranchAddress] = useState("");
  const [editBranchPhone, setEditBranchPhone] = useState("");
  const [editBranchIsMain, setEditBranchIsMain] = useState(false);
  const [editBranchStatus, setEditBranchStatus] = useState("active");
  const [branchSettingsMsg, setBranchSettingsMsg] = useState("");

  // Dashboard state
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [dashboardCategoryFilter, setDashboardCategoryFilter] = useState("");
  const [dashboardRecentContribs, setDashboardRecentContribs] = useState([]);

  // Members Directory state
  const [members, setMembers] = useState([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberBranchFilter, setMemberBranchFilter] = useState("");
  const [memberStatusFilter, setMemberStatusFilter] = useState("");
  const [memberModalMode, setMemberModalMode] = useState(null); // null | "create" | "edit"
  const [editingMemberId, setEditingMemberId] = useState(null);
  const [memberForm, setMemberForm] = useState(EMPTY_MEMBER_FORM);
  const [viewedMember, setViewedMember] = useState(null);
  const [viewedMemberDepts, setViewedMemberDepts] = useState([]);
  const [memberInviteLinks, setMemberInviteLinks] = useState({});
  const [latestCreatedInvite, setLatestCreatedInvite] = useState(null);
  const [inactiveReasons, setInactiveReasons] = useState({});
  const [inactiveTargetMember, setInactiveTargetMember] = useState(null);
  const [inactiveReasonInput, setInactiveReasonInput] = useState("");
  const [inactiveError, setInactiveError] = useState("");
  const [memberMsg, setMemberMsg] = useState("");

  // Self-service Member Profile & Personal Giving state
  const [myMemberProfile, setMyMemberProfile] = useState(null);
  const [myMemberDepts, setMyMemberDepts] = useState([]);
  const [myContributions, setMyContributions] = useState([]);
  const [myReceipts, setMyReceipts] = useState([]);
  const [myProfileMsg, setMyProfileMsg] = useState("");
  const [myEditPhone, setMyEditPhone] = useState("");
  const [myEditEmail, setMyEditEmail] = useState("");
  const [myEditAddress, setMyEditAddress] = useState("");

  // Departments & Department Workspace state
  const [departments, setDepartments] = useState([]);
  const [deptCauses, setDeptCauses] = useState([]);
  const [deptModalMode, setDeptModalMode] = useState(null); // null | "create" | "assign" | "project"
  const [workspaceDeptId, setWorkspaceDeptId] = useState("");
  const [deptWorkspace, setDeptWorkspace] = useState(null);
  const [newDeptBranchId, setNewDeptBranchId] = useState("");
  const [newDeptName, setNewDeptName] = useState("");
  const [newDeptDesc, setNewDeptDesc] = useState("");
  const [assignMemberId, setAssignMemberId] = useState("");
  const [assignDeptId, setAssignDeptId] = useState("");
  const [assignDeptRole, setAssignDeptRole] = useState("member");
  const [assignPrimary, setAssignPrimary] = useState(false);
  const [projectBranchId, setProjectBranchId] = useState("");
  const [projectDeptId, setProjectDeptId] = useState("");
  const [projectTitle, setProjectTitle] = useState("");
  const [projectTarget, setProjectTarget] = useState("");
  const [projectDesc, setProjectDesc] = useState("");
  const [deptMsg, setDeptMsg] = useState("");

  // Events, Attendance & Truancy state
  const [events, setEvents] = useState([]);
  const [selectedEventId, setSelectedEventId] = useState("");
  const [eventAttendance, setEventAttendance] = useState([]);
  const [attendeeSearch, setAttendeeSearch] = useState("");
  const [attendeeStatusFilter, setAttendeeStatusFilter] = useState("");
  const [truantMembers, setTruantMembers] = useState([]);
  const [truancyStreakFilter, setTruancyStreakFilter] = useState(2);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [eventLockedDeptId, setEventLockedDeptId] = useState("");
  const [eventBranchId, setEventBranchId] = useState("");
  const [eventDeptId, setEventDeptId] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventType, setEventType] = useState("Sunday Service");
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventStartTime, setEventStartTime] = useState("09:00 AM");
  const [memberQrPayloadInput, setMemberQrPayloadInput] = useState("");
  const [scanStatus, setScanStatus] = useState("present");
  const [qrCameraOpen, setQrCameraOpen] = useState(false);
  const [manualMemberId, setManualMemberId] = useState("");
  const [manualStatus, setManualStatus] = useState("present");
  const [attendanceMsg, setAttendanceMsg] = useState("");

  // Welfare state
  const [welfareReports, setWelfareReports] = useState([]);
  const [welfareModalOpen, setWelfareModalOpen] = useState(false);
  const [welfareBranchId, setWelfareBranchId] = useState("");
  const [welfareMemberId, setWelfareMemberId] = useState("");
  const [welfareSummary, setWelfareSummary] = useState("");
  const [welfareDetails, setWelfareDetails] = useState("");
  const [wellbeingStatus, setWellbeingStatus] = useState("needs_support");
  const [welfareMsg, setWelfareMsg] = useState("");

  // Contributions & Categories state
  const [contributions, setContributions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [contribMemberFilter, setContribMemberFilter] = useState("");
  const [contribCategoryFilter, setContribCategoryFilter] = useState("");
  const [contribModalMode, setContribModalMode] = useState(null); // null | "record" | "category"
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
  const [transactionDate, setTransactionDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [referenceNumber, setReferenceNumber] = useState("");
  const [contribNotes, setContribNotes] = useState("");
  const [contribMsg, setContribMsg] = useState("");

  // Reports & Audit Logs state
  const [reportType, setReportType] = useState("daily");
  const [reportBranchFilter, setReportBranchFilter] = useState("");
  const [reportResult, setReportResult] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditFilter, setAuditFilter] = useState("");
  const [reportMsg, setReportMsg] = useState("");

  // Announcements & Newsletter state
  const [announcements, setAnnouncements] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [editingPostId, setEditingPostId] = useState(null);
  const [postCategory, setPostCategory] = useState("announcement");
  const [postBranchId, setPostBranchId] = useState("");
  const [postTitle, setPostTitle] = useState("");
  const [scriptureRef, setScriptureRef] = useState("");
  const [scriptureText, setScriptureText] = useState("");
  const [flierUrl, setFlierUrl] = useState("");
  const [postBody, setPostBody] = useState("");
  const [commentDrafts, setCommentDrafts] = useState({});
  const [feedMsg, setFeedMsg] = useState("");

  // Roles & Permissions state
  const [roles, setRoles] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [selectedUserRoleId, setSelectedUserRoleId] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [editRoleDesc, setEditRoleDesc] = useState("");
  const [editRolePerms, setEditRolePerms] = useState([]);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [newRolePerms, setNewRolePerms] = useState([]);
  const [roleStatusMsg, setRoleStatusMsg] = useState("");

  const roleName = useMemo(
    () => (profile?.role_name || "").trim().toLowerCase(),
    [profile]
  );

  const permissionsSet = useMemo(() => {
    const perms = Array.isArray(profile?.permissions) ? profile.permissions : [];
    return new Set(perms);
  }, [profile]);

  const isGlobalAdmin = roleName === "super_admin" || roleName === "church_admin";
  const isMemberOnly = roleName === "member";

  const hasPermission = useCallback(
    (perm) => {
      if (!profile) return false;
      if (isGlobalAdmin) return true;
      return permissionsSet.has(perm);
    },
    [profile, isGlobalAdmin, permissionsSet]
  );

  const branchNameById = useMemo(() => {
    const map = {};
    for (const b of branches) {
      map[String(b.id)] = b.name;
    }
    return map;
  }, [branches]);

  const branchCurrencyById = useMemo(() => {
    const map = {};
    for (const b of branches) {
      if (b.currency) {
        map[String(b.id)] = b.currency.trim().toUpperCase();
      }
    }
    return map;
  }, [branches]);

  const getBranchCurrency = useCallback(
    (branchId) => {
      if (branchId && branchCurrencyById[String(branchId)]) {
        return branchCurrencyById[String(branchId)];
      }
      if (church?.currency) {
        return church.currency.trim().toUpperCase();
      }
      return "GHS";
    },
    [branchCurrencyById, church]
  );

  const categoryNameById = useMemo(() => {
    const map = {};
    for (const c of categories) {
      map[String(c.id)] = c.name;
    }
    return map;
  }, [categories]);

  const leaderDeptIds = useMemo(() => {
    const ids = new Set();
    for (const dm of myMemberDepts) {
      const r = (dm.role || "").toLowerCase();
      if (r === "hod" || r === "assistant_hod" || r === "coordinator") {
        ids.add(String(dm.department_id));
      }
    }
    return ids;
  }, [myMemberDepts]);

  const isAnyDeptLeader = leaderDeptIds.size > 0;

  const canManageDeptWorkspace = useCallback(
    (deptId) => {
      if (!deptId) return isGlobalAdmin || hasPermission("departments.write");
      return (
        isGlobalAdmin ||
        hasPermission("departments.write") ||
        leaderDeptIds.has(String(deptId))
      );
    },
    [isGlobalAdmin, hasPermission, leaderDeptIds]
  );

  const headerOrganizationLabel = useMemo(() => {
    const churchTitle =
      (church?.name && church.name.trim()) ||
      (profile?.church_name && profile.church_name.trim()) ||
      "";
    const userBranchName = profile?.branch_id
      ? branchNameById[String(profile.branch_id)] || ""
      : "";
    if (churchTitle && userBranchName) {
      return `${churchTitle} (${userBranchName})`;
    }
    if (churchTitle) return churchTitle;
    if (userBranchName) return userBranchName;
    return "";
  }, [church, profile, branchNameById]);

  const activeWorkspaceDept = useMemo(
    () => departments.find((d) => String(d.id) === String(workspaceDeptId)) || null,
    [departments, workspaceDeptId]
  );

  const selectedEventObj = useMemo(
    () => events.find((ev) => String(ev.id) === String(selectedEventId)) || null,
    [events, selectedEventId]
  );

  const filteredAttendees = useMemo(() => {
    const q = attendeeSearch.trim().toLowerCase();
    return eventAttendance.filter((rec) => {
      if (attendeeStatusFilter && rec.status !== attendeeStatusFilter) return false;
      if (!q) return true;
      return (
        (rec.member_name || "").toLowerCase().includes(q) ||
        (rec.member_phone || "").toLowerCase().includes(q)
      );
    });
  }, [eventAttendance, attendeeSearch, attendeeStatusFilter]);

  const apiFetch = useCallback(
    async (path, options = {}) => {
      const current = getStoredTokens();
      const headers = {
        ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(options.headers || {}),
      };
      if (current.accessToken) {
        headers.Authorization = `Bearer ${current.accessToken}`;
      }

      const res = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
      });

      if (res.status === 401 && current.refreshToken && !options._retried) {
        const refreshRes = await fetch(`${API_BASE}/api/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: current.refreshToken }),
        });
        if (refreshRes.ok) {
          const refreshed = await refreshRes.json();
          storeTokens(refreshed.access_token, refreshed.refresh_token);
          setTokens({
            accessToken: refreshed.access_token,
            refreshToken: refreshed.refresh_token,
          });
          return apiFetch(path, { ...options, _retried: true });
        }
        clearTokens();
        setTokens({ accessToken: "", refreshToken: "" });
        setProfile(null);
      }

      if (!res.ok) {
        let detail = `Request failed (${res.status})`;
        try {
          const errData = await res.json();
          if (typeof errData.detail === "string") {
            detail = errData.detail;
          } else if (Array.isArray(errData.detail) && errData.detail[0]?.msg) {
            detail = errData.detail[0].msg;
          }
        } catch {
          // Keep default message
        }
        throw new Error(detail);
      }

      if (res.status === 204) return null;
      return res.json();
    },
    []
  );

  // Load current user profile on mount
  useEffect(() => {
    let active = true;
    async function loadMe() {
      if (!tokens.accessToken) {
        setLoadingAuth(false);
        return;
      }
      try {
        const me = await apiFetch("/api/auth/me");
        if (active) {
          setProfile(me);
          setAuthError("");
          const rName = (me?.role_name || "").trim().toLowerCase();
          if (rName === "member") {
            setActiveTab("my_profile");
          } else {
            setActiveTab("dashboard");
          }
        }
      } catch (err) {
        if (active) {
          clearTokens();
          setTokens({ accessToken: "", refreshToken: "" });
          setProfile(null);
          setAuthError(err.message || "Session expired. Please sign in again.");
        }
      } finally {
        if (active) setLoadingAuth(false);
      }
    }
    loadMe();
    return () => {
      active = false;
    };
  }, [tokens.accessToken, apiFetch]);

  // --- Auth Handlers ---

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
    setAuthNotice("");
    try {
      const data = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier, password }),
      });
      storeTokens(data.access_token, data.refresh_token);
      setTokens({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
      });
      setProfile(data.user);
      setPassword("");
      const rName = (data.user?.role_name || "").trim().toLowerCase();
      setActiveTab(rName === "member" ? "my_profile" : "dashboard");
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleChurchSignup(e) {
    e.preventDefault();
    setAuthError("");
    setAuthNotice("");
    try {
      const data = await apiFetch("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          church_name: signupChurchName,
          main_branch_name: signupBranchName,
          branch_address: signupBranchAddress || null,
          branch_phone: signupBranchPhone || null,
          admin_full_name: signupAdminName,
          admin_email: signupAdminEmail || null,
          admin_phone: signupAdminPhone || null,
          password: signupPassword,
        }),
      });
      storeTokens(data.access_token, data.refresh_token);
      setTokens({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
      });
      setProfile(data.user);
      setActiveTab("dashboard");
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleMemberSelfSignup(e) {
    e.preventDefault();
    setAuthError("");
    setAuthNotice("");
    setSelfSignupResult(null);
    try {
      const res = await fetch(`${API_BASE}/api/auth/member-signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          church_id: initialJoinChurchId,
          branch_id: initialJoinBranchId || null,
          first_name: selfFirstName,
          last_name: selfLastName,
          phone: selfPhone,
          email: selfEmail || null,
          gender: selfGender || null,
          date_of_birth: selfDob || null,
          address: selfAddress || null,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `Registration failed (${res.status})`);
      }
      const data = await res.json();
      setSelfSignupResult(data);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  const submitPublicUsherQr = useCallback(
    async (rawQr) => {
      const trimmed = (rawQr || "").trim();
      if (!trimmed) return;
      setUsherCheckinError("");
      setUsherCheckinMsg("");
      try {
        const res = await fetch(
          `${API_BASE}/api/events/${initialCheckinEventId}/public-scan`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              checkin_token: initialCheckinToken,
              qr_payload: trimmed,
              status: usherStatus,
            }),
          }
        );
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || `Check-in failed (${res.status})`);
        }
        const data = await res.json();
        setUsherCheckinMsg(
          `Checked in ${data.member_name} (${data.status}) at ${data.checked_in_at}.`
        );
        setUsherQrInput("");
      } catch (err) {
        setUsherCheckinError(err.message);
      }
    },
    [initialCheckinEventId, initialCheckinToken, usherStatus]
  );

  async function handleForgotPassword(e) {
    e.preventDefault();
    setAuthError("");
    setAuthNotice("");
    try {
      const data = await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ identifier: forgotIdentifier }),
      });
      if (data?.reset_token) {
        setResetTokenInput(data.reset_token);
        setAuthMode("reset");
        setAuthNotice(
          "Reset token generated. Enter your new password below to complete reset."
        );
      } else {
        setAuthNotice(
          data?.message ||
            "If an active account matches that email or phone, reset instructions were created."
        );
      }
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setAuthError("");
    setAuthNotice("");
    try {
      await apiFetch("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          token: resetTokenInput,
          new_password: newPasswordInput,
        }),
      });
      setNewPasswordInput("");
      setAuthMode("login");
      setAuthNotice("Password reset successful. Sign in with your new password.");
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleAcceptInvite(e) {
    e.preventDefault();
    setAuthError("");
    setAuthNotice("");
    try {
      const data = await apiFetch("/api/auth/accept-invite", {
        method: "POST",
        body: JSON.stringify({
          token: resetTokenInput,
          new_password: newPasswordInput,
        }),
      });
      storeTokens(data.access_token, data.refresh_token);
      setTokens({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
      });
      setProfile(data.user);
      setNewPasswordInput("");
      window.history.replaceState({}, document.title, "/");
      const rName = (data.user?.role_name || "").trim().toLowerCase();
      setActiveTab(rName === "member" ? "my_profile" : "dashboard");
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleLogout() {
    try {
      if (tokens.refreshToken) {
        await apiFetch("/api/auth/logout", {
          method: "POST",
          body: JSON.stringify({ refresh_token: tokens.refreshToken }),
        });
      }
    } catch {
      // Ignore logout errors
    } finally {
      clearTokens();
      setTokens({ accessToken: "", refreshToken: "" });
      setProfile(null);
      setDrawerOpen(false);
    }
  }

  // --- Data Loaders ---

  const loadBranchesAndChurch = useCallback(async () => {
    try {
      const branchList = await apiFetch("/api/branches");
      const safeBranches = Array.isArray(branchList) ? branchList : [];
      setBranches(safeBranches);
      const defaultBranch =
        safeBranches.find((b) => b.is_main)?.id || safeBranches[0]?.id || "";
      if (defaultBranch) {
        setNewDeptBranchId((prev) => prev || String(defaultBranch));
        setProjectBranchId((prev) => prev || String(defaultBranch));
        setEventBranchId((prev) => prev || String(defaultBranch));
        setWelfareBranchId((prev) => prev || String(defaultBranch));
        setContribBranchId((prev) => prev || String(defaultBranch));
      }
    } catch {
      // Ignore if restricted
    }

    try {
      const ch = await apiFetch("/api/church");
      if (ch) {
        setChurch(ch);
        setChurchNameInput(ch.name || "");
        setChurchTimezoneInput(ch.timezone || "Africa/Accra");
        setChurchAddressInput(ch.address || "");
        setChurchPhoneInput(ch.phone || "");
        setPlanNameInput(ch.plan_name || "pilot");
        setBillingStatusInput(ch.is_exempt ? "active" : ch.billing_status || "active");
      }
    } catch {
      // Ignore if endpoint unavailable
    }
  }, [apiFetch]);

const loadSelfMemberContext = useCallback(async () => {
  try {
    const res = await apiFetch("/api/me/member");
    const resolvedMember =
      res?.member ?? (res && (res.first_name || res.id) ? res : null);
    setMyMemberProfile(resolvedMember);
    setMyMemberDepts(Array.isArray(res?.departments) ? res.departments : []);
    if (resolvedMember) {
      setMyEditPhone(resolvedMember.phone || "");
      setMyEditEmail(resolvedMember.email || "");
      setMyEditAddress(resolvedMember.address || "");
    }
  } catch {
    setMyMemberProfile(null);
    setMyMemberDepts([]);
  }
}, [apiFetch]);

  const loadDashboardOverview = useCallback(
    async (
      categoryIdOverride = dashboardCategoryFilter,
      branchIdOverride = dashboardBranchFilter
    ) => {
      const effectiveBranchId = isGlobalAdmin
        ? branchIdOverride
        : profile?.branch_id
        ? String(profile.branch_id)
        : "";
      const branchQuery = effectiveBranchId
        ? `?branch_id=${encodeURIComponent(effectiveBranchId)}`
        : "";

      try {
        const [summaryRes, memberList, deptList, annList, catList] = await Promise.all([
          apiFetch(`/api/reports/contributions-summary${branchQuery}`).catch(() => null),
          apiFetch(`/api/members${branchQuery}`).catch(() => []),
          apiFetch(`/api/departments${branchQuery}`).catch(() => []),
          apiFetch(`/api/announcements${branchQuery}`).catch(() => []),
          apiFetch("/api/contribution-categories").catch(() => []),
        ]);
        setDashboardSummary(summaryRes);
        setMembers(Array.isArray(memberList) ? memberList : []);
        setDepartments(Array.isArray(deptList) ? deptList : []);
        setAnnouncements(Array.isArray(annList) ? annList : []);
        setCategories(Array.isArray(catList) ? catList : []);

        const params = new URLSearchParams();
        if (effectiveBranchId) params.set("branch_id", effectiveBranchId);
        if (categoryIdOverride) params.set("category_id", categoryIdOverride);
        const qs = params.toString() ? `?${params.toString()}` : "";
        const recent = await apiFetch(`/api/contributions${qs}`).catch(() => []);
        setDashboardRecentContribs(Array.isArray(recent) ? recent.slice(0, 10) : []);
      } catch {
        // Handled per sub-request
      }
    },
    [apiFetch, dashboardCategoryFilter, dashboardBranchFilter, isGlobalAdmin, profile]
  );

  const loadMembers = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (memberSearch.trim()) params.set("q", memberSearch.trim());
      if (memberBranchFilter) params.set("branch_id", memberBranchFilter);
      if (memberStatusFilter) params.set("status", memberStatusFilter);
      const qs = params.toString() ? `?${params.toString()}` : "";
      const list = await apiFetch(`/api/members${qs}`);
      setMembers(Array.isArray(list) ? list : []);
    } catch (err) {
      setMemberMsg(err.message);
    }
  }, [apiFetch, memberSearch, memberBranchFilter, memberStatusFilter]);

  const loadMyContributionsAndReceipts = useCallback(async () => {
    try {
      const [cList, rList] = await Promise.all([
        apiFetch("/api/me/contributions").catch(() => []),
        apiFetch("/api/me/receipts").catch(() => []),
      ]);
      setMyContributions(Array.isArray(cList) ? cList : []);
      setMyReceipts(Array.isArray(rList) ? rList : []);
    } catch (err) {
      setContribMsg(err.message);
    }
  }, [apiFetch]);

  const loadDepartments = useCallback(async () => {
    try {
      const [deptList, memberList, causesList] = await Promise.all([
        apiFetch("/api/departments"),
        apiFetch("/api/members").catch(() => []),
        apiFetch("/api/department-causes").catch(() => []),
      ]);
      const safeDepts = Array.isArray(deptList) ? deptList : [];
      const safeMembers = Array.isArray(memberList) ? memberList : [];
      setDepartments(safeDepts);
      setMembers(safeMembers);
      setDeptCauses(Array.isArray(causesList) ? causesList : []);
      if (safeDepts.length > 0) {
        setAssignDeptId((prev) => prev || String(safeDepts[0].id));
        setProjectDeptId((prev) => prev || String(safeDepts[0].id));
      }
      if (safeMembers.length > 0) {
        setAssignMemberId((prev) => prev || String(safeMembers[0].id));
      }
    } catch (err) {
      setDeptMsg(err.message);
    }
  }, [apiFetch]);

  const loadDepartmentWorkspace = useCallback(
    async (deptId) => {
      if (!deptId) return;
      try {
        const ws = await apiFetch(`/api/departments/${deptId}/workspace`);
        setDeptWorkspace(ws);
      } catch (err) {
        setDeptMsg(err.message);
      }
    },
    [apiFetch]
  );

  const loadTruancyMembers = useCallback(
    async (streakOverride = truancyStreakFilter) => {
      if (!isGlobalAdmin) return;
      try {
        const list = await apiFetch(
          `/api/attendance/truancy?missed_streak=${encodeURIComponent(streakOverride)}`
        );
        setTruantMembers(Array.isArray(list) ? list : []);
      } catch {
        setTruantMembers([]);
      }
    },
    [apiFetch, isGlobalAdmin, truancyStreakFilter]
  );

  const loadEventsAndAttendance = useCallback(
    async (overrideEventId) => {
      try {
        const [evList, memberList, deptList] = await Promise.all([
          apiFetch("/api/events"),
          apiFetch("/api/members").catch(() => []),
          apiFetch("/api/departments").catch(() => []),
        ]);
        const safeEvents = Array.isArray(evList) ? evList : [];
        const safeMembers = Array.isArray(memberList) ? memberList : [];
        setEvents(safeEvents);
        setMembers(safeMembers);
        setDepartments(Array.isArray(deptList) ? deptList : []);
        if (safeMembers.length > 0) {
          setManualMemberId((prev) => prev || String(safeMembers[0].id));
        }

        const targetId = overrideEventId || selectedEventId || safeEvents[0]?.id || "";
        if (targetId) {
          setSelectedEventId(String(targetId));
          const attList = await apiFetch(`/api/events/${targetId}/attendance`).catch(() => []);
          setEventAttendance(Array.isArray(attList) ? attList : []);
        } else {
          setEventAttendance([]);
        }
      } catch (err) {
        setAttendanceMsg(err.message);
      }
    },
    [apiFetch, selectedEventId]
  );

  const loadWelfare = useCallback(async () => {
    try {
      const [reportsList, memberList] = await Promise.all([
        apiFetch("/api/welfare-reports"),
        apiFetch("/api/members").catch(() => []),
      ]);
      setWelfareReports(Array.isArray(reportsList) ? reportsList : []);
      setMembers(Array.isArray(memberList) ? memberList : []);
    } catch (err) {
      setWelfareMsg(err.message);
    }
  }, [apiFetch]);

  const loadContributionsData = useCallback(
    async (overrides = {}) => {
      const targetMemberId =
        overrides.memberId !== undefined ? overrides.memberId : contribMemberFilter;
      const targetCategoryId =
        overrides.categoryId !== undefined ? overrides.categoryId : contribCategoryFilter;

      try {
        const params = new URLSearchParams();
        if (targetMemberId) params.set("member_id", targetMemberId);
        if (targetCategoryId) params.set("category_id", targetCategoryId);
        const qs = params.toString() ? `?${params.toString()}` : "";

        const [contribList, catList, memberList] = await Promise.all([
          apiFetch(`/api/contributions${qs}`).catch(() => []),
          apiFetch("/api/contribution-categories").catch(() => []),
          apiFetch("/api/members").catch(() => []),
        ]);
        const safeCats = Array.isArray(catList) ? catList : [];
        const safeMembers = Array.isArray(memberList) ? memberList : [];
        setContributions(Array.isArray(contribList) ? contribList : []);
        setCategories(safeCats);
        setMembers(safeMembers);
        if (safeCats.length > 0) {
          setContribCategoryId((prev) => prev || String(safeCats[0].id));
        }
      } catch (err) {
        setContribMsg(err.message);
      }
    },
    [apiFetch, contribMemberFilter, contribCategoryFilter]
  );

  const loadReportsAndAudits = useCallback(
    async (branchIdOverride = reportBranchFilter, typeOverride = reportType) => {
      setReportMsg("");
      try {
        if (hasPermission("reports.view")) {
          const endpointMap = {
            daily: "/api/reports/daily",
            weekly: "/api/reports/weekly",
            monthly: "/api/reports/monthly",
            yearly: "/api/reports/yearly",
            categories: "/api/reports/contributions-summary",
            departments: "/api/reports/departments",
            voided: "/api/reports/voided",
          };
          const baseEp = endpointMap[typeOverride] || "/api/reports/daily";
          const qs = branchIdOverride
            ? `?branch_id=${encodeURIComponent(branchIdOverride)}`
            : "";
          const rep = await apiFetch(`${baseEp}${qs}`);
          setReportResult(rep);
        }
        if (hasPermission("audit.view")) {
          const qs = auditFilter.trim()
            ? `?action=${encodeURIComponent(auditFilter.trim())}`
            : "";
          const logs = await apiFetch(`/api/audit-logs${qs}`);
          setAuditLogs(Array.isArray(logs) ? logs : []);
        }
      } catch (err) {
        setReportMsg(err.message);
      }
    },
    [apiFetch, reportBranchFilter, reportType, auditFilter, hasPermission]
  );

  const loadAnnouncements = useCallback(async () => {
    try {
      const qs =
        categoryFilter && categoryFilter !== "all"
          ? `?category=${encodeURIComponent(categoryFilter)}`
          : "";
      const list = await apiFetch(`/api/announcements${qs}`);
      setAnnouncements(Array.isArray(list) ? list : []);
    } catch (err) {
      setFeedMsg(err.message);
    }
  }, [apiFetch, categoryFilter]);

  const loadRoles = useCallback(async () => {
    try {
      const list = await apiFetch("/api/roles");
      const safeList = Array.isArray(list) ? list : [];
      setRoles(safeList);
      if (safeList.length > 0 && !selectedRoleId) {
        setSelectedRoleId(String(safeList[0].id));
        setEditRoleDesc(safeList[0].description || "");
        setEditRolePerms(
          Array.isArray(safeList[0].permissions) ? safeList[0].permissions : []
        );
      }
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }, [apiFetch, selectedRoleId]);

  const loadUsers = useCallback(async () => {
    try {
      const list = await apiFetch("/api/users");
      const safeUsers = Array.isArray(list) ? list : [];
      setUsers(safeUsers);
      if (safeUsers.length > 0) {
        setSelectedUserId((prev) => prev || String(safeUsers[0].id));
        setSelectedUserRoleId((prev) => prev || String(safeUsers[0].role_id || ""));
      }
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }, [apiFetch]);

  useEffect(() => {
    if (!profile) return;
    loadBranchesAndChurch();
    loadSelfMemberContext();
  }, [profile, loadBranchesAndChurch, loadSelfMemberContext]);

  useEffect(() => {
    if (!profile) return;
    if (activeTab === "dashboard") loadDashboardOverview();
    if (activeTab === "members") {
      loadMembers();
      if (isGlobalAdmin || hasPermission("users.manage")) {
        loadUsers();
      }
    }
    if (activeTab === "my_profile") loadSelfMemberContext();
    if (activeTab === "my_contributions") loadMyContributionsAndReceipts();
    if (activeTab === "departments") loadDepartments();
    if (activeTab === "events") {
      loadEventsAndAttendance();
      loadTruancyMembers();
    }
    if (activeTab === "welfare") loadWelfare();
    if (activeTab === "contributions") loadContributionsData();
    if (activeTab === "reports") loadReportsAndAudits();
    if (activeTab === "announcements") loadAnnouncements();
    if (activeTab === "roles") {
      loadRoles();
      loadUsers();
    }
  }, [
    profile,
    activeTab,
    isGlobalAdmin,
    hasPermission,
    loadDashboardOverview,
    loadMembers,
    loadUsers,
    loadSelfMemberContext,
    loadMyContributionsAndReceipts,
    loadDepartments,
    loadEventsAndAttendance,
    loadTruancyMembers,
    loadWelfare,
    loadContributionsData,
    loadReportsAndAudits,
    loadAnnouncements,
    loadRoles,
  ]);

  // --- Branch & Church Settings Handlers ---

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
      setBranchSettingsMsg("Subscription billing settings saved.");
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

  async function handleCreateBranch(e) {
    e.preventDefault();
    setBranchSettingsMsg("");
    try {
      await apiFetch("/api/branches", {
        method: "POST",
        body: JSON.stringify({
          name: newBranchName,
          currency: newBranchCurrency.trim().toUpperCase() || "GHS",
          address: newBranchAddress || null,
          phone: newBranchPhone || null,
          is_main: newBranchIsMain,
        }),
      });
      setNewBranchName("");
      setNewBranchCurrency("GHS");
      setNewBranchAddress("");
      setNewBranchPhone("");
      setNewBranchIsMain(false);
      setBranchSettingsMsg("Branch created successfully.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  function startEditingBranch(b) {
    setEditingBranchId(String(b.id));
    setEditBranchName(b.name || "");
    setEditBranchCurrency((b.currency || "GHS").toUpperCase());
    setEditBranchAddress(b.address || "");
    setEditBranchPhone(b.phone || "");
    setEditBranchIsMain(Boolean(b.is_main));
    setEditBranchStatus(b.status || "active");
  }

  async function handleUpdateBranch(e) {
    e.preventDefault();
    if (!editingBranchId) return;
    setBranchSettingsMsg("");
    try {
      await apiFetch(`/api/branches/${editingBranchId}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editBranchName,
          currency: editBranchCurrency.trim().toUpperCase() || "GHS",
          address: editBranchAddress || null,
          phone: editBranchPhone || null,
          is_main: editBranchIsMain,
          status: editBranchStatus,
        }),
      });
      setEditingBranchId(null);
      setBranchSettingsMsg("Branch updated.");
      await loadBranchesAndChurch();
    } catch (err) {
      setBranchSettingsMsg(err.message);
    }
  }

  // --- Member Modal, View Details, QR Pass & Invite Link Handlers ---

  function handleOpenCreateMember() {
    const defaultBranchId =
      memberBranchFilter ||
      (profile?.branch_id ? String(profile.branch_id) : "") ||
      (branches.find((b) => b.is_main)?.id
        ? String(branches.find((b) => b.is_main).id)
        : "") ||
      (branches[0]?.id ? String(branches[0].id) : "");

    setMemberModalMode("create");
    setEditingMemberId(null);
    setMemberForm({
      ...EMPTY_MEMBER_FORM,
      branch_id: defaultBranchId,
    });
  }

  function handleStartEditMember(member) {
    setViewedMember(null);
    setMemberModalMode("edit");
    setEditingMemberId(String(member.id));
    setMemberForm({
      branch_id: member.branch_id ? String(member.branch_id) : "",
      user_id: member.user_id ? String(member.user_id) : "",
      first_name: member.first_name || "",
      last_name: member.last_name || "",
      phone: member.phone || "",
      email: member.email || "",
      gender: member.gender || "",
      date_of_birth: member.date_of_birth || "",
      address: member.address || "",
      membership_status: member.membership_status || "active",
      inactive_reason:
        member.inactive_reason || inactiveReasons[String(member.id)] || "",
    });
  }

  function closeMemberModal() {
    setMemberModalMode(null);
    setEditingMemberId(null);
    setMemberForm(EMPTY_MEMBER_FORM);
  }

  async function handleSaveMember(e) {
    e.preventDefault();
    setMemberMsg("");
    try {
      const payload = {
        branch_id: memberForm.branch_id || null,
        user_id: memberForm.user_id || null,
        first_name: memberForm.first_name.trim(),
        last_name: memberForm.last_name.trim(),
        phone: memberForm.phone.trim(),
        email: memberForm.email.trim() || null,
        gender: memberForm.gender || null,
        date_of_birth: memberForm.date_of_birth || null,
        address: memberForm.address.trim() || null,
        membership_status: memberForm.membership_status,
        inactive_reason:
          memberForm.membership_status === "inactive"
            ? memberForm.inactive_reason.trim() || null
            : null,
      };

      if (memberModalMode === "edit" && editingMemberId) {
        await apiFetch(`/api/members/${editingMemberId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        if (payload.membership_status === "inactive" && payload.inactive_reason) {
          setInactiveReasons((prev) => ({
            ...prev,
            [String(editingMemberId)]: payload.inactive_reason,
          }));
        }
        setMemberMsg("Member information updated.");
      } else {
        const created = await apiFetch("/api/members", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        if (created?.invite_url) {
          setMemberInviteLinks((prev) => ({
            ...prev,
            [String(created.id)]: created.invite_url,
          }));
          setLatestCreatedInvite({
            memberName: `${created.first_name} ${created.last_name}`,
            inviteUrl: created.invite_url,
          });
        }
        setMemberMsg("Member created successfully.");
      }
      closeMemberModal();
      await loadMembers();
      await loadSelfMemberContext();
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleViewMemberDetails(member) {
    setViewedMember(member);
    setViewedMemberDepts([]);
    try {
      const detail = await apiFetch(`/api/members/${member.id}`);
      if (detail?.member) {
        setViewedMember(detail.member);
        setViewedMemberDepts(
          Array.isArray(detail.departments) ? detail.departments : []
        );
      }
    } catch {
      // Keep basic member row data if detail call fails
    }
  }

  async function handleGenerateInviteLink(member) {
    setMemberMsg("");
    try {
      const res = await apiFetch(`/api/members/${member.id}/invite-link`, {
        method: "POST",
      });
      if (res?.invite_url) {
        setMemberInviteLinks((prev) => ({
          ...prev,
          [String(member.id)]: res.invite_url,
        }));
        setLatestCreatedInvite({
          memberName: `${member.first_name} ${member.last_name}`,
          inviteUrl: res.invite_url,
        });
        if (viewedMember && String(viewedMember.id) === String(member.id)) {
          setViewedMember((prev) =>
            prev ? { ...prev, invite_url: res.invite_url } : prev
          );
        }
      }
    } catch (err) {
      setMemberMsg(err.message);
    }
  }

  async function handleCopyText(text, label = "Link") {
    try {
      await navigator.clipboard.writeText(text);
      setMemberMsg(`${label} copied to clipboard.`);
    } catch {
      setMemberMsg(`${label}: ${text}`);
    }
  }

  async function handleCopyMemberSignupLink(branchId = "") {
    if (!profile?.church_id) return;
    const url = new URL(window.location.origin);
    url.searchParams.set("join_church", String(profile.church_id));
    if (branchId) {
      url.searchParams.set("join_branch", String(branchId));
    }
    await handleCopyText(url.toString(), "Member self-signup link");
  }

  function handleViewMemberContributions(member) {
    setViewedMember(null);
    setContribMemberFilter(String(member.id));
    setActiveTab("contributions");
  }

  function openMarkInactiveModal(member) {
    setViewedMember(null);
    setInactiveTargetMember(member);
    setInactiveReasonInput(inactiveReasons[String(member.id)] || "");
    setInactiveError("");
  }

  async function handleConfirmMarkInactive(e) {
    e.preventDefault();
    if (!inactiveTargetMember) return;
    const reason = inactiveReasonInput.trim();
    if (!reason) {
      setInactiveError("Please provide a reason for marking this member inactive.");
      return;
    }
    setInactiveError("");
    setMemberMsg("");
    try {
      await apiFetch(`/api/members/${inactiveTargetMember.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          membership_status: "inactive",
          inactive_reason: reason,
        }),
      });
      setInactiveReasons((prev) => ({
        ...prev,
        [String(inactiveTargetMember.id)]: reason,
      }));
      setMemberMsg(
        `${inactiveTargetMember.first_name} ${inactiveTargetMember.last_name} marked inactive.`
      );
      setInactiveTargetMember(null);
      setInactiveReasonInput("");
      await loadMembers();
    } catch (err) {
      setInactiveError(err.message);
    }
  }

  function handlePrintMemberPass(member) {
    if (!member) return;
    const payload =
      member.qr_payload ||
      (member.qr_token ? `VY-MEM:${member.id}:${member.qr_token}` : String(member.id));
    const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(
      payload
    )}`;
    const branchLabel = branchNameById[String(member.branch_id)] || "Main Branch";

    const popup = window.open("", "_blank", "width=460,height=640");
    if (!popup) return;
    popup.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Member Pass - ${escapeHtml(member.first_name)} ${escapeHtml(member.last_name)}</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; padding: 28px; color: #064e3b; text-align: center; }
      .card { max-width: 340px; margin: 0 auto; border: 2px solid #059669; border-radius: 16px; padding: 24px; }
      .brand { font-size: 13px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #059669; }
      .church { font-size: 16px; font-weight: 700; margin-top: 4px; color: #022c22; }
      .name { font-size: 20px; font-weight: 700; margin: 14px 0 4px; color: #022c22; }
      .meta { font-size: 13px; color: #065f46; margin-bottom: 16px; }
      img { width: 210px; height: 210px; border: 1px solid #d1fae5; border-radius: 10px; padding: 8px; }
      .code { font-family: monospace; font-size: 11px; color: #064e3b; margin-top: 12px; word-break: break-all; }
      .btn { margin-top: 18px; padding: 8px 18px; background: #059669; color: #fff; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; }
      @media print { .btn { display: none; } }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="brand">VineYard Member Pass</div>
      <div class="church">${escapeHtml(headerOrganizationLabel || "VineYard Church")}</div>
      <div class="name">${escapeHtml(member.first_name)} ${escapeHtml(member.last_name)}</div>
      <div class="meta">${escapeHtml(branchLabel)} • ${escapeHtml(member.phone || "")}</div>
      <img src="${qrImgUrl}" alt="Member QR Pass" />
      <div class="code">${escapeHtml(payload)}</div>
      <button class="btn" onclick="window.print()">Print Pass</button>
    </div>
  </body>
</html>`);
    popup.document.close();
  }

  async function handleSaveMyProfile(e) {
    e.preventDefault();
    setMyProfileMsg("");
    try {
      await apiFetch("/api/me/member", {
        method: "PATCH",
        body: JSON.stringify({
          phone: myEditPhone.trim(),
          email: myEditEmail.trim() || null,
          address: myEditAddress.trim() || null,
        }),
      });
      setMyProfileMsg("Your profile details were updated.");
      await loadSelfMemberContext();
    } catch (err) {
      setMyProfileMsg(err.message);
    }
  }

  // --- Department & Workspace Handlers ---

  async function handleCreateDepartment(e) {
    e.preventDefault();
    setDeptMsg("");
    try {
      await apiFetch("/api/departments", {
        method: "POST",
        body: JSON.stringify({
          branch_id: newDeptBranchId,
          name: newDeptName,
          description: newDeptDesc || null,
        }),
      });
      setNewDeptName("");
      setNewDeptDesc("");
      setDeptModalMode(null);
      setDeptMsg("Department created.");
      await loadDepartments();
    } catch (err) {
      setDeptMsg(err.message);
    }
  }

  async function handleAssignDeptRole(e) {
    e.preventDefault();
    setDeptMsg("");
    try {
      await apiFetch(`/api/members/${assignMemberId}/departments`, {
        method: "POST",
        body: JSON.stringify({
          department_id: assignDeptId,
          role: assignDeptRole,
          is_primary: assignPrimary,
        }),
      });
      setDeptModalMode(null);
      setDeptMsg("Department role assigned.");
      if (workspaceDeptId) {
        await loadDepartmentWorkspace(workspaceDeptId);
      }
      await loadSelfMemberContext();
    } catch (err) {
      setDeptMsg(err.message);
    }
  }

  async function handleCreateDepartmentProject(e) {
    e.preventDefault();
    setDeptMsg("");
    try {
      await apiFetch("/api/department-causes", {
        method: "POST",
        body: JSON.stringify({
          branch_id: projectBranchId,
          department_id: projectDeptId,
          title: projectTitle.trim(),
          target_amount: projectTarget ? Number(projectTarget) : 0,
          description: projectDesc.trim() || null,
        }),
      });
      setProjectTitle("");
      setProjectTarget("");
      setProjectDesc("");
      setDeptModalMode(null);
      setDeptMsg("Department project created.");
      await loadDepartments();
    } catch (err) {
      setDeptMsg(err.message);
    }
  }

  async function handleEnterDepartmentWorkspace(dept) {
    setDeptMsg("");
    setWorkspaceDeptId(String(dept.id));
    await loadDepartmentWorkspace(String(dept.id));
  }

  function handleExitDepartmentWorkspace() {
    setWorkspaceDeptId("");
    setDeptWorkspace(null);
  }

  // --- Events, Attendance & Truancy Handlers ---

  function openCreateEventModal(lockedDeptId = "", lockedBranchId = "") {
    setEventLockedDeptId(lockedDeptId ? String(lockedDeptId) : "");
    setEventDeptId(lockedDeptId ? String(lockedDeptId) : "");
    if (lockedBranchId) {
      setEventBranchId(String(lockedBranchId));
    }
    setEventModalOpen(true);
  }

  async function handleCreateEvent(e) {
    e.preventDefault();
    setAttendanceMsg("");
    const effectiveDept = eventLockedDeptId || eventDeptId || null;
    try {
      const created = await apiFetch("/api/events", {
        method: "POST",
        body: JSON.stringify({
          branch_id: eventBranchId,
          department_id: effectiveDept,
          title: eventTitle,
          event_type: eventType,
          event_date: eventDate,
          start_time: eventStartTime || null,
        }),
      });
      setEventTitle("");
      setEventLockedDeptId("");
      setEventModalOpen(false);
      setAttendanceMsg("Event created.");
      await loadEventsAndAttendance(created?.id);
      if (workspaceDeptId) {
        await loadDepartmentWorkspace(workspaceDeptId);
      }
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  async function handleCopyUsherCheckInLink(eventObj) {
    if (!eventObj?.qr_token) return;
    const url = new URL(window.location.origin);
    url.searchParams.set("checkin_event", String(eventObj.id));
    url.searchParams.set("checkin_token", String(eventObj.qr_token));
    const linkStr = url.toString();
    try {
      await navigator.clipboard.writeText(linkStr);
      setAttendanceMsg(
        `Usher check-in link copied for "${eventObj.title}". Share with ushers so they can scan member passes without logging in.`
      );
    } catch {
      setAttendanceMsg(`Usher Check-In Link: ${linkStr}`);
    }
  }

  const submitScannedQrPayload = useCallback(
    async (rawQr) => {
      if (!selectedEventId) return;
      const trimmed = (rawQr || "").trim();
      if (!trimmed) return;
      setAttendanceMsg("");
      try {
        const res = await apiFetch(`/api/events/${selectedEventId}/scan-member`, {
          method: "POST",
          body: JSON.stringify({
            qr_payload: trimmed,
            status: scanStatus,
          }),
        });
        setMemberQrPayloadInput("");
        setAttendanceMsg(
          `Checked in ${res.member_name} (${res.status}) via QR scan.`
        );
        await loadEventsAndAttendance(selectedEventId);
      } catch (err) {
        setAttendanceMsg(err.message);
      }
    },
    [selectedEventId, scanStatus, apiFetch, loadEventsAndAttendance]
  );

  async function handleScanMemberQr(e) {
    e.preventDefault();
    await submitScannedQrPayload(memberQrPayloadInput);
  }

  async function handleRecordManualAttendance(e) {
    e.preventDefault();
    if (!selectedEventId) return;
    setAttendanceMsg("");
    try {
      await apiFetch(`/api/events/${selectedEventId}/attendance`, {
        method: "POST",
        body: JSON.stringify({
          member_id: manualMemberId,
          status: manualStatus,
          check_in_method: "manual",
        }),
      });
      setAttendanceMsg("Attendance recorded.");
      await loadEventsAndAttendance(selectedEventId);
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  async function handleFollowUpTruantMember(truant) {
    setAttendanceMsg("");
    try {
      const res = await apiFetch(
        `/api/attendance/truancy/${truant.member_id}/follow-up`,
        {
          method: "POST",
          body: JSON.stringify({
            notes: `Missed ${truant.missed_streak} consecutive events. Assigned for pastoral/welfare care follow-up.`,
          }),
        }
      );
      setAttendanceMsg(
        res?.message || `Welfare follow-up created for ${truant.full_name}.`
      );
    } catch (err) {
      setAttendanceMsg(err.message);
    }
  }

  // --- Welfare Handlers ---

  async function handleCreateWelfareReport(e) {
    e.preventDefault();
    setWelfareMsg("");
    try {
      await apiFetch("/api/welfare-reports", {
        method: "POST",
        body: JSON.stringify({
          branch_id: welfareBranchId,
          member_id: welfareMemberId || null,
          summary: welfareSummary,
          details: welfareDetails || null,
          wellbeing_status: wellbeingStatus,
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

  // --- Contributions, Categories & Printable Receipt Handlers ---

  const filteredDropdownMembers = useMemo(() => {
    const q = memberDropdownSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => {
      const fullName = `${m.first_name || ""} ${m.last_name || ""}`.toLowerCase();
      return (
        fullName.includes(q) ||
        (m.phone || "").toLowerCase().includes(q) ||
        (m.email || "").toLowerCase().includes(q)
      );
    });
  }, [members, memberDropdownSearch]);

  const selectedContribMember = useMemo(
    () => members.find((m) => String(m.id) === String(contribMemberId)) || null,
    [members, contribMemberId]
  );

  useEffect(() => {
    if (!memberDropdownOpen) return undefined;
    function handleOutsideClick(e) {
      if (memberDropdownRef.current && !memberDropdownRef.current.contains(e.target)) {
        setMemberDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [memberDropdownOpen]);

  function handleOpenRecordContributionModal() {
    setMemberDropdownSearch("");
    setMemberDropdownOpen(false);
    setContribModalMode("record");
  }

  async function handleCreateCategory(e) {
    e.preventDefault();
    setContribMsg("");
    try {
      await apiFetch("/api/contribution-categories", {
        method: "POST",
        body: JSON.stringify({
          name: newCategoryName.trim(),
          description: newCategoryDesc.trim() || null,
          is_active: true,
        }),
      });
      setNewCategoryName("");
      setNewCategoryDesc("");
      setContribModalMode(null);
      setContribMsg("Contribution category added.");
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function handleCreateContribution(e) {
    e.preventDefault();
    setContribMsg("");
    try {
      const resolvedContributorType = contribMemberId ? "member" : "external";
      const resolvedContributorName = contribMemberId
        ? contributorName.trim() || null
        : contributorName.trim() || "Whole Church";

      await apiFetch("/api/contributions", {
        method: "POST",
        body: JSON.stringify({
          branch_id: contribBranchId,
          category_id: contribCategoryId,
          contributor_type: resolvedContributorType,
          member_id: contribMemberId || null,
          contributor_name: resolvedContributorName,
          amount: Number(contribAmount),
          payment_method: paymentMethod,
          transaction_date: transactionDate,
          reference_number: referenceNumber || null,
          notes: contribNotes || null,
        }),
      });
      setContribAmount("");
      setContributorName("");
      setReferenceNumber("");
      setContribNotes("");
      setMemberDropdownOpen(false);
      setContribModalMode(null);
      setContribMsg("Contribution recorded.");
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function handleVoidContribution(contrib) {
    const reason = window.prompt(
      "Enter a reason for voiding this contribution (required):"
    );
    if (!reason || !reason.trim()) return;
    setContribMsg("");
    try {
      await apiFetch(`/api/contributions/${contrib.id}/void`, {
        method: "POST",
        body: JSON.stringify({ void_reason: reason.trim() }),
      });
      setContribMsg("Contribution voided.");
      await loadContributionsData();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function handleOpenPrintableReceipt(contrib, existingReceipt = null) {
    setContribMsg("");
    try {
      let receipt = existingReceipt || contrib?.receipt || null;
      if (!receipt && contrib?.id) {
        receipt = await apiFetch(`/api/contributions/${contrib.id}/receipt`);
      }
      if (!receipt) {
        setContribMsg("No receipt record found for this contribution.");
        return;
      }

      const churchTitle = headerOrganizationLabel || "VineYard Church";
      const branchLabel = branchNameById[String(contrib?.branch_id)] || "Main Branch";
      const categoryLabel =
        contrib?.category_name ||
        categoryNameById[String(contrib?.category_id)] ||
        "Contribution";
      const contributorLabel =
        contrib?.contributor_name ||
        contrib?.member_name ||
        (myMemberProfile
          ? `${myMemberProfile.first_name} ${myMemberProfile.last_name}`
          : "Contributor");
      const currency = contrib?.currency || getBranchCurrency(contrib?.branch_id);
      const amount = contrib?.amount ?? "";
      const dateStr = contrib?.transaction_date || receipt.issued_date || "";
      const methodStr = contrib?.payment_method || "—";
      const refStr = contrib?.reference_number || "—";
      const isVoided = contrib?.status === "voided";

      const popup = window.open("", "_blank", "width=540,height=720");
      if (!popup) {
        setContribMsg("Popup blocked. Allow popups to view and print receipts.");
        return;
      }
      popup.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Receipt ${escapeHtml(receipt.receipt_number)}</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; padding: 32px; color: #064e3b; background: #f8fafc; }
      .sheet { max-width: 440px; margin: 0 auto; background: #fff; border: 1px solid #a7f3d0; border-radius: 14px; padding: 28px; box-shadow: 0 4px 16px rgba(0,0,0,0.06); }
      .header { text-align: center; border-bottom: 1px dashed #6ee7b7; padding-bottom: 16px; margin-bottom: 18px; }
      .brand { font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #059669; }
      .church { font-size: 18px; font-weight: 700; color: #022c22; margin-top: 4px; }
      .branch { font-size: 12px; color: #065f46; margin-top: 2px; }
      .void-banner { background: #fee2e2; color: #b91c1c; font-weight: 700; text-align: center; padding: 6px; border-radius: 6px; margin-bottom: 14px; font-size: 12px; }
      .row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #ecfdf5; font-size: 13px; }
      .label { color: #065f46; }
      .val { font-weight: 600; color: #022c22; text-align: right; }
      .total { display: flex; justify-content: space-between; padding: 14px 0 4px; font-size: 16px; font-weight: 700; color: #022c22; }
      .footer { text-align: center; margin-top: 22px; font-size: 11px; color: #047857; }
      .actions { text-align: center; margin-top: 20px; }
      .btn { padding: 9px 20px; background: #059669; color: #fff; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 13px; }
      @media print { body { background: #fff; padding: 0; } .sheet { box-shadow: none; border: 1px solid #ccc; } .actions { display: none; } }
    </style>
  </head>
  <body>
    <div class="sheet">
      <div class="header">
        <div class="brand">Official Contribution Receipt</div>
        <div class="church">${escapeHtml(churchTitle)}</div>
        <div class="branch">${escapeHtml(branchLabel)}</div>
      </div>
      ${isVoided ? '<div class="void-banner">VOIDED RECEIPT</div>' : ""}
      <div class="row"><span class="label">Receipt Number</span><span class="val">${escapeHtml(receipt.receipt_number)}</span></div>
      <div class="row"><span class="label">Transaction Date</span><span class="val">${escapeHtml(dateStr)}</span></div>
      <div class="row"><span class="label">Contributor</span><span class="val">${escapeHtml(contributorLabel)}</span></div>
      <div class="row"><span class="label">Category</span><span class="val">${escapeHtml(categoryLabel)}</span></div>
      <div class="row"><span class="label">Payment Method</span><span class="val">${escapeHtml(methodStr)}</span></div>
      <div class="row"><span class="label">Reference</span><span class="val">${escapeHtml(refStr)}</span></div>
      <div class="total"><span>Amount Paid</span><span>${escapeHtml(currency)} ${escapeHtml(amount)}</span></div>
      <div class="footer">Generated by VineYard Church Management</div>
      <div class="actions"><button class="btn" onclick="window.print()">Print / Save as PDF</button></div>
    </div>
  </body>
</html>`);
      popup.document.close();
    } catch (err) {
      setContribMsg(err.message);
    }
  }

  async function handleDownloadCsv(endpoint, filename) {
    setReportMsg("");
    try {
      const current = getStoredTokens();
      const res = await fetch(`${API_BASE}${endpoint}`, {
        headers: current.accessToken
          ? { Authorization: `Bearer ${current.accessToken}` }
          : {},
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setReportMsg(err.message);
    }
  }

  // --- Announcements & Newsletter Handlers ---

  async function handleFlierFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedMsg("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploaded = await apiFetch("/api/announcements/upload-flier", {
        method: "POST",
        body: formData,
      });
      if (uploaded?.url) {
        setFlierUrl(`${API_BASE}${uploaded.url}`);
      }
    } catch (err) {
      setFeedMsg(err.message);
    }
  }

  function openNewPostModal() {
    setEditingPostId(null);
    setPostCategory("announcement");
    setPostBranchId("");
    setPostTitle("");
    setScriptureRef("");
    setScriptureText("");
    setFlierUrl("");
    setPostBody("");
    setPostModalOpen(true);
  }

  function startEditingPost(post) {
    setEditingPostId(post.id);
    setPostCategory(post.category || "announcement");
    setPostBranchId(post.branch_id ? String(post.branch_id) : "");
    setPostTitle(post.title || "");
    setScriptureRef(post.scripture_reference || "");
    setScriptureText(post.scripture_text || "");
    setFlierUrl(post.flier_url || "");
    setPostBody(post.body || "");
    setPostModalOpen(true);
  }

  function closePostModal() {
    setEditingPostId(null);
    setPostCategory("announcement");
    setPostBranchId("");
    setPostTitle("");
    setScriptureRef("");
    setScriptureText("");
    setFlierUrl("");
    setPostBody("");
    setPostModalOpen(false);
  }

  async function handleSaveAnnouncement(e) {
    e.preventDefault();
    setFeedMsg("");
    try {
      const payload = {
        branch_id: postBranchId || null,
        category: postCategory,
        title: postTitle,
        scripture_reference: scriptureRef || null,
        scripture_text: scriptureText || null,
        flier_url: flierUrl || null,
        body: postBody,
      };
      if (editingPostId) {
        await apiFetch(`/api/announcements/${editingPostId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setFeedMsg("Post updated.");
      } else {
        await apiFetch("/api/announcements", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setFeedMsg("Post published.");
      }
      closePostModal();
      await loadAnnouncements();
    } catch (err) {
      setFeedMsg(err.message);
    }
  }

  async function handleDeleteAnnouncement(post) {
    if (!window.confirm(`Delete "${post.title}"?`)) return;
    setFeedMsg("");
    try {
      await apiFetch(`/api/announcements/${post.id}`, {
        method: "DELETE",
      });
      setFeedMsg("Post deleted.");
      await loadAnnouncements();
    } catch (err) {
      setFeedMsg(err.message);
    }
  }

  async function handleToggleLike(postId) {
    try {
      await apiFetch(`/api/announcements/${postId}/like`, { method: "POST" });
      await loadAnnouncements();
    } catch (err) {
      setFeedMsg(err.message);
    }
  }

  async function handleAddComment(e, postId) {
    e.preventDefault();
    const content = (commentDrafts[postId] || "").trim();
    if (!content) return;
    try {
      await apiFetch(`/api/announcements/${postId}/comments`, {
        method: "POST",
        body: JSON.stringify({ content }),
      });
      setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
      await loadAnnouncements();
    } catch (err) {
      setFeedMsg(err.message);
    }
  }

  // --- Roles & Permissions Handlers ---

  function onSelectUserToAssign(userId) {
    setSelectedUserId(userId);
    const foundUser = users.find((u) => String(u.id) === String(userId));
    if (foundUser && foundUser.role_id) {
      setSelectedUserRoleId(String(foundUser.role_id));
    }
  }

  async function handleAssignUserRole(e) {
    e.preventDefault();
    if (!selectedUserId || !selectedUserRoleId) return;
    setRoleStatusMsg("");
    try {
      await apiFetch(`/api/users/${selectedUserId}`, {
        method: "PATCH",
        body: JSON.stringify({ role_id: selectedUserRoleId }),
      });
      setRoleStatusMsg("User role updated successfully.");
      await loadUsers();
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }

  function onSelectRoleToEdit(roleId) {
    setSelectedRoleId(roleId);
    const found = roles.find((r) => String(r.id) === String(roleId));
    if (found) {
      setEditRoleDesc(found.description || "");
      setEditRolePerms(Array.isArray(found.permissions) ? found.permissions : []);
    }
  }

  function togglePermInList(list, perm) {
    return list.includes(perm) ? list.filter((p) => p !== perm) : [...list, perm];
  }

  async function handleCreateCustomRole(e) {
    e.preventDefault();
    setRoleStatusMsg("");
    try {
      await apiFetch("/api/roles", {
        method: "POST",
        body: JSON.stringify({
          name: newRoleName,
          description: newRoleDesc || null,
          permissions: newRolePerms,
        }),
      });
      setNewRoleName("");
      setNewRoleDesc("");
      setNewRolePerms([]);
      setRoleStatusMsg("Custom role created.");
      await loadRoles();
    } catch (err) {
      setRoleStatusMsg(err.message);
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
      await loadRoles();
    } catch (err) {
      setRoleStatusMsg(err.message);
    }
  }

  // --- Navigation Items ---

  const navItems = useMemo(() => {
    const items = [];
    if (!isMemberOnly) {
      items.push({ id: "dashboard", label: "Dashboard" });
    }
    if (hasPermission("members.view")) {
      items.push({ id: "members", label: "Members & Directory" });
    }
    items.push({ id: "my_profile", label: "My Profile & QR Pass" });
    if (isMemberOnly || myMemberProfile) {
      items.push({ id: "my_contributions", label: "My Contributions" });
    }
    if (hasPermission("departments.view") || isAnyDeptLeader) {
      items.push({ id: "departments", label: "Departments" });
    }
    if (hasPermission("events.view") || isAnyDeptLeader) {
      items.push({ id: "events", label: "Events & Attendance" });
    }
    if (hasPermission("welfare.view")) {
      items.push({ id: "welfare", label: "Welfare" });
    }
    if (hasPermission("contributions.view")) {
      items.push({ id: "contributions", label: "Contributions" });
    }
    if (hasPermission("reports.view") || hasPermission("audit.view")) {
      items.push({ id: "reports", label: "Reports & Audits" });
    }
    items.push({ id: "announcements", label: "Newsletter & Feed" });
    if (isGlobalAdmin || hasPermission("branches.manage") || hasPermission("church.manage")) {
      items.push({ id: "branches", label: "Branches & Settings" });
    }
    if (isGlobalAdmin || hasPermission("roles.manage")) {
      items.push({ id: "roles", label: "Roles & Permissions" });
    }
    return items;
  }, [isMemberOnly, myMemberProfile, hasPermission, isGlobalAdmin, isAnyDeptLeader]);
if (loadingAuth) {
    return (
      <div className="min-h-screen bg-[#f5faf7] flex items-center justify-center text-emerald-900">
        Loading VineYard...
      </div>
    );
  }

  // --- Public / Unauthenticated Views ---

  if (!profile) {
    return (
      <div className="min-h-screen bg-[#f5faf7] flex flex-col justify-center items-center p-4 text-emerald-950">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-emerald-100 p-6 sm:p-8 space-y-5">
          <div className="text-center space-y-1">
            <h1 className="text-2xl font-bold text-emerald-950">VineYard</h1>
            <p className="text-sm text-emerald-700">Church Management & Operations Platform</p>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {authError}
            </div>
          )}
          {authNotice && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
              {authNotice}
            </div>
          )}

          {authMode === "usher_checkin" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-emerald-950">Usher QR Check-In</h2>
                <button
                  type="button"
                  onClick={() => {
                    window.history.replaceState({}, document.title, "/");
                    setAuthMode("login");
                  }}
                  className="text-xs text-emerald-700 underline"
                >
                  Staff Login
                </button>
              </div>
              <p className="text-xs text-emerald-800/80">
                Scan congregant member QR passes with your camera or barcode scanner to record attendance.
              </p>

              {usherCheckinMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                  {usherCheckinMsg}
                </div>
              )}
              {usherCheckinError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {usherCheckinError}
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <select
                  value={usherStatus}
                  onChange={(e) => setUsherStatus(e.target.value)}
                  className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                </select>
                <button
                  type="button"
                  onClick={() => setUsherCameraOpen((v) => !v)}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  {usherCameraOpen ? "Close Camera" : "Open Camera Scanner"}
                </button>
              </div>

              <CameraQrScanner
                active={usherCameraOpen}
                onDetected={submitPublicUsherQr}
                onStop={() => setUsherCameraOpen(false)}
              />

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitPublicUsherQr(usherQrInput);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={usherQrInput}
                  onChange={(e) => setUsherQrInput(e.target.value)}
                  placeholder="Or paste / scan QR payload..."
                  className="flex-1 border border-emerald-200 rounded-lg px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                >
                  Check In
                </button>
              </form>
            </div>
          )}

          {authMode === "member_signup" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-emerald-950">
                  Member Self-Registration
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    window.history.replaceState({}, document.title, "/");
                    setAuthMode("login");
                  }}
                  className="text-xs text-emerald-700 underline"
                >
                  Sign In Instead
                </button>
              </div>

              {selfSignupResult ? (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3 text-xs text-emerald-950">
                  <p className="font-semibold text-sm">Registration Complete!</p>
                  <p>{selfSignupResult.message}</p>
                  {selfSignupResult.invite_url && (
                    <a
                      href={selfSignupResult.invite_url}
                      className="block w-full text-center py-2.5 px-3 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700"
                    >
                      Set Password & Open Profile
                    </a>
                  )}
                </div>
              ) : (
                <form onSubmit={handleMemberSelfSignup} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">First Name</label>
                      <input
                        type="text"
                        required
                        value={selfFirstName}
                        onChange={(e) => setSelfFirstName(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Last Name</label>
                      <input
                        type="text"
                        required
                        value={selfLastName}
                        onChange={(e) => setSelfLastName(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Phone</label>
                      <input
                        type="text"
                        required
                        value={selfPhone}
                        onChange={(e) => setSelfPhone(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Email (Optional)</label>
                      <input
                        type="email"
                        value={selfEmail}
                        onChange={(e) => setSelfEmail(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Gender</label>
                      <select
                        value={selfGender}
                        onChange={(e) => setSelfGender(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                      >
                        <option value="">Select</option>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Date of Birth</label>
                      <input
                        type="date"
                        value={selfDob}
                        onChange={(e) => setSelfDob(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Residential Address</label>
                    <input
                      type="text"
                      value={selfAddress}
                      onChange={(e) => setSelfAddress(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
                  >
                    Complete Registration
                  </button>
                </form>
              )}
            </div>
          )}

          {authMode === "login" && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Email or Phone</label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  placeholder="admin@church.org or +233..."
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
              >
                Sign In
              </button>
              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => setAuthMode("forgot")}
                  className="text-emerald-700 hover:underline"
                >
                  Forgot password?
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode("signup")}
                  className="font-semibold text-emerald-800 hover:underline"
                >
                  Register a Church Account
                </button>
              </div>
            </form>
          )}

          {authMode === "signup" && (
            <form onSubmit={handleChurchSignup} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Church Name</label>
                <input
                  type="text"
                  required
                  value={signupChurchName}
                  onChange={(e) => setSignupChurchName(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Main Branch Name</label>
                <input
                  type="text"
                  required
                  value={signupBranchName}
                  onChange={(e) => setSignupBranchName(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-emerald-800">Branch Address</label>
                  <input
                    type="text"
                    value={signupBranchAddress}
                    onChange={(e) => setSignupBranchAddress(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-800">Branch Phone</label>
                  <input
                    type="text"
                    value={signupBranchPhone}
                    onChange={(e) => setSignupBranchPhone(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Admin Full Name</label>
                <input
                  type="text"
                  required
                  value={signupAdminName}
                  onChange={(e) => setSignupAdminName(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-emerald-800">Admin Email</label>
                  <input
                    type="email"
                    value={signupAdminEmail}
                    onChange={(e) => setSignupAdminEmail(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-800">Admin Phone</label>
                  <input
                    type="text"
                    value={signupAdminPhone}
                    onChange={(e) => setSignupAdminPhone(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
              >
                Create Church Account
              </button>
              <div className="text-center text-xs pt-1">
                <button
                  type="button"
                  onClick={() => setAuthMode("login")}
                  className="text-emerald-700 hover:underline"
                >
                  Already have an account? Sign In
                </button>
              </div>
            </form>
          )}

          {authMode === "forgot" && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Account Email or Phone</label>
                <input
                  type="text"
                  required
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
              >
                Request Reset Token
              </button>
              <div className="text-center text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMode("login")}
                  className="text-emerald-700 hover:underline"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          )}

          {(authMode === "reset" || authMode === "invite") && (
            <form
              onSubmit={authMode === "invite" ? handleAcceptInvite : handleResetPassword}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  {authMode === "invite" ? "Invite Token" : "Reset Token"}
                </label>
                <input
                  type="text"
                  required
                  value={resetTokenInput}
                  onChange={(e) => setResetTokenInput(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">New Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
              >
                {authMode === "invite" ? "Set Password & Open Profile" : "Reset Password"}
              </button>
              <div className="text-center text-xs">
                <button
                  type="button"
                  onClick={() => setAuthMode("login")}
                  className="text-emerald-700 hover:underline"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  // --- Authenticated Workspace ---

  const canWriteMembers = hasPermission("members.write");
  const canWriteDepartments = hasPermission("departments.write");
  const canAssignDeptRoles =
    canWriteDepartments || hasPermission("members.write") || isAnyDeptLeader;
  const canWriteEvents = hasPermission("events.write") || isAnyDeptLeader;
  const canViewAllContributions = hasPermission("contributions.view");
  const canWriteContributions = hasPermission("contributions.write");
  const canVoidContributions = hasPermission("contributions.void");
  const canManageCategories = hasPermission("categories.manage");
  const canEditAnnouncements = hasPermission("announcements.write");
  const canManageBranchesAndChurch =
    isGlobalAdmin || hasPermission("branches.manage") || hasPermission("church.manage");
  const canManageRoles = isGlobalAdmin || hasPermission("roles.manage");

  const activeDashboardCurrency = dashboardBranchFilter
    ? getBranchCurrency(dashboardBranchFilter)
    : dashboardSummary?.currency || getBranchCurrency("");

  return (
    <div className="min-h-screen bg-[#f5faf7] text-emerald-950 flex flex-col">
      {/* Top Bar with Centered Bold Brand & Church/Branch Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-emerald-100 px-4 py-3 grid grid-cols-[auto_1fr_auto] items-center gap-3">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open menu"
          className="p-2 rounded-lg border border-emerald-200 text-emerald-900 hover:bg-emerald-50 justify-self-start"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <div className="text-center min-w-0 px-2">
          <div className="font-extrabold text-xl tracking-tight text-emerald-950 leading-tight">
            VineYard
          </div>
          {headerOrganizationLabel && (
            <div className="font-bold text-xs sm:text-sm text-emerald-800 truncate">
              {headerOrganizationLabel}
            </div>
          )}
        </div>

        <div className="w-9" aria-hidden="true" />
      </header>

      {/* Slide-Over Navigation Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-emerald-950/30"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-white h-full border-r border-emerald-100 flex flex-col justify-between p-4">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-emerald-100">
                <div>
                  <div className="font-extrabold text-lg text-emerald-950">VineYard</div>
                  {headerOrganizationLabel && (
                    <div className="text-xs font-semibold text-emerald-800">
                      {headerOrganizationLabel}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50"
                >
                  ✕
                </button>
              </div>

              <nav className="space-y-1">
                {navItems.map((item) => {
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setDrawerOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                        active
                          ? "bg-emerald-600 text-white"
                          : "text-emerald-900 hover:bg-emerald-50"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 border-t border-emerald-100 space-y-2">
              <div className="px-2 text-xs text-emerald-800">
                <div className="font-semibold text-emerald-950 truncate">{profile.full_name}</div>
                <div className="truncate">{profile.email || profile.phone || ""}</div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 px-3 rounded-lg bg-rose-50 text-rose-700 text-sm font-medium hover:bg-rose-100 text-left"
              >
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex">
        <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
          {/* Dashboard Overview with Branch Switcher for super_admin & church_admin */}
          {activeTab === "dashboard" && !isMemberOnly && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Dashboard Overview</h2>
                  <p className="text-sm text-emerald-800/80">
                    {dashboardBranchFilter
                      ? `Showing metrics for ${
                          branchNameById[String(dashboardBranchFilter)] || "Selected Branch"
                        }.`
                      : "Consolidated church directory, department, and contribution totals."}
                  </p>
                </div>

                {isGlobalAdmin && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-emerald-800">Branch View:</label>
                    <select
                      value={dashboardBranchFilter}
                      onChange={(e) => {
                        const bId = e.target.value;
                        setDashboardBranchFilter(bId);
                        loadDashboardOverview(dashboardCategoryFilter, bId);
                      }}
                      className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white font-medium text-emerald-950"
                    >
                      <option value="">All Branches (Consolidated)</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({(b.currency || "GHS").toUpperCase()})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-xl border border-emerald-100 p-4">
                  <div className="text-xs text-emerald-700 font-medium">Posted Contributions</div>
                  <div className="text-2xl font-bold mt-1">
                    {activeDashboardCurrency} {dashboardSummary?.posted_total ?? "0.00"}
                  </div>
                  {!dashboardBranchFilter &&
                    Array.isArray(dashboardSummary?.by_branch) &&
                    dashboardSummary.by_branch.length > 1 && (
                      <div className="mt-2 pt-2 border-t border-emerald-50 space-y-0.5 text-[11px] text-emerald-800">
                        {dashboardSummary.by_branch.map((bb) => (
                          <div key={bb.branch_id} className="flex justify-between">
                            <span className="truncate pr-2">{bb.branch_name}:</span>
                            <span className="font-semibold">
                              {bb.currency} {bb.posted_total}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                </div>
                <div className="bg-white rounded-xl border border-emerald-100 p-4">
                  <div className="text-xs text-emerald-700 font-medium">Members</div>
                  <div className="text-2xl font-bold mt-1">{members.length}</div>
                </div>
                <div className="bg-white rounded-xl border border-emerald-100 p-4">
                  <div className="text-xs text-emerald-700 font-medium">Departments</div>
                  <div className="text-2xl font-bold mt-1">{departments.length}</div>
                </div>
                <div className="bg-white rounded-xl border border-emerald-100 p-4">
                  <div className="text-xs text-emerald-700 font-medium">Announcements</div>
                  <div className="text-2xl font-bold mt-1">{announcements.length}</div>
                </div>
              </div>

              {hasPermission("contributions.view") && (
                <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-base text-emerald-950">Recent Contributions</h3>
                    <select
                      value={dashboardCategoryFilter}
                      onChange={(e) => {
                        const catId = e.target.value;
                        setDashboardCategoryFilter(catId);
                        loadDashboardOverview(catId, dashboardBranchFilter);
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
                  </div>

                  {dashboardRecentContribs.length === 0 ? (
                    <p className="text-sm text-emerald-800/70">No contributions recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-emerald-50 text-sm">
                      {dashboardRecentContribs.map((c) => {
                        const currCode = c.currency || getBranchCurrency(c.branch_id);
                        return (
                          <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                            <div>
                              <span className="font-medium">
                                {c.category_name || categoryNameById[String(c.category_id)] || "Contribution"}
                              </span>
                              <span className="text-xs text-emerald-700 ml-2">
                                {c.contributor_name || c.member_name || "Whole Church"}
                              </span>
                              <span className="text-xs text-emerald-600 ml-2">
                                {c.transaction_date} • {c.payment_method}
                              </span>
                            </div>
                            <span className="font-semibold">
                              {currCode} {c.amount} ({c.status})
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Self-Service Member Profile & QR Pass */}
          {activeTab === "my_profile" && (
            <section className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-emerald-950">My Profile & Member QR Pass</h2>
                <p className="text-sm text-emerald-800/80">
                  View your church membership details, assigned departments, and personal QR check-in pass.
                </p>
              </div>

              {myProfileMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  {myProfileMsg}
                </div>
              )}

              {!myMemberProfile ? (
                <div className="bg-white rounded-xl border border-emerald-100 p-6 text-sm text-emerald-800/80 space-y-1">
                  <p className="font-semibold text-emerald-950">No linked member record found</p>
                  <p>
                    Signed in as <span className="font-medium">{profile.full_name}</span> ({profile.email || profile.phone}).
                    Ask your church administrator to link your user account to a member profile if you need a personal QR pass.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="bg-white rounded-xl border border-emerald-100 p-5 flex flex-col items-center text-center space-y-3">
                    <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                      Personal Check-In QR Pass
                    </span>
                    {myMemberProfile.qr_payload || myMemberProfile.qr_token ? (
                      <img
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
                          myMemberProfile.qr_payload ||
                            `VY-MEM:${myMemberProfile.id}:${myMemberProfile.qr_token}`
                        )}`}
                        alt="My Member QR Pass"
                        className="w-48 h-48 rounded-xl border border-emerald-200 bg-white p-2"
                      />
                    ) : null}
                    <div>
                      <div className="font-bold text-base text-emerald-950">
                        {myMemberProfile.first_name} {myMemberProfile.last_name}
                      </div>
                      <div className="text-xs text-emerald-700">
                        {branchNameById[String(myMemberProfile.branch_id)] || "Main Branch"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePrintMemberPass(myMemberProfile)}
                      className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                    >
                      Print / Save QR Pass
                    </button>
                  </div>

                  <div className="lg:col-span-2 bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
                    <h3 className="font-semibold text-base text-emerald-950">Membership Details</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                      <div>
                        <span className="text-xs text-emerald-700 block">Full Name</span>
                        <span className="font-medium">
                          {myMemberProfile.first_name} {myMemberProfile.last_name}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-emerald-700 block">Status</span>
                        <span className="font-medium capitalize">
                          {myMemberProfile.membership_status}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-emerald-700 block">Gender</span>
                        <span className="font-medium">{myMemberProfile.gender || "—"}</span>
                      </div>
                      <div>
                        <span className="text-xs text-emerald-700 block">Date of Birth</span>
                        <span className="font-medium">{myMemberProfile.date_of_birth || "—"}</span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-xs text-emerald-700 block">Departments</span>
                        <span className="font-medium">
                          {myMemberDepts.length > 0
                            ? myMemberDepts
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
                    </div>

                    <form onSubmit={handleSaveMyProfile} className="pt-4 border-t border-emerald-100 space-y-3">
                      <h4 className="text-xs font-semibold uppercase text-emerald-800">
                        Update My Contact Information
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-emerald-800">Phone</label>
                          <input
                            type="text"
                            required
                            value={myEditPhone}
                            onChange={(e) => setMyEditPhone(e.target.value)}
                            className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-emerald-800">Email</label>
                          <input
                            type="email"
                            value={myEditEmail}
                            onChange={(e) => setMyEditEmail(e.target.value)}
                            className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Residential Address</label>
                        <input
                          type="text"
                          value={myEditAddress}
                          onChange={(e) => setMyEditAddress(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                      >
                        Save My Contact Info
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Self-Service Personal Contributions & Receipts */}
          {activeTab === "my_contributions" && (
            <section className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-emerald-950">My Contributions & Receipts</h2>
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
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Receipt</th>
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
                        const currCode = c.currency || getBranchCurrency(c.branch_id);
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

          {/* Departments & Workspace */}
          {activeTab === "departments" && (
            <section className="space-y-6">
              {workspaceDeptId && activeWorkspaceDept ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold uppercase text-emerald-700">
                        Department Workspace
                      </span>
                      <h2 className="text-xl font-bold text-emerald-950">{activeWorkspaceDept.name}</h2>
                      <p className="text-sm text-emerald-800/80">
                        {activeWorkspaceDept.description || "Manage department members, events, and projects."}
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
                        Department Members ({deptWorkspace?.members?.length || 0})
                      </h3>
                      {(deptWorkspace?.members || []).length === 0 ? (
                        <p className="text-sm text-emerald-800/70">No members assigned yet.</p>
                      ) : (
                        <div className="divide-y divide-emerald-50 text-sm">
                          {(deptWorkspace?.members || []).map((dm) => (
                            <div key={dm.member_id} className="py-2 flex items-center justify-between gap-2">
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
                        Department Events ({deptWorkspace?.events?.length || 0})
                      </h3>
                      {(deptWorkspace?.events || []).length === 0 ? (
                        <p className="text-sm text-emerald-800/70">No events for this department yet.</p>
                      ) : (
                        <div className="divide-y divide-emerald-50 text-sm">
                          {(deptWorkspace?.events || []).map((ev) => (
                            <div key={ev.id} className="py-2 flex items-center justify-between gap-2">
                              <div>
                                <div className="font-medium text-emerald-950">{ev.title}</div>
                                <div className="text-xs text-emerald-700">
                                  {ev.event_date} • {ev.event_type}
                                </div>
                              </div>
                              <span className="text-xs font-semibold text-emerald-900">
                                {ev.attendance_count ?? 0} checked in
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                    <h3 className="font-semibold text-base text-emerald-950">Department Projects / Causes</h3>
                    {deptCauses.filter(
                      (c) => String(c.department_id) === String(activeWorkspaceDept.id)
                    ).length === 0 ? (
                      <p className="text-sm text-emerald-800/70">No projects for this department yet.</p>
                    ) : (
                      <div className="divide-y divide-emerald-50 text-sm">
                        {deptCauses
                          .filter((c) => String(c.department_id) === String(activeWorkspaceDept.id))
                          .map((c) => {
                            const projCurr = c.currency || getBranchCurrency(c.branch_id);
                            return (
                              <div key={c.id} className="py-2 flex items-center justify-between gap-2">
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
                        View existing departments, open department workspaces, assign roles, and track departmental projects.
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
                          <th className="py-3 px-4">Department</th>
                          <th className="py-3 px-4">Branch</th>
                          <th className="py-3 px-4">Description</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-emerald-50">
                        {departments.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-6 px-4 text-center text-emerald-800/70">
                              No departments created yet.
                            </td>
                          </tr>
                        ) : (
                          departments.map((d) => (
                            <tr key={d.id} className="hover:bg-emerald-50/40">
                              <td className="py-3 px-4 font-medium whitespace-nowrap">
                                <span>{d.name}</span>
                                {leaderDeptIds.has(String(d.id)) && (
                                  <span className="ml-2 text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                    Department Leader
                                  </span>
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

                  <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
                    <h3 className="font-semibold text-base text-emerald-950">Department Projects & Causes</h3>
                    {deptCauses.length === 0 ? (
                      <p className="text-sm text-emerald-800/70">No department projects or causes yet.</p>
                    ) : (
                      <div className="divide-y divide-emerald-50 text-sm">
                        {deptCauses.map((c) => {
                          const projCurr = c.currency || getBranchCurrency(c.branch_id);
                          return (
                            <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-medium text-emerald-950">{c.title}</span>
                                <span className="text-xs text-emerald-700 ml-2">
                                  {c.department_name || branchNameById[String(c.department_id)] || "Department"}
                                </span>
                                {c.description && (
                                  <p className="text-xs text-emerald-800/75 mt-0.5">{c.description}</p>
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
                    )}
                  </div>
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
                      <label className="block text-xs font-medium text-emerald-800">Department Name</label>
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
                      <label className="block text-xs font-medium text-emerald-800">Description</label>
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
                      <h3 className="font-semibold text-base text-emerald-950">Assign Department Role</h3>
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
                        <label className="block text-xs font-medium text-emerald-800">Department</label>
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
                      <h3 className="font-semibold text-base text-emerald-950">Create Department Project</h3>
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
                        <label className="block text-xs font-medium text-emerald-800">Department</label>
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
                      <label className="block text-xs font-medium text-emerald-800">Project Title</label>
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
                      <label className="block text-xs font-medium text-emerald-800">Target Amount</label>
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
                      <label className="block text-xs font-medium text-emerald-800">Description</label>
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

          {/* Events, Attendance & Truancy */}
          {activeTab === "events" && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Events & Attendance</h2>
                  <p className="text-sm text-emerald-800/80">
                    View scheduled events, scan member QR codes with front/back camera, share usher check-in links, and follow up on truant members.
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
                      <th className="py-3 px-4">Event</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Branch</th>
                      <th className="py-3 px-4 text-right">Attendance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-50">
                    {events.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 px-4 text-center text-emerald-800/70">
                          No events scheduled yet.
                        </td>
                      </tr>
                    ) : (
                      events.map((ev) => (
                        <tr
                          key={ev.id}
                          onClick={() => loadEventsAndAttendance(String(ev.id))}
                          className={`cursor-pointer hover:bg-emerald-50/40 ${
                            String(selectedEventId) === String(ev.id) ? "bg-emerald-50/60" : ""
                          }`}
                        >
                          <td className="py-3 px-4 font-medium whitespace-nowrap">{ev.title}</td>
                          <td className="py-3 px-4 whitespace-nowrap">{ev.event_date}</td>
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
                        {events.map((ev) => (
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
                        <p className="py-3 text-emerald-800/70">No attendance records for this event yet.</p>
                      ) : (
                        filteredAttendees.map((rec) => (
                          <div key={rec.id} className="py-2 flex items-center justify-between gap-2">
                            <div>
                              <span className="font-medium">{rec.member_name}</span>
                              {rec.member_phone && (
                                <span className="text-xs text-emerald-800 ml-2">{rec.member_phone}</span>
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
                      No truant members match a streak of {truancyStreakFilter} or more missed events.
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
            </section>
          )}

          {/* Create Event / Service Modal */}
          {eventModalOpen &&
            (canWriteEvents || (eventLockedDeptId && canManageDeptWorkspace(eventLockedDeptId))) && (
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
                      <label className="block text-xs font-medium text-emerald-800">Event Type</label>
                      <input
                        type="text"
                        value={eventType}
                        onChange={(e) => setEventType(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Department</label>
                      {eventLockedDeptId ? (
                        <input
                          type="text"
                          readOnly
                          value={
                            departments.find((d) => String(d.id) === String(eventLockedDeptId))?.name ||
                            "Assigned Department"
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
                      <label className="block text-xs font-medium text-emerald-800">Start Time</label>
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

          {/* Welfare & Care */}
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
                          {w.details && <p className="text-xs text-emerald-800/75 mt-0.5">{w.details}</p>}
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
                      <h3 className="font-semibold text-base text-emerald-950">Submit Welfare Report</h3>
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
                        <label className="block text-xs font-medium text-emerald-800">Member (Optional)</label>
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
                        <label className="block text-xs font-medium text-emerald-800">Wellbeing Status</label>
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
                      <label className="block text-xs font-medium text-emerald-800">Details (Optional)</label>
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

          {/* Branches, Subscription & Settings */}
          {activeTab === "branches" && canManageBranchesAndChurch && (
            <section className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-emerald-950">
                  Branches, Subscription & Settings
                </h2>
                <p className="text-sm text-emerald-800/80">
                  Manage church branches (including each branch&apos;s currency), subscription plan, and organization profile.
                </p>
              </div>

              {branchSettingsMsg && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  {branchSettingsMsg}
                </div>
              )}

              {/* Organization Subscription Card */}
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
                      • Plan: <span className="font-semibold">{church?.plan_name || "pilot"}</span>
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
                    <label className="block text-xs font-medium text-emerald-800">Billing Status</label>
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
                  <h3 className="font-semibold text-base text-emerald-950">Organization Settings</h3>
                  <div>
                    <label className="block text-xs font-medium text-emerald-800">Church Name</label>
                    <input
                      type="text"
                      required
                      value={churchNameInput}
                      onChange={(e) => setChurchNameInput(e.target.value)}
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
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Branch Name</label>
                      <input
                        type="text"
                        required
                        value={newBranchName}
                        onChange={(e) => setNewBranchName(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Currency</label>
                      <input
                        type="text"
                        required
                        value={newBranchCurrency}
                        onChange={(e) => setNewBranchCurrency(e.target.value)}
                        placeholder="GHS, USD, GBP, EUR"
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

              {editingBranchId && (
                <form
                  onSubmit={handleUpdateBranch}
                  className="bg-white rounded-xl border border-emerald-200 p-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-base text-emerald-950">Edit Branch</h3>
                    <button
                      type="button"
                      onClick={() => setEditingBranchId(null)}
                      className="text-xs text-emerald-700 underline"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Branch Name</label>
                      <input
                        type="text"
                        required
                        value={editBranchName}
                        onChange={(e) => setEditBranchName(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Currency</label>
                      <input
                        type="text"
                        required
                        value={editBranchCurrency}
                        onChange={(e) => setEditBranchCurrency(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Status</label>
                      <select
                        value={editBranchStatus}
                        onChange={(e) => setEditBranchStatus(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                      >
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Address</label>
                      <input
                        type="text"
                        value={editBranchAddress}
                        onChange={(e) => setEditBranchAddress(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Phone</label>
                      <input
                        type="text"
                        value={editBranchPhone}
                        onChange={(e) => setEditBranchPhone(e.target.value)}
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-emerald-900">
                    <input
                      type="checkbox"
                      checked={editBranchIsMain}
                      onChange={(e) => setEditBranchIsMain(e.target.checked)}
                    />
                    <span>Set as main branch</span>
                  </label>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    Save Branch Changes
                  </button>
                </form>
              )}

              <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-2">
                <h3 className="font-semibold text-base text-emerald-950">Branches</h3>
                <div className="divide-y divide-emerald-50 text-sm">
                  {branches.map((b) => (
                    <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <span className="font-medium">{b.name}</span>
                        <span className="ml-2 text-xs font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-200">
                          {(b.currency || "GHS").toUpperCase()}
                        </span>
                        {b.is_main && (
                          <span className="ml-2 text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            Main Branch
                          </span>
                        )}
                        {b.address && <span className="block text-xs text-emerald-700">{b.address}</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-emerald-800">{b.status}</span>
                        <button
                          type="button"
                          onClick={() => startEditingBranch(b)}
                          className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* Contributions & Categories */}
          {activeTab === "contributions" && canViewAllContributions && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Contributions & Categories</h2>
                  <p className="text-sm text-emerald-800/80">
                    Filter by member or category, manage giving categories, and record entries in a modal.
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

              {/* Member & Category Filter Bar */}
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
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Contributor</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Amount</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-50">
                    {contributions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 px-4 text-center text-emerald-800/70">
                          No contributions match the current filter.
                        </td>
                      </tr>
                    ) : (
                      contributions.map((c) => {
                        const currCode = c.currency || getBranchCurrency(c.branch_id);
                        return (
                          <tr key={c.id} className="hover:bg-emerald-50/40">
                            <td className="py-3 px-4 whitespace-nowrap">{c.transaction_date}</td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              {c.contributor_name || c.member_name || "Whole Church"}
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
                      <h3 className="font-semibold text-base text-emerald-950">Record Contribution</h3>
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
                              {b.name} ({(b.currency || "GHS").toUpperCase()})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Category</label>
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
                                  !contribMemberId ? "bg-emerald-50 text-emerald-900" : "text-emerald-950"
                                }`}
                              >
                                Whole Church
                              </button>
                              {filteredDropdownMembers.length === 0 ? (
                                <div className="px-2.5 py-2 text-emerald-700/70">No matching members</div>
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
                                        isSelected ? "bg-emerald-50 font-semibold text-emerald-900" : "text-emerald-950"
                                      }`}
                                    >
                                      <div>
                                        {m.first_name} {m.last_name}
                                      </div>
                                      {m.phone && (
                                        <div className="text-[11px] text-emerald-700">{m.phone}</div>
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
                        <label className="block text-xs font-medium text-emerald-800">Contributor Label</label>
                        <input
                          type="text"
                          value={contributorName}
                          onChange={(e) => setContributorName(e.target.value)}
                          placeholder={contribMemberId ? "Optional override" : "Defaults to Whole Church"}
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
                        <label className="block text-xs font-medium text-emerald-800">Payment Method</label>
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
                        <label className="block text-xs font-medium text-emerald-800">Reference Number</label>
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
                      <h3 className="font-semibold text-base text-emerald-950">Add Contribution Category</h3>
                      <button
                        type="button"
                        onClick={() => setContribModalMode(null)}
                        className="text-xs text-emerald-700 underline"
                      >
                        Cancel
                      </button>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Category Name</label>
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
                      <label className="block text-xs font-medium text-emerald-800">Description (Optional)</label>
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

          {/* Reports & Audits */}
          {activeTab === "reports" && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Reports & Audits</h2>
                  <p className="text-sm text-emerald-800/80">
                    Run contribution reports by branch currency, download CSV exports, and inspect audit logs.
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
                      onClick={() => handleDownloadCsv("/api/exports/audit-logs.csv", "audit-logs.csv")}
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
                <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-base text-emerald-950">Contribution Report</h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={reportBranchFilter}
                        onChange={(e) => {
                          const bId = e.target.value;
                          setReportBranchFilter(bId);
                          loadReportsAndAudits(bId, reportType);
                        }}
                        className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
                      >
                        <option value="">All Branches</option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({(b.currency || "GHS").toUpperCase()})
                          </option>
                        ))}
                      </select>
                      <select
                        value={reportType}
                        onChange={(e) => setReportType(e.target.value)}
                        className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
                      >
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly (Sun–Sat)</option>
                        <option value="monthly">Monthly</option>
                        <option value="yearly">Yearly</option>
                        <option value="categories">By Category</option>
                        <option value="departments">By Department</option>
                        <option value="voided">Voided Entries</option>
                      </select>
                    </div>
                  </div>

                  {reportResult && !Array.isArray(reportResult) && reportResult.posted_total !== undefined && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                      <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-100">
                        <span className="text-xs text-emerald-700 block">Currency</span>
                        <span className="font-bold text-emerald-950">
                          {reportResult.currency || getBranchCurrency(reportBranchFilter)}
                        </span>
                      </div>
                      <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-100">
                        <span className="text-xs text-emerald-700 block">Posted Total</span>
                        <span className="font-bold text-emerald-950">
                          {reportResult.currency || getBranchCurrency(reportBranchFilter)}{" "}
                          {reportResult.posted_total}
                        </span>
                      </div>
                      <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-100">
                        <span className="text-xs text-emerald-700 block">Posted Count</span>
                        <span className="font-bold text-emerald-950">
                          {reportResult.posted_count ?? 0}
                        </span>
                      </div>
                    </div>
                  )}

                  {Array.isArray(reportResult?.by_branch) && reportResult.by_branch.length > 0 && (
                    <div className="border border-emerald-100 rounded-lg p-3 space-y-1.5 text-xs">
                      <div className="font-semibold text-emerald-950">Breakdown by Branch Currency</div>
                      <div className="divide-y divide-emerald-50">
                        {reportResult.by_branch.map((bb) => (
                          <div key={bb.branch_id} className="py-1.5 flex items-center justify-between">
                            <span className="font-medium text-emerald-950">{bb.branch_name}</span>
                            <span className="font-semibold text-emerald-900">
                              {bb.currency} {bb.posted_total} ({bb.posted_count})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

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
                        <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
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

          {/* Members & Directory — Single-Line Sheet Table with View Modal */}
          {activeTab === "members" && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Members & Directory</h2>
                  <p className="text-sm text-emerald-800/80">
                    Sheet-style member directory. Click View on any row to inspect full details and actions.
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

              {/* Single-Line Sheet Table with Only "View" Action per Row */}
              <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
                    <tr>
                      <th className="py-2.5 px-4 whitespace-nowrap">Name</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Branch</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Phone</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Email</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-50">
                    {members.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 px-4 text-center text-emerald-800/70">
                          No members found.
                        </td>
                      </tr>
                    ) : (
                      members.map((m) => (
                        <tr key={m.id} className="hover:bg-emerald-50/40">
                          <td className="py-2.5 px-4 font-medium whitespace-nowrap">
                            {m.first_name} {m.last_name}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            {branchNameById[String(m.branch_id)] || "—"}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">{m.phone || "—"}</td>
                          <td className="py-2.5 px-4 whitespace-nowrap">{m.email || "—"}</td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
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
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleViewMemberDetails(m)}
                              className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {viewedMember && (
                <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
                  <div className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-bold text-emerald-950">
                          {viewedMember.first_name} {viewedMember.last_name}
                        </h3>
                        <p className="text-xs text-emerald-700">Member Details & Actions</p>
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
                          {branchNameById[String(viewedMember.branch_id)] || viewedMember.branch_id || "—"}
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
                        <span className="font-medium">{viewedMember.membership_status || "active"}</span>
                      </div>
                      <div>
                        <span className="text-xs text-emerald-700 block">Linked User Account</span>
                        <span className="font-medium">
                          {viewedMember.user_id
                            ? users.find((u) => String(u.id) === String(viewedMember.user_id))?.full_name ||
                              viewedMember.user_id
                            : "None"}
                        </span>
                      </div>
                      {(viewedMember.inactive_reason || inactiveReasons[String(viewedMember.id)]) && (
                        <div className="sm:col-span-2">
                          <span className="text-xs text-emerald-700 block">Inactive Reason</span>
                          <span className="font-medium text-amber-800">
                            {viewedMember.inactive_reason || inactiveReasons[String(viewedMember.id)]}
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
                            <span className="text-xs text-emerald-700 block">Member QR Pass Payload</span>
                            <code className="text-xs bg-emerald-50 text-emerald-950 px-2 py-1 rounded inline-block mt-0.5 break-all">
                              {viewedMember.qr_payload ||
                                (viewedMember.qr_token
                                  ? `VY-MEM:${viewedMember.id}:${viewedMember.qr_token}`
                                  : "—")}
                            </code>
                          </div>
                          {(viewedMember.invite_url || memberInviteLinks[String(viewedMember.id)]) && (
                            <div>
                              <span className="text-xs text-emerald-700 block">
                                Member Invite / Set-Password Link
                              </span>
                              <div className="flex flex-wrap items-center gap-2 mt-1">
                                <a
                                  href={
                                    viewedMember.invite_url || memberInviteLinks[String(viewedMember.id)]
                                  }
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-xs text-emerald-700 underline break-all"
                                >
                                  {viewedMember.invite_url || memberInviteLinks[String(viewedMember.id)]}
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
                      <h3 className="text-base font-bold text-emerald-950">Mark Member as Inactive</h3>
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
                        {memberModalMode === "edit" ? "Edit Member Information" : "Create New Member"}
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
                        <label className="block text-xs font-medium text-emerald-800">First Name</label>
                        <input
                          type="text"
                          required
                          value={memberForm.first_name}
                          onChange={(e) => setMemberForm((p) => ({ ...p, first_name: e.target.value }))}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Last Name</label>
                        <input
                          type="text"
                          required
                          value={memberForm.last_name}
                          onChange={(e) => setMemberForm((p) => ({ ...p, last_name: e.target.value }))}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Branch</label>
                        <select
                          required
                          value={memberForm.branch_id}
                          onChange={(e) => setMemberForm((p) => ({ ...p, branch_id: e.target.value }))}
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
                          onChange={(e) => setMemberForm((p) => ({ ...p, phone: e.target.value }))}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Email</label>
                        <input
                          type="email"
                          value={memberForm.email}
                          onChange={(e) => setMemberForm((p) => ({ ...p, email: e.target.value }))}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Membership Status</label>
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
                        <label className="block text-xs font-medium text-emerald-800">Inactive Reason</label>
                        <input
                          type="text"
                          value={memberForm.inactive_reason}
                          onChange={(e) => setMemberForm((p) => ({ ...p, inactive_reason: e.target.value }))}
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
                          onChange={(e) => setMemberForm((p) => ({ ...p, gender: e.target.value }))}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        >
                          <option value="">Select gender</option>
                          <option value="male">Male</option>
                          <option value="female">Female</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Date of Birth</label>
                        <input
                          type="date"
                          value={memberForm.date_of_birth}
                          onChange={(e) => setMemberForm((p) => ({ ...p, date_of_birth: e.target.value }))}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Link User Account (Optional)
                        </label>
                        <select
                          value={memberForm.user_id}
                          onChange={(e) => setMemberForm((p) => ({ ...p, user_id: e.target.value }))}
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
                      <label className="block text-xs font-medium text-emerald-800">Residential Address</label>
                      <input
                        type="text"
                        value={memberForm.address}
                        onChange={(e) => setMemberForm((p) => ({ ...p, address: e.target.value }))}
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

          {/* Newsletter & Announcements */}
          {activeTab === "announcements" && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-emerald-950">Newsletter & Announcements</h2>
                  <p className="text-sm text-emerald-800/80">
                    Scriptures, church fliers, and updates for the congregation. Everyone can like and comment.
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
                        {editingPostId ? "Edit Post / Flier / Scripture" : "Post Scripture, Flier, or Newsletter"}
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
                        <label className="block text-xs font-medium text-emerald-800">Post Type</label>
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
                        <label className="block text-xs font-medium text-emerald-800">Branch Scope (Optional)</label>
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
                        <label className="block text-xs font-medium text-emerald-800">Scripture Reference</label>
                        <input
                          type="text"
                          value={scriptureRef}
                          onChange={(e) => setScriptureRef(e.target.value)}
                          placeholder="e.g., Psalm 23:1-3"
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Flier Image URL or Upload</label>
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
                      <label className="block text-xs font-medium text-emerald-800">Scripture Passage (Optional)</label>
                      <textarea
                        rows={2}
                        value={scriptureText}
                        onChange={(e) => setScriptureText(e.target.value)}
                        placeholder="Paste scripture verse text..."
                        className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-emerald-800">Message / Newsletter Body</label>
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
                    <article key={post.id} className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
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
                          <div key={c.id} className="bg-emerald-50/50 rounded-lg px-3 py-2 text-xs">
                            <span className="font-semibold text-emerald-950">{c.author_name}: </span>
                            <span className="text-emerald-900">{c.content}</span>
                          </div>
                        ))}

                        <form onSubmit={(e) => handleAddComment(e, post.id)} className="flex gap-2 pt-1">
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

          {/* Roles & Permissions */}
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
                <h3 className="font-semibold text-base text-emerald-950">Assign System Role to User</h3>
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
                          const currentRole = roles.find((r) => String(r.id) === String(u.role_id));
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

              <form onSubmit={handleCreateCustomRole} className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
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
                    <label className="block text-xs font-medium text-emerald-800">Description</label>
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
                    <label key={perm} className="flex items-center gap-2 text-xs bg-emerald-50/50 p-2 rounded border border-emerald-100">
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

              <form onSubmit={handleSaveRolePermissions} className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
                <h3 className="font-semibold text-base text-emerald-950">Configure Role Permissions</h3>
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
                    <label className="block text-xs font-medium text-emerald-800">Description</label>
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
                    <label key={perm} className="flex items-center gap-2 text-xs bg-emerald-50/50 p-2 rounded border border-emerald-100">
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