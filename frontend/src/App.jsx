import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { QRCodeSVG } from "qrcode.react";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

const AUTH_BG_IMAGES = [
  "/auth-bg.jpg",
  "https://images.unsplash.com/photo-1506377247377-2a5b3b417ebb?auto=format&fit=crop&w=1600&q=80",
];

const TOKEN_KEYS = {
  access: "vineyard_access_token",
  refresh: "vineyard_refresh_token",
};

const PERMISSION_GROUPS = [
  {
    group: "Church & Branches",
    items: [
      { key: "church.manage", label: "Manage Church Settings" },
      { key: "branches.manage", label: "Manage Branches" },
      { key: "roles.manage", label: "Manage Roles & Permissions" },
      { key: "audit.view", label: "View Audit Logs" },
    ],
  },
  {
    group: "Members & Departments",
    items: [
      { key: "members.view", label: "View Members" },
      { key: "members.write", label: "Create & Edit Members" },
      { key: "departments.view", label: "View Departments" },
      { key: "departments.write", label: "Create & Manage Departments" },
    ],
  },
  {
    group: "Contributions & Reports",
    items: [
      { key: "contributions.view", label: "View Contributions" },
      { key: "contributions.write", label: "Record Contributions" },
      { key: "contributions.void", label: "Void / Replace Contributions" },
      { key: "categories.manage", label: "Manage Categories" },
      { key: "reports.view", label: "View Financial Reports" },
    ],
  },
  {
    group: "Engagement & Welfare",
    items: [
      { key: "announcements.write", label: "Post & Edit Announcements" },
      { key: "events.write", label: "Manage Events & Check-In" },
      { key: "welfare.view", label: "View Welfare Reports" },
      { key: "welfare.manage", label: "Review & Escalate Welfare" },
    ],
  },
];

function getStoredToken(key) {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function setStoredTokens(accessToken, refreshToken) {
  try {
    if (accessToken) {
      localStorage.setItem(TOKEN_KEYS.access, accessToken);
    } else {
      localStorage.removeItem(TOKEN_KEYS.access);
    }
    if (refreshToken) {
      localStorage.setItem(TOKEN_KEYS.refresh, refreshToken);
    } else {
      localStorage.removeItem(TOKEN_KEYS.refresh);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function formatMoney(amount, currency = "GHS") {
  const num = Number(amount || 0);
  const safeNum = Number.isFinite(num) ? num : 0;
  const code = (currency || "GHS").trim().toUpperCase();
  return `${code} ${safeNum.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getQueryParam(name) {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get(name) || "";
  } catch {
    return "";
  }
}

function CameraQrScanner({ onScan, active }) {
  const containerIdRef = useRef(
    `vy-qr-scanner-${Math.random().toString(36).slice(2, 9)}`
  );
  const scannerRef = useRef(null);
  const [cameraError, setCameraError] = useState("");
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!active) return undefined;
    let mounted = true;
    const html5QrCode = new Html5Qrcode(containerIdRef.current);
    scannerRef.current = html5QrCode;
    setCameraError("");

    html5QrCode
      .start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          if (mounted && decodedText && onScan) {
            onScan(decodedText.trim());
          }
        },
        () => {}
      )
      .then(() => {
        if (mounted) setScanning(true);
      })
      .catch((err) => {
        if (mounted) {
          setCameraError(
            err?.message || "Unable to access camera. Use manual QR payload entry below."
          );
          setScanning(false);
        }
      });

    return () => {
      mounted = false;
      setScanning(false);
      if (scannerRef.current) {
        scannerRef.current
          .stop()
          .then(() => scannerRef.current?.clear?.())
          .catch(() => {});
      }
    };
  }, [active, onScan]);

  if (!active) return null;

  return (
    <div className="space-y-2">
      <div
        id={containerIdRef.current}
        className="w-full max-w-sm rounded-xl overflow-hidden border border-emerald-200 bg-black min-h-[220px]"
      />
      <div className="text-xs text-emerald-700">
        {scanning ? "Camera active — point at a QR pass." : "Initializing camera..."}
      </div>
      {cameraError && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          {cameraError}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const initialJoinChurch = useMemo(() => getQueryParam("join_church"), []);
  const initialJoinBranch = useMemo(() => getQueryParam("join_branch"), []);
  const initialInviteToken = useMemo(() => getQueryParam("token"), []);

  const [accessToken, setAccessToken] = useState(() => getStoredToken(TOKEN_KEYS.access));
  const [refreshToken, setRefreshToken] = useState(() => getStoredToken(TOKEN_KEYS.refresh));
  const [profile, setProfile] = useState(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(getStoredToken(TOKEN_KEYS.access)));

  // Auth views: "login" | "church_signup" | "member_signup" | "set_password" | "forgot_password"
  const [authMode, setAuthMode] = useState(() => {
    if (initialInviteToken) return "set_password";
    if (initialJoinChurch) return "member_signup";
    return "login";
  });

  const [bgIndex, setBgIndex] = useState(0);
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authInfo, setAuthInfo] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Change password modal state
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [currentPasswordInput, setCurrentPasswordInput] = useState("");
  const [changeNewPasswordInput, setChangeNewPasswordInput] = useState("");
  const [changeConfirmPasswordInput, setChangeConfirmPasswordInput] = useState("");
  const [changePasswordMsg, setChangePasswordMsg] = useState("");
  const [changePasswordError, setChangePasswordError] = useState("");
  const [changePasswordSubmitting, setChangePasswordSubmitting] = useState(false);

  // Church signup form
  const [churchSignupForm, setChurchSignupForm] = useState({
    church_name: "",
    currency: "GHS",
    main_branch_name: "Main Branch",
    branch_address: "",
    branch_phone: "",
    admin_full_name: "",
    admin_email: "",
    admin_phone: "",
    password: "",
  });

  // Member self-signup form
  const [memberSignupForm, setMemberSignupForm] = useState({
    church_id: initialJoinChurch,
    branch_id: initialJoinBranch,
    first_name: "",
    last_name: "",
    phone: "",
    email: "",
    gender: "",
    date_of_birth: "",
    address: "",
  });
  const [memberSignupResult, setMemberSignupResult] = useState(null);

  // Set password / Forgot password forms
  const [inviteTokenInput, setInviteTokenInput] = useState(initialInviteToken);
  const [newPasswordInput, setNewPasswordInput] = useState("");
  const [confirmPasswordInput, setConfirmPasswordInput] = useState("");
  const [forgotIdentifier, setForgotIdentifier] = useState("");

  // Navigation & drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("dashboard");

  // Core church & directory state
  const [church, setChurch] = useState(null);
  const [branches, setBranches] = useState([]);
  const [roles, setRoles] = useState([]);
  const [users, setUsers] = useState([]);
  const [members, setMembers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [memberDeptMap, setMemberDeptMap] = useState({});

  // Dashboard state
  const [dashboardBranchId, setDashboardBranchId] = useState("");
  const [dashboardSummary, setDashboardSummary] = useState(null);

  // Member directory & modal state
  const [memberSearch, setMemberSearch] = useState("");
  const [memberBranchFilter, setMemberBranchFilter] = useState("");
  const [memberStatusFilter, setMemberStatusFilter] = useState("");
  const [selectedMember, setSelectedMember] = useState(null);
  const [editingMemberId, setEditingMemberId] = useState("");
  const [memberForm, setMemberForm] = useState({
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
  });
  const [memberMsg, setMemberMsg] = useState("");
  const [memberError, setMemberError] = useState("");
  const [lastCreatedInviteUrl, setLastCreatedInviteUrl] = useState("");
  const [copiedSignupLink, setCopiedSignupLink] = useState(false);

  // Department view, assignment & projects state
  const [activeDeptId, setActiveDeptId] = useState("");
  const [deptWorkspace, setDeptWorkspace] = useState(null);
  const [deptProjects, setDeptProjects] = useState([]);
  const [deptForm, setDeptForm] = useState({ branch_id: "", name: "", description: "" });
  const [assignDeptForm, setAssignDeptForm] = useState({
    member_id: "",
    department_id: "",
    role: "member",
    is_primary: true,
  });
  const [projectForm, setProjectForm] = useState({
    title: "",
    description: "",
    target_amount: "",
    currency: "GHS",
  });
  const [projectContribForm, setProjectContribForm] = useState({
    project_id: "",
    member_id: "",
    amount: "",
    payment_method: "cash",
    notes: "",
  });
  const [deptMsg, setDeptMsg] = useState("");
  const [deptError, setDeptError] = useState("");

  // Self member portal state
  const [myMemberProfile, setMyMemberProfile] = useState(null);
  const [myMemberDepts, setMyMemberDepts] = useState([]);
  const [myContributions, setMyContributions] = useState([]);
  const [myEditForm, setMyEditForm] = useState({ phone: "", email: "", address: "" });
  const [myProfileMsg, setMyProfileMsg] = useState("");

  // Contributions, categories, events, attendance, welfare, announcements, branches & roles
  const [contributions, setContributions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [events, setEvents] = useState([]);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [welfareReports, setWelfareReports] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [reportType, setReportType] = useState("monthly");
  const [reportData, setReportData] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [qrCheckInPayload, setQrCheckInPayload] = useState("");
  const [qrCheckInEventId, setQrCheckInEventId] = useState("");
  const [statusBanner, setStatusBanner] = useState("");

  const isLoadingWorkspaceRef = useRef(false);
  const loadedTokenRef = useRef("");
  const profileRef = useRef(null);
  const myMemberDeptsRef = useRef([]);
  const filterStateRef = useRef({
    memberBranchFilter: "",
    memberStatusFilter: "",
    memberSearch: "",
  });

  useEffect(() => {
    profileRef.current = profile;
    if (profile?.must_change_password) {
      setChangePasswordOpen(true);
    }
  }, [profile]);

  useEffect(() => {
    myMemberDeptsRef.current = myMemberDepts;
  }, [myMemberDepts]);

  useEffect(() => {
    filterStateRef.current = {
      memberBranchFilter,
      memberStatusFilter,
      memberSearch,
    };
  }, [memberBranchFilter, memberStatusFilter, memberSearch]);

  const roleName = useMemo(
    () => (profile?.role_name || profile?.role?.name || "").toLowerCase(),
    [profile]
  );

  const permissionsSet = useMemo(() => {
    const raw = profile?.permissions || profile?.role?.permissions || [];
    if (Array.isArray(raw)) {
      return new Set(
        raw.map((p) => (typeof p === "string" ? p : p?.key || p?.name)).filter(Boolean)
      );
    }
    return new Set();
  }, [profile]);

  const hasPermission = useCallback(
    (perm) => {
      if (!profile) return false;
      if (roleName === "super_admin" || roleName === "church_admin" || profile.is_superuser) {
        return true;
      }
      return permissionsSet.has(perm);
    },
    [profile, roleName, permissionsSet]
  );

  const apiFetch = useCallback(
    async (path, options = {}, retryAuth = true) => {
      const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      };
      if (accessToken) {
        headers.Authorization = `Bearer ${accessToken}`;
      }

      const res = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
      });

      if (res.status === 401 && retryAuth && refreshToken && !path.startsWith("/api/auth/")) {
        try {
          const refreshRes = await fetch(`${API_BASE}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refresh_token: refreshToken }),
          });
          if (refreshRes.ok) {
            const refreshed = await refreshRes.json();
            const nextAccess = refreshed.access_token || "";
            const nextRefresh = refreshed.refresh_token || refreshToken;
            setAccessToken(nextAccess);
            setRefreshToken(nextRefresh);
            setStoredTokens(nextAccess, nextRefresh);

            const retryHeaders = {
              ...headers,
              Authorization: `Bearer ${nextAccess}`,
            };
            const retryResponse = await fetch(`${API_BASE}${path}`, {
              ...options,
              headers: retryHeaders,
            });
            if (retryResponse.status === 204) return null;
            const retryData = await retryResponse.json().catch(() => ({}));
            if (!retryResponse.ok) {
              throw new Error(retryData.detail || `Request failed (${retryResponse.status})`);
            }
            return retryData;
          }
        } catch {
          // Fall through to normal 401 handling
        }
      }

      if (res.status === 204) return null;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Request failed (${res.status})`);
      }
      return data;
    },
    [accessToken, refreshToken]
  );

  const branchMap = useMemo(() => {
    const map = {};
    for (const b of branches) {
      map[String(b.id)] = b;
    }
    return map;
  }, [branches]);

  const getBranchCurrency = useCallback(
    (branchId) => {
      if (branchId && branchMap[String(branchId)]?.currency) {
        return branchMap[String(branchId)].currency;
      }
      if (church?.currency) return church.currency;
      const firstBranch = branches[0];
      return firstBranch?.currency || "GHS";
    },
    [branchMap, church, branches]
  );

  const isAnyDeptLeader = useMemo(() => {
    if (!profile) return false;
    const currentUserId = String(profile.id || "");
    const currentMemberId = String(myMemberProfile?.id || "");
    for (const list of Object.values(memberDeptMap)) {
      if (!Array.isArray(list)) continue;
      const match = list.find((item) => {
        const deptRole = String(item.role || item.member_role || "").toLowerCase();
        if (!["hod", "assistant_hod"].includes(deptRole)) return false;
        const itemUserId = String(item.user_id || "");
        const itemMemberId = String(item.member_id || item.id || "");
        return (
          (currentUserId && itemUserId === currentUserId) ||
          (currentMemberId && itemMemberId === currentMemberId)
        );
      });
      if (match) return true;
    }
    for (const d of myMemberDepts) {
      const deptRole = String(d.role || d.member_role || "").toLowerCase();
      if (["hod", "assistant_hod"].includes(deptRole)) return true;
    }
    return false;
  }, [profile, myMemberProfile, memberDeptMap, myMemberDepts]);

  const isGlobalAdmin =
    roleName === "super_admin" || roleName === "church_admin" || Boolean(profile?.is_superuser);
  const isBranchAdmin = roleName === "branch_admin";

  const canViewMembersNav =
    hasPermission("members.view") || isGlobalAdmin || isBranchAdmin || isAnyDeptLeader;
  const canWriteMembers =
    hasPermission("members.write") || isGlobalAdmin || isBranchAdmin;

  const hasAssignedDepartments =
    (Array.isArray(departments) && departments.length > 0) ||
    (Array.isArray(myMemberDepts) && myMemberDepts.length > 0);

  const canViewDepartmentsNav =
    hasPermission("departments.view") ||
    Boolean(isAnyDeptLeader) ||
    hasAssignedDepartments;

  const canManageDepartments =
    hasPermission("departments.write") || isGlobalAdmin || isBranchAdmin;
  const canAssignDeptRoles = canManageDepartments || isAnyDeptLeader;

  const loadSelfMemberContext = useCallback(async () => {
    if (!accessToken) return [];
    let rawDepts = [];
    try {
      const res = await apiFetch("/api/me/member");
      const resolvedMember =
        res?.member ?? (res && (res.first_name || res.id) ? res : null);
      setMyMemberProfile(resolvedMember);

      rawDepts = Array.isArray(res?.departments)
        ? res.departments
        : Array.isArray(resolvedMember?.departments)
        ? resolvedMember.departments
        : [];
      setMyMemberDepts(rawDepts);
      myMemberDeptsRef.current = rawDepts;

      if (resolvedMember) {
        setMyEditForm({
          phone: resolvedMember.phone || "",
          email: resolvedMember.email || "",
          address: resolvedMember.address || "",
        });
      }
    } catch {
      setMyMemberProfile(null);
      setMyMemberDepts([]);
      myMemberDeptsRef.current = [];
    }

    try {
      const myContrib = await apiFetch("/api/me/contributions");
      setMyContributions(Array.isArray(myContrib) ? myContrib : []);
    } catch {
      setMyContributions([]);
    }

    return rawDepts;
  }, [accessToken, apiFetch]);

  const loadDepartmentsAndMembers = useCallback(
    async (explicitMemberDepts) => {
      if (!accessToken) return;
      const sourceMemberDepts = Array.isArray(explicitMemberDepts)
        ? explicitMemberDepts
        : myMemberDeptsRef.current || [];

      let deptList = [];
      try {
        const res = await apiFetch("/api/departments");
        deptList = Array.isArray(res) ? res : [];
      } catch {
        deptList = [];
      }

      const mergedById = new Map();
      for (const d of deptList) {
        const id = String(d.id || d.department_id || "");
        if (id) mergedById.set(id, { ...d, id });
      }
      for (const d of sourceMemberDepts) {
        const id = String(d.department_id || d.id || "");
        if (id && !mergedById.has(id)) {
          mergedById.set(id, {
            id,
            name: d.department_name || d.name || "Department",
            branch_id: d.branch_id || "",
            description: d.description || "",
            role: d.role || "member",
          });
        }
      }
      const finalDepts = Array.from(mergedById.values());
      setDepartments(finalDepts);

      const currentProfile = profileRef.current;
      const curRole = String(
        currentProfile?.role_name || currentProfile?.role?.name || ""
      ).toLowerCase();
      const curAdmin =
        curRole === "super_admin" ||
        curRole === "church_admin" ||
        Boolean(currentProfile?.is_superuser) ||
        curRole === "branch_admin";

      const {
        memberBranchFilter: brFilter,
        memberStatusFilter: stFilter,
        memberSearch: qSearch,
      } = filterStateRef.current;

      if (curAdmin) {
        try {
          const params = new URLSearchParams();
          if (brFilter) params.set("branch_id", brFilter);
          if (stFilter) params.set("membership_status", stFilter);
          if (qSearch.trim()) params.set("q", qSearch.trim());
          const qs = params.toString() ? `?${params.toString()}` : "";
          const mRes = await apiFetch(`/api/members${qs}`);
          setMembers(Array.isArray(mRes) ? mRes : []);
        } catch {
          setMembers([]);
        }
      }

      const nextMap = {};
      await Promise.all(
        finalDepts.map(async (dept) => {
          try {
            const dMembers = await apiFetch(`/api/departments/${dept.id}/members`);
            if (Array.isArray(dMembers)) {
              nextMap[String(dept.id)] = dMembers;
            }
          } catch {
            // Ignore if endpoint is not accessible for non-leader member
          }
        })
      );
      setMemberDeptMap(nextMap);
    },
    [accessToken, apiFetch]
  );

  const loadDepartmentWorkspace = useCallback(
    async (deptId) => {
      if (!accessToken || !deptId) {
        setDeptWorkspace(null);
        setDeptProjects([]);
        return;
      }
      setDeptError("");
      try {
        const [ws, membersList] = await Promise.all([
          apiFetch(`/api/departments/${deptId}/workspace`).catch(() => null),
          apiFetch(`/api/departments/${deptId}/members`).catch(() => []),
        ]);
        setDeptWorkspace(ws);
        if (Array.isArray(membersList)) {
          setMemberDeptMap((prev) => ({ ...prev, [String(deptId)]: membersList }));
        }
      } catch (err) {
        setDeptError(err.message || "Failed to load department workspace");
      }

      try {
        const projRes = await apiFetch(`/api/departments/${deptId}/projects`);
        setDeptProjects(Array.isArray(projRes) ? projRes : []);
      } catch {
        try {
          const altProjRes = await apiFetch(
            `/api/department-finance/projects?department_id=${deptId}`
          );
          setDeptProjects(Array.isArray(altProjRes) ? altProjRes : []);
        } catch {
          setDeptProjects([]);
        }
      }
    },
    [accessToken, apiFetch]
  );

  const loadCoreWorkspace = useCallback(
    async (forceReload = false) => {
      if (!accessToken) return;
      if (isLoadingWorkspaceRef.current) return;
      if (!forceReload && loadedTokenRef.current === accessToken && profileRef.current) {
        return;
      }

      isLoadingWorkspaceRef.current = true;
      if (!profileRef.current) {
        setAuthLoading(true);
      }

      try {
        const me = await apiFetch("/api/auth/me");
        setProfile(me);
        profileRef.current = me;
        loadedTokenRef.current = accessToken;

        const [churchRes, branchRes] = await Promise.all([
          apiFetch("/api/church").catch(() => null),
          apiFetch("/api/branches").catch(() => []),
        ]);
        if (churchRes) setChurch(churchRes);
        if (Array.isArray(branchRes)) setBranches(branchRes);

        const loadedMemberDepts = await loadSelfMemberContext();
        await loadDepartmentsAndMembers(loadedMemberDepts);

        const meRole = String(me?.role_name || me?.role?.name || "").toLowerCase();
        const meAdmin =
          meRole === "super_admin" ||
          meRole === "church_admin" ||
          Boolean(me?.is_superuser) ||
          meRole === "branch_admin";

        if (meAdmin) {
          const [contribRes, catRes, summaryRes] = await Promise.all([
            apiFetch("/api/contributions").catch(() => []),
            apiFetch("/api/contribution-categories").catch(() => []),
            apiFetch("/api/reports/daily").catch(() => null),
          ]);
          setContributions(Array.isArray(contribRes) ? contribRes : []);
          setCategories(Array.isArray(catRes) ? catRes : []);
          if (summaryRes) setDashboardSummary(summaryRes);
        }

        const [annRes, evRes, welRes] = await Promise.all([
          apiFetch("/api/announcements").catch(() => []),
          apiFetch("/api/events").catch(() => []),
          apiFetch("/api/welfare/reports").catch(() => []),
        ]);
        setAnnouncements(Array.isArray(annRes) ? annRes : []);
        setEvents(Array.isArray(evRes) ? evRes : []);
        setWelfareReports(Array.isArray(welRes) ? welRes : []);

        if (meRole === "super_admin" || meRole === "church_admin" || Boolean(me?.is_superuser)) {
          const [rolesRes, usersRes, auditRes] = await Promise.all([
            apiFetch("/api/roles").catch(() => []),
            apiFetch("/api/users").catch(() => []),
            apiFetch("/api/audit-logs").catch(() => []),
          ]);
          setRoles(Array.isArray(rolesRes) ? rolesRes : []);
          setUsers(Array.isArray(usersRes) ? usersRes : []);
          setAuditLogs(Array.isArray(auditRes) ? auditRes : []);
        }
      } catch {
        setProfile(null);
        profileRef.current = null;
      } finally {
        isLoadingWorkspaceRef.current = false;
        setAuthLoading(false);
      }
    },
    [accessToken, apiFetch, loadSelfMemberContext, loadDepartmentsAndMembers]
  );

  useEffect(() => {
    if (accessToken) {
      loadCoreWorkspace(false);
    } else {
      loadedTokenRef.current = "";
      setProfile(null);
      profileRef.current = null;
      setAuthLoading(false);
    }
  }, [accessToken, loadCoreWorkspace]);

  useEffect(() => {
    if (activeDeptId) {
      loadDepartmentWorkspace(activeDeptId);
    } else {
      setDeptWorkspace(null);
      setDeptProjects([]);
    }
  }, [activeDeptId, loadDepartmentWorkspace]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthInfo("");
    setAuthSubmitting(true);
    try {
      const payload = {
        password: loginPassword,
      };
      if (loginIdentifier.includes("@")) {
        payload.email = loginIdentifier.trim();
        payload.identifier = loginIdentifier.trim();
      } else {
        payload.phone = loginIdentifier.trim();
        payload.identifier = loginIdentifier.trim();
      }

      const data = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      const nextAccess = data.access_token || "";
      const nextRefresh = data.refresh_token || "";
      loadedTokenRef.current = "";
      setProfile(null);
      profileRef.current = null;
      setAccessToken(nextAccess);
      setRefreshToken(nextRefresh);
      setStoredTokens(nextAccess, nextRefresh);
      setLoginPassword("");
      setActiveTab("dashboard");
    } catch (err) {
      setAuthError(err.message || "Sign in failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setChangePasswordError("");
    setChangePasswordMsg("");
    if (changeNewPasswordInput.length < 8) {
      setChangePasswordError("New password must be at least 8 characters.");
      return;
    }
    if (changeNewPasswordInput !== changeConfirmPasswordInput) {
      setChangePasswordError("New passwords do not match.");
      return;
    }
    setChangePasswordSubmitting(true);
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPasswordInput,
          new_password: changeNewPasswordInput,
        }),
      });
      setCurrentPasswordInput("");
      setChangeNewPasswordInput("");
      setChangeConfirmPasswordInput("");
      setChangePasswordMsg("Password changed successfully.");
      setProfile((prev) => (prev ? { ...prev, must_change_password: false } : prev));
      setTimeout(() => {
        setChangePasswordOpen(false);
        setChangePasswordMsg("");
      }, 900);
    } catch (err) {
      setChangePasswordError(err.message || "Unable to change password.");
    } finally {
      setChangePasswordSubmitting(false);
    }
  };

  const handleChurchSignup = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthInfo("");
    setAuthSubmitting(true);
    try {
      const data = await apiFetch("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          ...churchSignupForm,
          admin_email: churchSignupForm.admin_email.trim() || null,
          admin_phone: churchSignupForm.admin_phone.trim() || null,
        }),
      });
      if (data.access_token) {
        loadedTokenRef.current = "";
        setAccessToken(data.access_token);
        setRefreshToken(data.refresh_token || "");
        setStoredTokens(data.access_token, data.refresh_token || "");
        setActiveTab("dashboard");
      } else {
        setAuthInfo("Church account created. You can now sign in.");
        setAuthMode("login");
      }
    } catch (err) {
      setAuthError(err.message || "Church registration failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleMemberSelfSignup = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthInfo("");
    setMemberSignupResult(null);
    setAuthSubmitting(true);
    try {
      const body = {
        church_id: memberSignupForm.church_id.trim(),
        branch_id: memberSignupForm.branch_id.trim() || null,
        first_name: memberSignupForm.first_name.trim(),
        last_name: memberSignupForm.last_name.trim(),
        phone: memberSignupForm.phone.trim(),
        email: memberSignupForm.email.trim() || null,
        gender: memberSignupForm.gender.trim() || null,
        date_of_birth: memberSignupForm.date_of_birth || null,
        address: memberSignupForm.address.trim() || null,
      };
      const res = await apiFetch("/api/auth/member-signup", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setMemberSignupResult(res);
      if (res?.invite_url) {
        const urlObj = new URL(res.invite_url);
        const tok = urlObj.searchParams.get("token");
        if (tok) setInviteTokenInput(tok);
      }
      setAuthInfo(
        res?.message ||
          "Member registration complete. Use your invite link to set your password and open your portal."
      );
    } catch (err) {
      setAuthError(err.message || "Member self-signup failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleAcceptInvite = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthInfo("");
    if (newPasswordInput !== confirmPasswordInput) {
      setAuthError("Passwords do not match");
      return;
    }
    setAuthSubmitting(true);
    try {
      const data = await apiFetch("/api/auth/accept-invite", {
        method: "POST",
        body: JSON.stringify({
          token: inviteTokenInput.trim(),
          new_password: newPasswordInput,
        }),
      });
      setNewPasswordInput("");
      setConfirmPasswordInput("");
      if (data?.access_token) {
        loadedTokenRef.current = "";
        setAccessToken(data.access_token);
        setRefreshToken(data.refresh_token || "");
        setStoredTokens(data.access_token, data.refresh_token || "");
        setActiveTab("my_profile");
      } else {
        setAuthInfo("Password set successfully. Please sign in with your credentials.");
        setAuthMode("login");
      }
    } catch (err) {
      setAuthError(err.message || "Could not set password from invite token");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthInfo("");
    setAuthSubmitting(true);
    try {
      await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ identifier: forgotIdentifier.trim() }),
      });
      setAuthInfo(
        "If an account matches that email or phone, password reset instructions have been sent."
      );
    } catch (err) {
      setAuthError(err.message || "Unable to process password reset request");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    } finally {
      loadedTokenRef.current = "";
      isLoadingWorkspaceRef.current = false;
      setAccessToken("");
      setRefreshToken("");
      setStoredTokens("", "");
      setProfile(null);
      profileRef.current = null;
      setMyMemberProfile(null);
      setMyMemberDepts([]);
      myMemberDeptsRef.current = [];
      setDepartments([]);
      setMembers([]);
      setDrawerOpen(false);
      setChangePasswordOpen(false);
      setAuthMode("login");
    }
  };

  const handleSaveMember = async (e) => {
    e.preventDefault();
    setMemberMsg("");
    setMemberError("");
    setLastCreatedInviteUrl("");
    try {
      const payload = {
        branch_id: memberForm.branch_id || branches[0]?.id,
        user_id: memberForm.user_id || null,
        first_name: memberForm.first_name.trim(),
        last_name: memberForm.last_name.trim(),
        phone: memberForm.phone.trim(),
        email: memberForm.email.trim() || null,
        gender: memberForm.gender.trim() || null,
        date_of_birth: memberForm.date_of_birth || null,
        address: memberForm.address.trim() || null,
        membership_status: memberForm.membership_status || "active",
      };

      if (editingMemberId) {
        const updated = await apiFetch(`/api/members/${editingMemberId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        setMemberMsg("Member details updated.");
        setSelectedMember(updated);
      } else {
        const created = await apiFetch("/api/members", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        setMemberMsg("Member created and portal invite dispatched.");
        if (created?.invite_url) {
          setLastCreatedInviteUrl(created.invite_url);
        }
        setSelectedMember(created);
      }

      setEditingMemberId("");
      setMemberForm({
        branch_id: branches[0]?.id || "",
        user_id: "",
        first_name: "",
        last_name: "",
        phone: "",
        email: "",
        gender: "",
        date_of_birth: "",
        address: "",
        membership_status: "active",
      });
      await loadDepartmentsAndMembers();
    } catch (err) {
      setMemberError(err.message || "Failed to save member");
    }
  };

  const handleCreateDepartment = async (e) => {
    e.preventDefault();
    setDeptMsg("");
    setDeptError("");
    try {
      const created = await apiFetch("/api/departments", {
        method: "POST",
        body: JSON.stringify({
          branch_id: deptForm.branch_id || branches[0]?.id,
          name: deptForm.name.trim(),
          description: deptForm.description.trim() || null,
        }),
      });
      setDeptForm({ branch_id: branches[0]?.id || "", name: "", description: "" });
      setDeptMsg(`Department "${created.name}" created.`);
      await loadDepartmentsAndMembers();
    } catch (err) {
      setDeptError(err.message || "Failed to create department");
    }
  };

  const handleAssignMemberDepartment = async (e) => {
    e.preventDefault();
    setDeptMsg("");
    setDeptError("");
    const targetDeptId = assignDeptForm.department_id || activeDeptId;
    const targetMemberId = assignDeptForm.member_id;
    if (!targetDeptId || !targetMemberId) {
      setDeptError("Select both a department and a member.");
      return;
    }
    try {
      await apiFetch(`/api/members/${targetMemberId}/departments`, {
        method: "POST",
        body: JSON.stringify({
          department_id: targetDeptId,
          role: assignDeptForm.role || "member",
          is_primary: Boolean(assignDeptForm.is_primary),
        }),
      });
      setDeptMsg(`Member assigned to department with role "${assignDeptForm.role}".`);
      await loadDepartmentsAndMembers();
      if (activeDeptId === targetDeptId) {
        await loadDepartmentWorkspace(targetDeptId);
      }
    } catch (err) {
      setDeptError(err.message || "Failed to assign member to department");
    }
  };

  const handleCreateDeptProject = async (e) => {
    e.preventDefault();
    setDeptMsg("");
    setDeptError("");
    if (!activeDeptId) return;
    const activeDeptObj = departments.find((d) => String(d.id) === String(activeDeptId));
    const currency =
      projectForm.currency || getBranchCurrency(activeDeptObj?.branch_id || "");
    try {
      await apiFetch(`/api/departments/${activeDeptId}/projects`, {
        method: "POST",
        body: JSON.stringify({
          title: projectForm.title.trim(),
          description: projectForm.description.trim() || null,
          target_amount: Number(projectForm.target_amount || 0),
          currency,
        }),
      });
      setProjectForm({
        title: "",
        description: "",
        target_amount: "",
        currency,
      });
      setDeptMsg("Department project created.");
      await loadDepartmentWorkspace(activeDeptId);
    } catch (err) {
      setDeptError(err.message || "Failed to create department project");
    }
  };

  const handleRecordProjectContribution = async (e) => {
    e.preventDefault();
    setDeptMsg("");
    setDeptError("");
    if (!activeDeptId || !projectContribForm.project_id) return;
    try {
      await apiFetch(
        `/api/departments/${activeDeptId}/projects/${projectContribForm.project_id}/contributions`,
        {
          method: "POST",
          body: JSON.stringify({
            member_id: projectContribForm.member_id || null,
            amount: Number(projectContribForm.amount || 0),
            payment_method: projectContribForm.payment_method || "cash",
            notes: projectContribForm.notes.trim() || null,
          }),
        }
      );
      setProjectContribForm((prev) => ({ ...prev, amount: "", notes: "" }));
      setDeptMsg("Department project contribution recorded.");
      await loadDepartmentWorkspace(activeDeptId);
    } catch (err) {
      setDeptError(err.message || "Failed to record project contribution");
    }
  };

  const handleCopyMemberSignupLink = () => {
    if (!church?.id) return;
    const url = new URL(window.location.origin);
    url.searchParams.set("join_church", String(church.id));
    const selectedBranch =
      memberBranchFilter || dashboardBranchId || branches[0]?.id || "";
    if (selectedBranch) {
      url.searchParams.set("join_branch", String(selectedBranch));
    }
    navigator.clipboard?.writeText(url.toString()).catch(() => {});
    setCopiedSignupLink(true);
    setTimeout(() => setCopiedSignupLink(false), 2500);
  };

  const handleUpdateMyProfile = async (e) => {
    e.preventDefault();
    setMyProfileMsg("");
    try {
      await apiFetch("/api/me/member", {
        method: "PATCH",
        body: JSON.stringify({
          phone: myEditForm.phone.trim() || null,
          email: myEditForm.email.trim() || null,
          address: myEditForm.address.trim() || null,
        }),
      });
      setMyProfileMsg("Profile contact details updated.");
      await loadSelfMemberContext();
    } catch (err) {
      setMyProfileMsg(err.message || "Unable to update profile");
    }
  };

  const handleQrCheckInSubmit = useCallback(
    async (rawPayload) => {
      const payloadToSend = (rawPayload || qrCheckInPayload || "").trim();
      if (!payloadToSend) return;
      setStatusBanner("");
      try {
        await apiFetch("/api/attendance/qr-check-in", {
          method: "POST",
          body: JSON.stringify({
            qr_payload: payloadToSend,
            event_id: qrCheckInEventId || events[0]?.id || null,
          }),
        });
        setQrCheckInPayload("");
        setStatusBanner(`Checked in QR pass: ${payloadToSend}`);
        if (qrCheckInEventId || events[0]?.id) {
          const evId = qrCheckInEventId || events[0]?.id;
          const rows = await apiFetch(`/api/events/${evId}/attendance`).catch(() => []);
          setAttendanceRecords(Array.isArray(rows) ? rows : []);
        }
      } catch (err) {
        setStatusBanner(err.message || "QR check-in failed");
      }
    },
    [apiFetch, qrCheckInPayload, qrCheckInEventId, events]
  );

  const loadPeriodReport = async (nextType = reportType) => {
    setReportType(nextType);
    try {
      const qs = dashboardBranchId
        ? `?branch_id=${encodeURIComponent(dashboardBranchId)}`
        : "";
      const data = await apiFetch(`/api/reports/${nextType}${qs}`);
      setReportData(data);
    } catch (err) {
      setStatusBanner(err.message || "Failed to load report");
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f5faf7] text-emerald-950 flex items-center justify-center p-6">
        <div className="bg-white border border-emerald-200 rounded-2xl px-6 py-5 shadow-sm text-sm font-medium">
          Loading The VineYard workspace...
        </div>
      </div>
    );
  }

  if (!profile) {
    const activeBgUrl = AUTH_BG_IMAGES[bgIndex] || AUTH_BG_IMAGES[0];

    return (
      <div
        className="min-h-screen bg-emerald-950 text-emerald-950 flex items-center justify-center p-4 bg-cover bg-center relative"
        style={{ backgroundImage: `url('${activeBgUrl}')` }}
      >
        <img
          src={activeBgUrl}
          alt=""
          aria-hidden="true"
          onError={() => {
            if (bgIndex + 1 < AUTH_BG_IMAGES.length) {
              setBgIndex((idx) => idx + 1);
            }
          }}
          className="hidden"
        />
        {/* 45% opacity overlay over background image for all sign-in / sign-up / auth visitors */}
        <div className="absolute inset-0 bg-emerald-950/45" />

        <div className="relative z-10 w-full max-w-lg bg-white/95 backdrop-blur-sm border border-emerald-200 rounded-2xl shadow-xl p-6 space-y-5">
          <div className="text-center space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-emerald-950">The VineYard</h1>
            <p className="text-sm text-emerald-700">Church Management &amp; Operations Platform</p>
          </div>

          {authError && (
            <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded-lg px-3.5 py-2.5">
              {authError}
            </div>
          )}
          {authInfo && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm rounded-lg px-3.5 py-2.5">
              {authInfo}
            </div>
          )}

          {authMode === "login" && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-emerald-800 mb-1">
                  Email or Phone
                </label>
                <input
                  type="text"
                  required
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="admin@vineyard.local or +233..."
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-emerald-800 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm disabled:opacity-60 cursor-pointer"
              >
                {authSubmitting ? "Signing In..." : "Sign In"}
              </button>
              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthError("");
                    setAuthInfo("");
                    setAuthMode("forgot_password");
                  }}
                  className="text-emerald-700 hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthError("");
                    setAuthInfo("");
                    setAuthMode("church_signup");
                  }}
                  className="text-emerald-800 font-semibold hover:underline cursor-pointer"
                >
                  Register a Church Account
                </button>
              </div>
            </form>
          )}

          {authMode === "church_signup" && (
            <form onSubmit={handleChurchSignup} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">
                    Church Name
                  </label>
                  <input
                    type="text"
                    required
                    value={churchSignupForm.church_name}
                    onChange={(e) =>
                      setChurchSignupForm((p) => ({ ...p, church_name: e.target.value }))
                    }
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">
                    Default Currency
                  </label>
                  <input
                    type="text"
                    value={churchSignupForm.currency}
                    onChange={(e) =>
                      setChurchSignupForm((p) => ({ ...p, currency: e.target.value }))
                    }
                    placeholder="GHS"
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">
                  Main Branch Name
                </label>
                <input
                  type="text"
                  required
                  value={churchSignupForm.main_branch_name}
                  onChange={(e) =>
                    setChurchSignupForm((p) => ({ ...p, main_branch_name: e.target.value }))
                  }
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">
                  Admin Full Name
                </label>
                <input
                  type="text"
                  required
                  value={churchSignupForm.admin_full_name}
                  onChange={(e) =>
                    setChurchSignupForm((p) => ({ ...p, admin_full_name: e.target.value }))
                  }
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">
                    Admin Email
                  </label>
                  <input
                    type="email"
                    value={churchSignupForm.admin_email}
                    onChange={(e) =>
                      setChurchSignupForm((p) => ({ ...p, admin_email: e.target.value }))
                    }
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">
                    Admin Phone
                  </label>
                  <input
                    type="text"
                    value={churchSignupForm.admin_phone}
                    onChange={(e) =>
                      setChurchSignupForm((p) => ({ ...p, admin_phone: e.target.value }))
                    }
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={churchSignupForm.password}
                  onChange={(e) =>
                    setChurchSignupForm((p) => ({ ...p, password: e.target.value }))
                  }
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm cursor-pointer"
              >
                {authSubmitting ? "Creating Account..." : "Create Church Account"}
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className="w-full text-xs text-emerald-700 hover:underline pt-1 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {authMode === "member_signup" && (
            <form onSubmit={handleMemberSelfSignup} className="space-y-3">
              <div className="text-sm font-semibold text-emerald-950">Member Self-Registration</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">
                    First Name
                  </label>
                  <input
                    type="text"
                    required
                    value={memberSignupForm.first_name}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, first_name: e.target.value }))
                    }
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">
                    Last Name
                  </label>
                  <input
                    type="text"
                    required
                    value={memberSignupForm.last_name}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, last_name: e.target.value }))
                    }
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">Phone</label>
                  <input
                    type="text"
                    required
                    value={memberSignupForm.phone}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, phone: e.target.value }))
                    }
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">Email</label>
                  <input
                    type="email"
                    value={memberSignupForm.email}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, email: e.target.value }))
                    }
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">Gender</label>
                  <select
                    value={memberSignupForm.gender}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, gender: e.target.value }))
                    }
                    className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Select</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-900 mb-1">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    value={memberSignupForm.date_of_birth}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, date_of_birth: e.target.value }))
                    }
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">Address</label>
                <input
                  type="text"
                  value={memberSignupForm.address}
                  onChange={(e) =>
                    setMemberSignupForm((p) => ({ ...p, address: e.target.value }))
                  }
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm cursor-pointer"
              >
                {authSubmitting ? "Submitting..." : "Complete Member Registration"}
              </button>

              {memberSignupResult?.invite_url && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 space-y-2 text-xs">
                  <div className="font-semibold text-emerald-950">Set Your Portal Password:</div>
                  <div className="break-all text-emerald-800">{memberSignupResult.invite_url}</div>
                  <button
                    type="button"
                    onClick={() => setAuthMode("set_password")}
                    className="px-3 py-1.5 rounded bg-emerald-700 text-white font-medium cursor-pointer"
                  >
                    Continue to Set Password
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className="w-full text-xs text-emerald-700 hover:underline pt-1 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {authMode === "set_password" && (
            <form onSubmit={handleAcceptInvite} className="space-y-3">
              <div className="text-sm font-semibold text-emerald-950">Set Your Password</div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">
                  Invite Token
                </label>
                <input
                  type="text"
                  required
                  value={inviteTokenInput}
                  onChange={(e) => setInviteTokenInput(e.target.value)}
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  required
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm cursor-pointer"
              >
                {authSubmitting ? "Saving Password..." : "Save Password & Enter Portal"}
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className="w-full text-xs text-emerald-700 hover:underline pt-1 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {authMode === "forgot_password" && (
            <form onSubmit={handleForgotPassword} className="space-y-3">
              <div className="text-sm font-semibold text-emerald-950">Reset Password</div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">
                  Email or Phone
                </label>
                <input
                  type="text"
                  required
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm cursor-pointer"
              >
                {authSubmitting ? "Sending..." : "Send Reset Link"}
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("login")}
                className="w-full text-xs text-emerald-700 hover:underline pt-1 cursor-pointer"
              >
                Back to Sign In
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const activeDashboardCurrency = getBranchCurrency(dashboardBranchId);
  const currentBranchObj =
    branches.find((b) => String(b.id) === String(profile.branch_id)) || branches[0] || null;
  const activeDeptObj =
    departments.find((d) => String(d.id) === String(activeDeptId)) || null;
  const currentDeptMembers = activeDeptId
    ? memberDeptMap[String(activeDeptId)] || []
    : [];
  const canManageActiveDept =
    isGlobalAdmin ||
    isBranchAdmin ||
    hasPermission("departments.write") ||
    Boolean(deptWorkspace?.can_manage_department) ||
    currentDeptMembers.some((m) => {
      const r = String(m.role || m.member_role || "").toLowerCase();
      if (!["hod", "assistant_hod"].includes(r)) return false;
      return (
        String(m.user_id || "") === String(profile.id || "") ||
        String(m.member_id || m.id || "") === String(myMemberProfile?.id || "")
      );
    });

  const navItems = [
    { key: "dashboard", label: "Dashboard", show: true },
    { key: "my_profile", label: "My Profile & QR Pass", show: true },
    { key: "departments", label: "Departments", show: canViewDepartmentsNav },
    { key: "members", label: "Members", show: canViewMembersNav },
    {
      key: "contributions",
      label: "Contributions",
      show: hasPermission("contributions.view") || isGlobalAdmin || isBranchAdmin,
    },
    {
      key: "events",
      label: "Events & Attendance",
      show: true,
    },
    {
      key: "welfare",
      label: "Welfare",
      show: true,
    },
    {
      key: "announcements",
      label: "Announcements",
      show: true,
    },
    {
      key: "reports",
      label: "Reports & Audits",
      show:
        hasPermission("reports.view") ||
        hasPermission("audit.view") ||
        isGlobalAdmin ||
        isBranchAdmin,
    },
    {
      key: "settings",
      label: "Branches & Settings",
      show: isGlobalAdmin || isBranchAdmin || hasPermission("roles.manage"),
    },
  ].filter((item) => item.show);

  return (
    <div className="min-h-screen bg-[#f5faf7] text-emerald-950 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-emerald-100 px-4 py-3 grid grid-cols-[auto_1fr_auto] items-center gap-3">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open menu"
          className="p-2 rounded-lg border border-emerald-200 text-emerald-900 hover:bg-emerald-50 cursor-pointer"
        >
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <div className="text-center leading-tight">
          <div className="font-bold text-base text-emerald-950">
            {church?.name || "The VineYard"}
          </div>
          <div className="text-xs text-emerald-700">
            {currentBranchObj?.name || "Main Branch"} • {roleName || "member"}
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
        >
          Sign Out
        </button>
      </header>

      {/* Slide-Over Side Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex">
          <div className="fixed inset-0 bg-black/30" onClick={() => setDrawerOpen(false)} />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-white h-full border-r border-emerald-100 p-4 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-emerald-100 pb-3">
                <div>
                  <div className="font-bold text-sm text-emerald-950">
                    {church?.name || "The VineYard"}
                  </div>
                  <div className="text-xs text-emerald-700">Menu</div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="px-2 py-1 text-xs rounded border border-emerald-200 text-emerald-800 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <nav className="space-y-1">
                {navItems.map((item) => {
                  const isActive = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.key);
                        setDrawerOpen(false);
                        if (item.key === "departments" || item.key === "members") {
                          loadDepartmentsAndMembers();
                        } else if (item.key === "my_profile") {
                          loadSelfMemberContext();
                        }
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                        isActive
                          ? "bg-emerald-700 text-white"
                          : "text-emerald-900 hover:bg-emerald-50"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 mt-4 border-t border-emerald-100 space-y-2">
              <div className="px-1">
                <div className="font-bold text-xs text-emerald-950">
                  {profile.full_name || profile.email || "Signed In User"}
                </div>
                <div className="text-[11px] text-emerald-700">{roleName || "member"}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setChangePasswordError("");
                  setChangePasswordMsg("");
                  setDrawerOpen(false);
                  setChangePasswordOpen(true);
                }}
                className="w-full py-2 rounded-lg border border-emerald-200 text-emerald-900 text-xs font-semibold hover:bg-emerald-50 cursor-pointer"
              >
                Change Password
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50 cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Change Password Modal */}
      {changePasswordOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="w-full max-w-md bg-white border border-emerald-200 rounded-2xl shadow-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-emerald-100 pb-2.5">
              <h2 className="text-base font-bold text-emerald-950">Change Password</h2>
              {!profile?.must_change_password && (
                <button
                  type="button"
                  onClick={() => setChangePasswordOpen(false)}
                  className="px-2 py-1 text-xs rounded border border-emerald-200 text-emerald-800 cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>

            {profile?.must_change_password && (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-lg px-3 py-2">
                You must set a new password before continuing.
              </div>
            )}
            {changePasswordError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3 py-2">
                {changePasswordError}
              </div>
            )}
            {changePasswordMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-lg px-3 py-2">
                {changePasswordMsg}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={currentPasswordInput}
                  onChange={(e) => setCurrentPasswordInput(e.target.value)}
                  className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">
                  New Password (min 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={changeNewPasswordInput}
                  onChange={(e) => setChangeNewPasswordInput(e.target.value)}
                  className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-900 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={changeConfirmPasswordInput}
                  onChange={(e) => setChangeConfirmPasswordInput(e.target.value)}
                  className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                {!profile?.must_change_password && (
                  <button
                    type="button"
                    onClick={() => setChangePasswordOpen(false)}
                    className="px-3.5 py-2 rounded-lg border border-emerald-200 text-xs font-semibold text-emerald-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={changePasswordSubmitting}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {changePasswordSubmitting ? "Updating..." : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
        {statusBanner && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-950 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3">
            <span>{statusBanner}</span>
            <button
              type="button"
              onClick={() => setStatusBanner("")}
              className="text-xs font-semibold text-emerald-800 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* DASHBOARD TAB */}
        {activeTab === "dashboard" && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold text-emerald-950">
                  {roleName === "super_admin"
                    ? "Super Admin Command Overview"
                    : roleName === "church_admin"
                    ? "Church Administration Overview"
                    : roleName === "branch_admin"
                    ? "Branch Operations Overview"
                    : roleName === "treasurer"
                    ? "Finance & Contributions Overview"
                    : roleName === "auditor"
                    ? "Audit & Compliance Overview"
                    : "Member Overview"}
                </h1>
                <p className="text-xs text-emerald-700">
                  Welcome back, {profile.full_name || profile.email || "User"}.
                </p>
              </div>

              {branches.length > 0 && (
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-emerald-800">Branch Scope:</label>
                  <select
                    value={dashboardBranchId}
                    onChange={(e) => setDashboardBranchId(e.target.value)}
                    className="rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs font-medium"
                  >
                    <option value="">All Branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.currency || "GHS"})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-emerald-100 rounded-xl p-4">
                <div className="text-xs text-emerald-700">Total Posted Contributions</div>
                <div className="text-xl font-bold text-emerald-950 mt-1">
                  {formatMoney(
                    dashboardSummary?.total_amount ?? dashboardSummary?.posted_total ?? 0,
                    dashboardSummary?.currency || activeDashboardCurrency
                  )}
                </div>
              </div>
              <div className="bg-white border border-emerald-100 rounded-xl p-4">
                <div className="text-xs text-emerald-700">Members</div>
                <div className="text-xl font-bold text-emerald-950 mt-1">{members.length}</div>
              </div>
              <div className="bg-white border border-emerald-100 rounded-xl p-4">
                <div className="text-xs text-emerald-700">Departments</div>
                <div className="text-xl font-bold text-emerald-950 mt-1">
                  {departments.length}
                </div>
              </div>
              <div className="bg-white border border-emerald-100 rounded-xl p-4">
                <div className="text-xs text-emerald-700">Announcements</div>
                <div className="text-xl font-bold text-emerald-950 mt-1">
                  {announcements.length}
                </div>
              </div>
            </div>

            <div className="bg-white border border-emerald-100 rounded-xl p-4 space-y-3">
              <div className="text-sm font-semibold text-emerald-950">Quick Navigation</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("my_profile")}
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  My Profile &amp; QR Pass
                </button>
                {canViewDepartmentsNav && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("departments")}
                    className="px-3 py-1.5 rounded-lg border border-emerald-200 text-emerald-900 text-xs font-semibold hover:bg-emerald-50 cursor-pointer"
                  >
                    Departments
                  </button>
                )}
                {canViewMembersNav && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("members")}
                    className="px-3 py-1.5 rounded-lg border border-emerald-200 text-emerald-900 text-xs font-semibold hover:bg-emerald-50 cursor-pointer"
                  >
                    Members
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {/* MY PROFILE & MEMBER QR PASS TAB */}
        {activeTab === "my_profile" && (
          <section className="space-y-5">
            <div>
              <h1 className="text-xl font-bold text-emerald-950">
                My Profile &amp; Member QR Pass
              </h1>
              <p className="text-xs text-emerald-700">
                View your church membership details, assigned departments, and personal QR check-in
                pass.
              </p>
            </div>

            {!myMemberProfile ? (
              <div className="bg-white border border-emerald-100 rounded-xl p-5 space-y-1">
                <div className="font-semibold text-emerald-950">No linked member record found</div>
                <p className="text-sm text-emerald-700">
                  Signed in as {profile.full_name || "User"} (
                  {profile.email || profile.phone || ""}). Ask your church administrator to link
                  your user account to a member profile if you need a personal QR pass.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 bg-white border border-emerald-100 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 pb-3">
                    <div>
                      <h2 className="text-lg font-bold text-emerald-950">
                        {myMemberProfile.first_name} {myMemberProfile.last_name}
                      </h2>
                      <div className="text-xs text-emerald-700">
                        Branch:{" "}
                        {branchMap[String(myMemberProfile.branch_id)]?.name || "Main Branch"} •
                        Status: {myMemberProfile.membership_status || "active"}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div>
                      <span className="text-xs text-emerald-700 block">Phone</span>
                      <span className="font-medium">{myMemberProfile.phone || "—"}</span>
                    </div>
                    <div>
                      <span className="text-xs text-emerald-700 block">Email</span>
                      <span className="font-medium">{myMemberProfile.email || "—"}</span>
                    </div>
                    <div>
                      <span className="text-xs text-emerald-700 block">Gender / DOB</span>
                      <span className="font-medium">
                        {myMemberProfile.gender || "—"} • {myMemberProfile.date_of_birth || "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-emerald-700 block">Address</span>
                      <span className="font-medium">{myMemberProfile.address || "—"}</span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-emerald-100">
                    <div className="text-xs font-semibold uppercase text-emerald-800 mb-2">
                      Assigned Departments
                    </div>
                    {departments.length > 0 || myMemberDepts.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {(departments.length > 0 ? departments : myMemberDepts).map((d) => {
                          const dId = String(d.id || d.department_id);
                          const dName = d.name || d.department_name || "Department";
                          return (
                            <button
                              key={dId}
                              type="button"
                              onClick={() => {
                                setActiveDeptId(dId);
                                setActiveTab("departments");
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                            >
                              {dName} →
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-emerald-700">No department assigned yet.</div>
                    )}
                  </div>

                  <form
                    onSubmit={handleUpdateMyProfile}
                    className="pt-3 border-t border-emerald-100 space-y-3"
                  >
                    <div className="text-xs font-semibold uppercase text-emerald-800">
                      Update Contact Details
                    </div>
                    {myProfileMsg && (
                      <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                        {myProfileMsg}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        value={myEditForm.phone}
                        onChange={(e) => setMyEditForm((p) => ({ ...p, phone: e.target.value }))}
                        placeholder="Phone"
                        className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm"
                      />
                      <input
                        type="email"
                        value={myEditForm.email}
                        onChange={(e) => setMyEditForm((p) => ({ ...p, email: e.target.value }))}
                        placeholder="Email"
                        className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm"
                      />
                      <input
                        type="text"
                        value={myEditForm.address}
                        onChange={(e) => setMyEditForm((p) => ({ ...p, address: e.target.value }))}
                        placeholder="Address"
                        className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Save Contact Info
                    </button>
                  </form>
                </div>

                <div className="bg-white border border-emerald-100 rounded-xl p-5 flex flex-col items-center justify-center text-center space-y-3">
                  <div className="text-xs font-semibold uppercase text-emerald-800">
                    Personal Event Check-In QR
                  </div>
                  <QRCodeSVG
                    value={
                      myMemberProfile.qr_payload ||
                      `VY-MEM:${myMemberProfile.id}:${myMemberProfile.qr_token || ""}`
                    }
                    size={168}
                  />
                  <code className="text-[11px] bg-emerald-50 text-emerald-950 px-2.5 py-1 rounded break-all">
                    {myMemberProfile.qr_payload ||
                      `VY-MEM:${myMemberProfile.id}:${myMemberProfile.qr_token || ""}`}
                  </code>
                </div>
              </div>
            )}

            <div className="bg-white border border-emerald-100 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-emerald-950">My Contributions &amp; Receipts</h3>
              {myContributions.length === 0 ? (
                <div className="text-xs text-emerald-700">
                  No personal contributions recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-emerald-100 text-xs text-emerald-800">
                        <th className="py-2 pr-4">Date</th>
                        <th className="py-2 pr-4">Category</th>
                        <th className="py-2 pr-4">Amount</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {myContributions.map((c) => (
                        <tr key={c.id} className="border-b border-emerald-50">
                          <td className="py-2 pr-4">
                            {c.contribution_date || c.created_at?.slice(0, 10) || "—"}
                          </td>
                          <td className="py-2 pr-4">{c.category_name || c.category_id || "—"}</td>
                          <td className="py-2 pr-4 font-semibold">
                            {formatMoney(c.amount, c.currency || activeDashboardCurrency)}
                          </td>
                          <td className="py-2">{c.status || "posted"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* DEPARTMENTS & PROJECTS TAB */}
        {activeTab === "departments" && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold text-emerald-950">
                  {activeDeptObj ? `${activeDeptObj.name} — Department View` : "Departments"}
                </h1>
                <p className="text-xs text-emerald-700">
                  {activeDeptObj
                    ? "Department workspace, members & roles, welfare/events, and department projects."
                    : "Select a department to enter its workspace, assign roles like HOD, and manage projects."}
                </p>
              </div>
              {activeDeptObj && (
                <button
                  type="button"
                  onClick={() => setActiveDeptId("")}
                  className="px-3.5 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                >
                  ← All Departments
                </button>
              )}
            </div>

            {deptError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2.5">
                {deptError}
              </div>
            )}
            {deptMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-lg px-3.5 py-2.5">
                {deptMsg}
              </div>
            )}

            {!activeDeptObj ? (
              <div className="space-y-5">
                {canManageDepartments && (
                  <form
                    onSubmit={handleCreateDepartment}
                    className="bg-white border border-emerald-100 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                  >
                    <div>
                      <label className="block text-xs font-medium text-emerald-900 mb-1">
                        Branch
                      </label>
                      <select
                        value={deptForm.branch_id || branches[0]?.id || ""}
                        onChange={(e) => setDeptForm((p) => ({ ...p, branch_id: e.target.value }))}
                        className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                      >
                        {branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-900 mb-1">
                        Department Name
                      </label>
                      <input
                        type="text"
                        required
                        value={deptForm.name}
                        onChange={(e) => setDeptForm((p) => ({ ...p, name: e.target.value }))}
                        placeholder="e.g. Choir, Media, Youth"
                        className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-900 mb-1">
                        Description
                      </label>
                      <input
                        type="text"
                        value={deptForm.description}
                        onChange={(e) =>
                          setDeptForm((p) => ({ ...p, description: e.target.value }))
                        }
                        placeholder="Optional summary"
                        className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      className="py-2 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                    >
                      Create Department
                    </button>
                  </form>
                )}

                {canAssignDeptRoles && (
                  <form
                    onSubmit={handleAssignMemberDepartment}
                    className="bg-white border border-emerald-100 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                  >
                    <div>
                      <label className="block text-xs font-medium text-emerald-900 mb-1">
                        Department
                      </label>
                      <select
                        value={assignDeptForm.department_id || departments[0]?.id || ""}
                        onChange={(e) =>
                          setAssignDeptForm((p) => ({ ...p, department_id: e.target.value }))
                        }
                        className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                      >
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-900 mb-1">
                        Member
                      </label>
                      <select
                        value={assignDeptForm.member_id || members[0]?.id || ""}
                        onChange={(e) =>
                          setAssignDeptForm((p) => ({ ...p, member_id: e.target.value }))
                        }
                        className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                      >
                        {members.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.first_name} {m.last_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-emerald-900 mb-1">
                        Department Role
                      </label>
                      <select
                        value={assignDeptForm.role}
                        onChange={(e) =>
                          setAssignDeptForm((p) => ({ ...p, role: e.target.value }))
                        }
                        className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                      >
                        <option value="member">Member</option>
                        <option value="hod">HOD (Head of Department)</option>
                        <option value="assistant_hod">Assistant HOD</option>
                        <option value="coordinator">Coordinator</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="py-2 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                    >
                      Assign Member &amp; Role
                    </button>
                  </form>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {departments.map((dept) => {
                    const roster = memberDeptMap[String(dept.id)] || [];
                    return (
                      <div
                        key={dept.id}
                        className="bg-white border border-emerald-100 rounded-xl p-4 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="font-bold text-emerald-950">{dept.name}</div>
                          <div className="text-xs text-emerald-700 mt-0.5">
                            {branchMap[String(dept.branch_id)]?.name || "Branch"} • {roster.length}{" "}
                            assigned member(s)
                          </div>
                          {dept.description && (
                            <p className="text-xs text-slate-600 mt-2">{dept.description}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveDeptId(String(dept.id))}
                          className="w-full py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          Enter Department View
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Department Members & HODs */}
                <div className="bg-white border border-emerald-100 rounded-xl p-5 space-y-4">
                  <h2 className="text-base font-bold text-emerald-950">
                    Department Roster &amp; Roles
                  </h2>
                  {currentDeptMembers.length === 0 ? (
                    <div className="text-xs text-emerald-700">
                      No members assigned to this department yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-emerald-100 text-xs text-emerald-800">
                            <th className="py-2 pr-4">Name</th>
                            <th className="py-2 pr-4">Phone</th>
                            <th className="py-2 pr-4">Role</th>
                            <th className="py-2">Primary</th>
                          </tr>
                        </thead>
                        <tbody>
                          {currentDeptMembers.map((m) => (
                            <tr key={m.member_id || m.id} className="border-b border-emerald-50">
                              <td className="py-2 pr-4 font-medium">
                                {m.full_name || `${m.first_name || ""} ${m.last_name || ""}`.trim()}
                              </td>
                              <td className="py-2 pr-4">{m.phone || "—"}</td>
                              <td className="py-2 pr-4 uppercase text-xs font-semibold text-emerald-800">
                                {m.role || m.member_role || "member"}
                              </td>
                              <td className="py-2">{m.is_primary ? "Yes" : "No"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {canManageActiveDept && (
                    <form
                      onSubmit={handleAssignMemberDepartment}
                      className="pt-3 border-t border-emerald-100 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
                    >
                      <div>
                        <label className="block text-xs font-medium text-emerald-900 mb-1">
                          Assign / Update Member Role
                        </label>
                        <select
                          value={assignDeptForm.member_id || members[0]?.id || ""}
                          onChange={(e) =>
                            setAssignDeptForm((p) => ({
                              ...p,
                              department_id: activeDeptObj.id,
                              member_id: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                        >
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.first_name} {m.last_name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-900 mb-1">
                          Role
                        </label>
                        <select
                          value={assignDeptForm.role}
                          onChange={(e) =>
                            setAssignDeptForm((p) => ({ ...p, role: e.target.value }))
                          }
                          className="w-full rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                        >
                          <option value="member">Member</option>
                          <option value="hod">HOD</option>
                          <option value="assistant_hod">Assistant HOD</option>
                          <option value="coordinator">Coordinator</option>
                        </select>
                      </div>
                      <button
                        type="submit"
                        onClick={() =>
                          setAssignDeptForm((p) => ({ ...p, department_id: activeDeptObj.id }))
                        }
                        className="py-2 px-4 rounded-lg bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                      >
                        Save Role
                      </button>
                    </form>
                  )}
                </div>

                {/* Department Projects */}
                <div className="bg-white border border-emerald-100 rounded-xl p-5 space-y-4">
                  <h2 className="text-base font-bold text-emerald-950">Projects</h2>

                  {canManageActiveDept && (
                    <form
                      onSubmit={handleCreateDeptProject}
                      className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end pb-4 border-b border-emerald-100"
                    >
                      <input
                        type="text"
                        required
                        value={projectForm.title}
                        onChange={(e) =>
                          setProjectForm((p) => ({ ...p, title: e.target.value }))
                        }
                        placeholder="Project title"
                        className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                      />
                      <input
                        type="text"
                        value={projectForm.description}
                        onChange={(e) =>
                          setProjectForm((p) => ({ ...p, description: e.target.value }))
                        }
                        placeholder="Description"
                        className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                      />
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={projectForm.target_amount}
                        onChange={(e) =>
                          setProjectForm((p) => ({ ...p, target_amount: e.target.value }))
                        }
                        placeholder="Target amount"
                        className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        className="py-2 px-4 rounded-lg bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                      >
                        Create Project
                      </button>
                    </form>
                  )}

                  {deptProjects.length === 0 ? (
                    <div className="text-xs text-emerald-700">
                      No projects created for this department yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {deptProjects.map((proj) => (
                        <div
                          key={proj.id}
                          className="border border-emerald-100 rounded-xl p-4 space-y-2"
                        >
                          <div className="font-bold text-emerald-950">{proj.title}</div>
                          {proj.description && (
                            <p className="text-xs text-slate-600">{proj.description}</p>
                          )}
                          <div className="text-xs font-semibold text-emerald-800">
                            {formatMoney(
                              proj.collected_amount ?? proj.raised_amount ?? 0,
                              proj.currency || getBranchCurrency(activeDeptObj.branch_id)
                            )}{" "}
                            /{" "}
                            {formatMoney(
                              proj.target_amount || 0,
                              proj.currency || getBranchCurrency(activeDeptObj.branch_id)
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {deptProjects.length > 0 && (
                    <form
                      onSubmit={handleRecordProjectContribution}
                      className="pt-3 border-t border-emerald-100 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                    >
                      <select
                        value={projectContribForm.project_id || deptProjects[0]?.id || ""}
                        onChange={(e) =>
                          setProjectContribForm((p) => ({ ...p, project_id: e.target.value }))
                        }
                        className="rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                      >
                        {deptProjects.map((proj) => (
                          <option key={proj.id} value={proj.id}>
                            {proj.title}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={projectContribForm.amount}
                        onChange={(e) =>
                          setProjectContribForm((p) => ({ ...p, amount: e.target.value }))
                        }
                        placeholder="Contribution amount"
                        className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                      />
                      <input
                        type="text"
                        value={projectContribForm.notes}
                        onChange={(e) =>
                          setProjectContribForm((p) => ({ ...p, notes: e.target.value }))
                        }
                        placeholder="Notes (optional)"
                        className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        className="py-2 px-4 rounded-lg bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                      >
                        Contribute to Project
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* MEMBERS TAB */}
        {activeTab === "members" && (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold text-emerald-950">Members</h1>
                <p className="text-xs text-emerald-700">
                  Member directory, self-registration link, profile details, and QR passes.
                </p>
              </div>
              {church?.id && (
                <button
                  type="button"
                  onClick={handleCopyMemberSignupLink}
                  className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {copiedSignupLink ? "Signup Link Copied!" : "Copy Member Signup Link"}
                </button>
              )}
            </div>

            {memberError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-lg px-3.5 py-2.5">
                {memberError}
              </div>
            )}
            {memberMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-lg px-3.5 py-2.5 space-y-1">
                <div>{memberMsg}</div>
                {lastCreatedInviteUrl && (
                  <div className="break-all font-mono text-[11px]">{lastCreatedInviteUrl}</div>
                )}
              </div>
            )}

            {canWriteMembers && (
              <form
                onSubmit={handleSaveMember}
                className="bg-white border border-emerald-100 rounded-xl p-5 space-y-3"
              >
                <div className="text-sm font-bold text-emerald-950">
                  {editingMemberId ? "Edit Member" : "Add Member"}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={memberForm.first_name}
                    onChange={(e) => setMemberForm((p) => ({ ...p, first_name: e.target.value }))}
                    placeholder="First name"
                    className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={memberForm.last_name}
                    onChange={(e) => setMemberForm((p) => ({ ...p, last_name: e.target.value }))}
                    placeholder="Last name"
                    className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                  />
                  <input
                    type="text"
                    required
                    value={memberForm.phone}
                    onChange={(e) => setMemberForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="Phone (+233...)"
                    className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    type="email"
                    value={memberForm.email}
                    onChange={(e) => setMemberForm((p) => ({ ...p, email: e.target.value }))}
                    placeholder="Email (optional)"
                    className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                  />
                  <select
                    value={memberForm.branch_id || branches[0]?.id || ""}
                    onChange={(e) => setMemberForm((p) => ({ ...p, branch_id: e.target.value }))}
                    className="rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={memberForm.gender}
                    onChange={(e) => setMemberForm((p) => ({ ...p, gender: e.target.value }))}
                    className="rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Gender</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                  <input
                    type="text"
                    value={memberForm.address}
                    onChange={(e) => setMemberForm((p) => ({ ...p, address: e.target.value }))}
                    placeholder="Address"
                    className="rounded-lg border border-emerald-200 px-3 py-2 text-sm"
                  />
                </div>
                {users.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-emerald-900 mb-1">
                      Link User Account (Optional)
                    </label>
                    <select
                      value={memberForm.user_id}
                      onChange={(e) => setMemberForm((p) => ({ ...p, user_id: e.target.value }))}
                      className="w-full sm:w-96 rounded-lg border border-emerald-200 px-3 py-2 text-sm bg-white"
                    >
                      <option value="">Auto-create or leave unlinked</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name || u.email || u.phone} ({u.email || u.phone})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    {editingMemberId ? "Update Member" : "Create Member"}
                  </button>
                  {editingMemberId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMemberId("");
                        setMemberForm({
                          branch_id: branches[0]?.id || "",
                          user_id: "",
                          first_name: "",
                          last_name: "",
                          phone: "",
                          email: "",
                          gender: "",
                          date_of_birth: "",
                          address: "",
                          membership_status: "active",
                        });
                      }}
                      className="px-3 py-2 rounded-lg border border-emerald-200 text-xs font-semibold cursor-pointer"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
              </form>
            )}

            <div className="bg-white border border-emerald-100 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search name, phone, or email..."
                  className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm flex-1 min-w-[200px]"
                />
                <select
                  value={memberBranchFilter}
                  onChange={(e) => setMemberBranchFilter(e.target.value)}
                  className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm bg-white"
                >
                  <option value="">All Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => loadDepartmentsAndMembers()}
                  className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-semibold hover:bg-emerald-50 cursor-pointer"
                >
                  Filter
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-emerald-100 text-xs text-emerald-800">
                      <th className="py-2 pr-4">Name</th>
                      <th className="py-2 pr-4">Phone</th>
                      <th className="py-2 pr-4">Branch</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m) => (
                      <tr key={m.id} className="border-b border-emerald-50">
                        <td className="py-2 pr-4 font-medium whitespace-nowrap">
                          {m.first_name} {m.last_name}
                        </td>
                        <td className="py-2 pr-4 whitespace-nowrap">{m.phone || "—"}</td>
                        <td className="py-2 pr-4 whitespace-nowrap">
                          {branchMap[String(m.branch_id)]?.name || "—"}
                        </td>
                        <td className="py-2 pr-4 whitespace-nowrap">
                          {m.membership_status || "active"}
                        </td>
                        <td className="py-2 whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => setSelectedMember(m)}
                            className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                          >
                            View
                          </button>
                          {canWriteMembers && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMemberId(String(m.id));
                                setMemberForm({
                                  branch_id: m.branch_id || branches[0]?.id || "",
                                  user_id: m.user_id || "",
                                  first_name: m.first_name || "",
                                  last_name: m.last_name || "",
                                  phone: m.phone || "",
                                  email: m.email || "",
                                  gender: m.gender || "",
                                  date_of_birth: m.date_of_birth || "",
                                  address: m.address || "",
                                  membership_status: m.membership_status || "active",
                                });
                              }}
                              className="px-2.5 py-1 rounded bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              Edit
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {selectedMember && (
              <div className="bg-white border border-emerald-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-emerald-100 pb-3">
                  <div>
                    <h3 className="text-base font-bold text-emerald-950">
                      {selectedMember.first_name} {selectedMember.last_name}
                    </h3>
                    <div className="text-xs text-emerald-700">
                      {selectedMember.email || "No email"} • {selectedMember.phone || "No phone"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedMember(null)}
                    className="px-3 py-1 rounded border border-emerald-200 text-xs font-semibold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <QRCodeSVG
                    value={
                      selectedMember.qr_payload ||
                      `VY-MEM:${selectedMember.id}:${selectedMember.qr_token || ""}`
                    }
                    size={132}
                  />
                  <div className="space-y-1 text-xs">
                    <div>
                      <span className="font-semibold">Branch:</span>{" "}
                      {branchMap[String(selectedMember.branch_id)]?.name || "—"}
                    </div>
                    <div>
                      <span className="font-semibold">Address:</span> {selectedMember.address || "—"}
                    </div>
                    <div>
                      <span className="font-semibold">Linked User ID:</span>{" "}
                      {selectedMember.user_id || "None"}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* CONTRIBUTIONS TAB */}
        {activeTab === "contributions" && (
          <section className="bg-white border border-emerald-100 rounded-xl p-5 space-y-3">
            <h1 className="text-lg font-bold text-emerald-950">Contributions</h1>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-emerald-100 text-xs text-emerald-800">
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 pr-4">Contributor</th>
                    <th className="py-2 pr-4">Amount</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {contributions.map((c) => (
                    <tr key={c.id} className="border-b border-emerald-50">
                      <td className="py-2 pr-4">
                        {c.contribution_date || c.created_at?.slice(0, 10) || "—"}
                      </td>
                      <td className="py-2 pr-4">
                        {c.contributor_name || c.member_name || "Church Contribution"}
                      </td>
                      <td className="py-2 pr-4 font-semibold">
                        {formatMoney(c.amount, c.currency || activeDashboardCurrency)}
                      </td>
                      <td className="py-2">{c.status || "posted"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* EVENTS & QR ATTENDANCE TAB */}
        {activeTab === "events" && (
          <section className="bg-white border border-emerald-100 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-lg font-bold text-emerald-950">Events &amp; QR Check-In</h1>
              <button
                type="button"
                onClick={() => setScannerOpen((prev) => !prev)}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                {scannerOpen ? "Close Camera Scanner" : "Open Camera Scanner"}
              </button>
            </div>

            <CameraQrScanner
              active={scannerOpen}
              onScan={(decoded) => {
                setQrCheckInPayload(decoded);
                handleQrCheckInSubmit(decoded);
              }}
            />

            <div className="flex flex-wrap gap-2 items-center">
              <select
                value={qrCheckInEventId || events[0]?.id || ""}
                onChange={(e) => setQrCheckInEventId(e.target.value)}
                className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm bg-white"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title || ev.name || "Event"}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={qrCheckInPayload}
                onChange={(e) => setQrCheckInPayload(e.target.value)}
                placeholder="VY-MEM:<member_id>:<qr_token>"
                className="rounded-lg border border-emerald-200 px-3 py-1.5 text-sm flex-1 min-w-[220px]"
              />
              <button
                type="button"
                onClick={() => handleQrCheckInSubmit()}
                className="px-4 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Check In
              </button>
            </div>

            <div className="space-y-2">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="border border-emerald-100 rounded-lg p-3 flex items-center justify-between text-sm"
                >
                  <div>
                    <div className="font-semibold">{ev.title || ev.name}</div>
                    <div className="text-xs text-emerald-700">{ev.event_date || ""}</div>
                  </div>
                  <span className="text-xs font-mono text-emerald-800">{ev.id}</span>
                </div>
              ))}
              {attendanceRecords.length > 0 && (
                <div className="text-xs text-emerald-800 pt-2">
                  Attendance count for selected event: {attendanceRecords.length}
                </div>
              )}
            </div>
          </section>
        )}

        {/* WELFARE TAB */}
        {activeTab === "welfare" && (
          <section className="bg-white border border-emerald-100 rounded-xl p-5 space-y-3">
            <h1 className="text-lg font-bold text-emerald-950">Welfare Reports</h1>
            {welfareReports.length === 0 ? (
              <div className="text-xs text-emerald-700">No welfare reports recorded.</div>
            ) : (
              welfareReports.map((w) => (
                <div key={w.id} className="border border-emerald-100 rounded-lg p-3 text-sm">
                  <div className="font-semibold">
                    {w.summary || w.category || "Welfare Case"}
                  </div>
                  <div className="text-xs text-emerald-700">
                    Stage: {w.stage || w.status || "open"}
                  </div>
                </div>
              ))
            )}
          </section>
        )}

        {/* ANNOUNCEMENTS TAB */}
        {activeTab === "announcements" && (
          <section className="bg-white border border-emerald-100 rounded-xl p-5 space-y-3">
            <h1 className="text-lg font-bold text-emerald-950">Announcements &amp; Newsletter</h1>
            {announcements.length === 0 ? (
              <div className="text-xs text-emerald-700">No announcements posted yet.</div>
            ) : (
              announcements.map((a) => (
                <div key={a.id} className="border border-emerald-100 rounded-lg p-3 space-y-1">
                  <div className="font-semibold text-sm text-emerald-950">{a.title}</div>
                  <p className="text-xs text-slate-700 whitespace-pre-line">
                    {a.body || a.content}
                  </p>
                </div>
              ))
            )}
          </section>
        )}

        {/* REPORTS & AUDITS TAB */}
        {activeTab === "reports" && (
          <section className="bg-white border border-emerald-100 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg font-bold text-emerald-950">Reports &amp; Audit Logs</h1>
              <div className="flex gap-2">
                {["daily", "weekly", "monthly", "yearly"].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => loadPeriodReport(t)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                      reportType === t
                        ? "bg-emerald-700 text-white"
                        : "border border-emerald-200 text-emerald-900"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            {reportData && (
              <pre className="bg-emerald-50 border border-emerald-100 rounded-lg p-3 text-xs overflow-x-auto">
                {JSON.stringify(reportData, null, 2)}
              </pre>
            )}
            <div className="text-xs text-emerald-800">Audit entries loaded: {auditLogs.length}</div>
          </section>
        )}

        {/* BRANCHES & SETTINGS TAB */}
        {activeTab === "settings" && (
          <section className="bg-white border border-emerald-100 rounded-xl p-5 space-y-4">
            <h1 className="text-lg font-bold text-emerald-950">Branches &amp; Church Settings</h1>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {branches.map((b) => (
                <div key={b.id} className="border border-emerald-100 rounded-xl p-3.5">
                  <div className="font-semibold text-sm text-emerald-950">{b.name}</div>
                  <div className="text-xs text-emerald-700 mt-0.5">
                    Currency: {b.currency || church?.currency || "GHS"}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}