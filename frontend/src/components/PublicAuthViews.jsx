import React, { useEffect, useRef, useState } from "react";
import CameraQrScanner from "./CameraQrScanner";
import PasswordInput from "./PasswordInput";
import PasswordStrengthChecklist from "./PasswordStrengthChecklist";
import { evaluatePasswordPolicy } from "../utils/passwordPolicy";

const LAST_CHURCH_SLUG_KEY = "vineyard_last_church_slug";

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

function normalizeChurchSlug(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function readSavedChurchSlug() {
  try {
    return normalizeChurchSlug(window.localStorage.getItem(LAST_CHURCH_SLUG_KEY) || "");
  } catch {
    return "";
  }
}

function saveChurchSlug(slug) {
  try {
    const normalized = normalizeChurchSlug(slug);
    if (normalized) {
      window.localStorage.setItem(LAST_CHURCH_SLUG_KEY, normalized);
    } else {
      window.localStorage.removeItem(LAST_CHURCH_SLUG_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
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

export default function PublicAuthViews({
  apiBaseUrl,
  bgImageUrl,
  usherParams,
  memberJoinParams,
  inviteToken,
  onClearInviteToken,
  resetToken = "",
  onClearResetToken,
  onApplySessionTokens,
  sessionNotice,
  onClearSessionNotice,
  statusBanner,
  onSetStatusBanner,
  onRecordActivity,
}) {
  const initialSlug = readSavedChurchSlug();
  const cleanUrlResetToken = String(resetToken || "").trim();

  // Member Self-Signup via Membership Link (?join_church=...)
  const [memberSignupForm, setMemberSignupForm] = useState(EMPTY_MEMBER_SIGNUP_FORM);
  const [memberSignupBranchId] = useState(memberJoinParams?.branchId || "");
  const [memberSignupDeptId, setMemberSignupDeptId] = useState("");
  const [memberSignupDepartments, setMemberSignupDepartments] = useState([]);
  const [memberSignupResult, setMemberSignupResult] = useState(null);
  const [memberSignupError, setMemberSignupError] = useState("");

  // Provisioned Usher Gate Check-In state
  const [usherEventInfo, setUsherEventInfo] = useState(null);
  const [usherCameraOpen, setUsherCameraOpen] = useState(Boolean(usherParams));
  const [usherQrInput, setUsherQrInput] = useState("");
  const [usherStatus, setUsherStatus] = useState("present");
  const [usherMsg, setUsherMsg] = useState("");
  const [usherError, setUsherError] = useState("");

  // Invite password setup state
  const [invitePassword, setInvitePassword] = useState("");
  const [inviteConfirmPassword, setInviteConfirmPassword] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [inviteSubmitting, setInviteSubmitting] = useState(false);

  // Auth / Church Signup / Forgot Password / 2FA state
  const [authMode, setAuthMode] = useState(cleanUrlResetToken ? "forgot" : "login");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [churchSlug, setChurchSlug] = useState(initialSlug);
  const [showChurchSlugField, setShowChurchSlugField] = useState(false);
  const [needsChurchDisambiguation, setNeedsChurchDisambiguation] = useState(false);
  const [twoFactorChallengeToken, setTwoFactorChallengeToken] = useState("");
  const [loginTwoFactorCode, setLoginTwoFactorCode] = useState("");
  const [signupForm, setSignupForm] = useState(EMPTY_SIGNUP_FORM);

  // Forgot & Reset Password state (Brevo link token OR Arkesel SMS OTP)
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [forgotChannel, setForgotChannel] = useState("auto"); // "auto" | "email" | "sms"
  const [forgotChurchSlug, setForgotChurchSlug] = useState(initialSlug);
  const [resetMethod, setResetMethod] = useState(cleanUrlResetToken ? "token" : "sms"); // "token" | "sms"
  const [resetTokenInput, setResetTokenInput] = useState(cleanUrlResetToken);
  const [resetIdentifierInput, setResetIdentifierInput] = useState("");
  const [resetOtpCode, setResetOtpCode] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [forgotMsg, setForgotMsg] = useState("");
  const [deliveryChannel, setDeliveryChannel] = useState(null);
  const [authError, setAuthError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const churchSlugInputRef = useRef(null);

  useEffect(() => {
    if (!cleanUrlResetToken) return;
    setAuthMode("forgot");
    setResetMethod("token");
    setResetTokenInput(cleanUrlResetToken);
    setAuthError("");
  }, [cleanUrlResetToken]);

  useEffect(() => {
    if (!memberJoinParams?.churchId) return;
    let active = true;
    async function loadSignupDepartments() {
      try {
        const params = new URLSearchParams({ church_id: memberJoinParams.churchId });
        const scopedBranch = (memberJoinParams.branchId || memberSignupBranchId || "").trim();
        if (scopedBranch) {
          params.set("branch_id", scopedBranch);
        }
        const res = await fetch(
          `${apiBaseUrl}/api/auth/public/departments?${params.toString()}`
        );
        const data = await res.json().catch(() => []);
        if (active && Array.isArray(data)) {
          setMemberSignupDepartments(data);
        }
      } catch {
        if (active) setMemberSignupDepartments([]);
      }
    }
    loadSignupDepartments();
    return () => {
      active = false;
    };
  }, [apiBaseUrl, memberJoinParams, memberSignupBranchId]);

  useEffect(() => {
    if (!usherParams) return;
    let active = true;
    async function loadUsherEvent() {
      setUsherError("");
      try {
        const res = await fetch(
          `${apiBaseUrl}/api/attendance/usher-event?event_id=${encodeURIComponent(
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
  }, [apiBaseUrl, usherParams]);

  async function submitUsherQrPayload(rawPayload) {
    if (!usherParams || !rawPayload.trim()) return;
    setUsherError("");
    setUsherMsg("");
    try {
      const res = await fetch(`${apiBaseUrl}/api/attendance/usher-check-in`, {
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
    const scopedBranch = (memberJoinParams?.branchId || memberSignupBranchId || "").trim() || null;
    try {
      const data = await fetch(`${apiBaseUrl}/api/auth/member-signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          church_id: memberJoinParams.churchId,
          branch_id: scopedBranch,
          department_id: memberSignupDeptId || null,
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
      setMemberSignupDeptId("");
    } catch (err) {
      setMemberSignupError(err.message);
    }
  }

  function completeLoginWithData(data) {
    const resolvedSlug = normalizeChurchSlug(data?.user?.church_slug || churchSlug);
    if (resolvedSlug) {
      saveChurchSlug(resolvedSlug);
      setChurchSlug(resolvedSlug);
      setForgotChurchSlug(resolvedSlug);
    }
    setNeedsChurchDisambiguation(false);
    setShowChurchSlugField(false);
    setTwoFactorChallengeToken("");
    setLoginTwoFactorCode("");
    setPassword("");
    onRecordActivity?.();
    onApplySessionTokens?.(data);
  }

  async function handleAcceptInvite(e) {
    e.preventDefault();
    setInviteError("");
    const cleanToken = String(inviteToken || "").trim();
    if (!cleanToken) {
      setInviteError("Invite token is missing. Please reopen the invite link.");
      return;
    }
    const policy = evaluatePasswordPolicy(invitePassword);
    if (!policy.valid) {
      setInviteError(
        policy.message ||
          "Password must be at least 8 characters and include uppercase, lowercase, number, and special character."
      );
      return;
    }
    if (invitePassword !== inviteConfirmPassword) {
      setInviteError("Passwords do not match.");
      return;
    }
    setInviteSubmitting(true);
    try {
      const data = await fetch(`${apiBaseUrl}/api/auth/accept-invite`, {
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
        completeLoginWithData(data);
      } else {
        setInvitePassword("");
        setInviteConfirmPassword("");
        onClearInviteToken?.();
        setAuthMode("login");
        onSetStatusBanner?.(
          data?.message || "Password set successfully. You can now sign in with your credentials."
        );
      }
    } catch (err) {
      setInviteError(err.message);
    } finally {
      setInviteSubmitting(false);
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    setAuthError("");
    const isDisambiguationRetry = needsChurchDisambiguation || showChurchSlugField;
    setNeedsChurchDisambiguation(false);
    onClearSessionNotice?.();
    setTwoFactorChallengeToken("");
    setLoginTwoFactorCode("");
    setIsLoggingIn(true);

    const normalizedSlug = normalizeChurchSlug(churchSlug);
    const payload = {
      identifier: identifier.trim(),
      password,
    };
    if (isDisambiguationRetry && normalizedSlug) {
      payload.church_slug = normalizedSlug;
    }

    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409) {
          setNeedsChurchDisambiguation(true);
          setShowChurchSlugField(true);
          setTimeout(() => churchSlugInputRef.current?.focus(), 0);
        } else if (res.status === 401 && !isDisambiguationRetry && readSavedChurchSlug()) {
          saveChurchSlug("");
          setChurchSlug("");
          setForgotChurchSlug("");
        }
        throw new Error(data.detail || "Login failed");
      }
      if (data?.requires_2fa && data?.challenge_token) {
        setTwoFactorChallengeToken(data.challenge_token);
        return;
      }
      completeLoginWithData(data);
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
      const data = await fetch(`${apiBaseUrl}/api/auth/2fa/login-verify`, {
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
      completeLoginWithData(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setIsLoggingIn(false);
    }
  }

  async function handleChurchSignup(e) {
    e.preventDefault();
    setAuthError("");
    onClearSessionNotice?.();
    const policy = evaluatePasswordPolicy(signupForm.password, [
      signupForm.church_name,
      signupForm.admin_full_name,
      signupForm.admin_email,
      signupForm.admin_phone,
    ]);
    if (!policy.valid) {
      setAuthError(
        policy.message ||
          "Password must be at least 8 characters and include uppercase, lowercase, number, and special character."
      );
      return;
    }
    try {
      const data = await fetch(`${apiBaseUrl}/api/auth/signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          church_name: signupForm.church_name.trim(),
          main_branch_name: signupForm.main_branch_name.trim() || "Main Branch",
          branch_address: signupForm.branch_address.trim() || null,
          branch_phone: signupForm.branch_phone.trim() || null,
          admin_full_name: signupForm.admin_full_name.trim(),
          admin_email: signupForm.admin_email.trim() || null,
          admin_phone: signupForm.admin_phone.trim() || null,
          password: signupForm.password,
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Church signup failed");
        return d;
      });
      completeLoginWithData(data);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleRequestPasswordReset(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");
    setDeliveryChannel(null);

    const trimmedIdentifier = forgotIdentifier.trim();
    const normalizedSlug = normalizeChurchSlug(forgotChurchSlug);
    const payload = {
      identifier: trimmedIdentifier,
      channel: forgotChannel,
    };
    if (normalizedSlug) {
      payload.church_slug = normalizedSlug;
    }

    try {
      const data = await fetch(`${apiBaseUrl}/api/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Could not request password reset");
        return d;
      });

      const channelUsed = data.delivery_channel || null;
      setDeliveryChannel(channelUsed);
      setResetIdentifierInput(trimmedIdentifier);
      if (channelUsed === "sms") {
        setResetMethod("sms");
      } else if (channelUsed === "email") {
        setResetMethod("token");
      }

      setForgotMsg(
        data.message ||
          "If an active account matches that email or phone, password reset instructions have been sent."
      );
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    setAuthError("");
    setForgotMsg("");

    const hintIdentifier =
      resetMethod === "token" ? forgotIdentifier : resetIdentifierInput || forgotIdentifier;
    const policy = evaluatePasswordPolicy(resetNewPassword, [hintIdentifier]);
    if (!policy.valid) {
      setAuthError(
        policy.message ||
          "Password must be at least 8 characters and include uppercase, lowercase, number, and special character."
      );
      return;
    }

    const normalizedSlug = normalizeChurchSlug(forgotChurchSlug);
    const payload =
      resetMethod === "token"
        ? {
            token: resetTokenInput.trim(),
            new_password: resetNewPassword,
          }
        : {
            identifier: (resetIdentifierInput || forgotIdentifier).trim(),
            code: resetOtpCode.trim(),
            church_slug: normalizedSlug || null,
            new_password: resetNewPassword,
          };

    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || "Password reset failed");
      }
      setResetTokenInput("");
      setResetIdentifierInput("");
      setResetOtpCode("");
      setResetNewPassword("");
      setForgotIdentifier("");
      setDeliveryChannel(null);
      onClearResetToken?.();
      setAuthMode("login");
      setAuthError("");
      setForgotMsg("");
      onSetStatusBanner?.("Password reset complete. You can now sign in with your new password.");
    } catch (err) {
      setAuthError(err.message);
    }
  }

  if (memberJoinParams) {
    const joinHeaderTitle = memberJoinParams.churchName || "The VineYard";
    const scopedBranchDisplay = (memberJoinParams.branchId || memberSignupBranchId || "").trim();
    return (
      <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${bgImageUrl})` }}
        />
        <div className="absolute inset-0 bg-slate-950/55" />

        <div className="relative z-10 w-full max-w-lg bg-white/95 backdrop-blur-sm rounded-2xl border border-slate-200 shadow-xl p-6 space-y-5">
          <div className="border-b border-slate-100 pb-4 text-center relative">
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
              {joinHeaderTitle}
            </h1>
            <p className="text-sm font-medium text-emerald-700 mt-1">Member Registration</p>
            <a
              href={`${window.location.origin}${window.location.pathname}`}
              className="text-xs text-slate-600 underline inline-block mt-1 hover:text-slate-900"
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
              <div className="p-2.5 rounded-lg bg-white border border-slate-200 break-all text-xs">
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
                  className="text-xs text-slate-600 underline hover:text-slate-900"
                >
                  Register Another Member
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleMemberSelfSignup} className="space-y-3">
              {scopedBranchDisplay && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Branch Scope
                  </label>
                  <input
                    type="text"
                    readOnly
                    aria-readonly="true"
                    value={scopedBranchDisplay}
                    className="mt-1 w-full border border-slate-200 bg-slate-50 text-slate-900 rounded-lg px-3 py-2 text-xs font-mono cursor-not-allowed"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">First Name</label>
                  <input
                    type="text"
                    required
                    value={memberSignupForm.first_name}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, first_name: e.target.value }))
                    }
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Last Name</label>
                  <input
                    type="text"
                    required
                    value={memberSignupForm.last_name}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, last_name: e.target.value }))
                    }
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Phone Number</label>
                  <input
                    type="text"
                    required
                    value={memberSignupForm.phone}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, phone: e.target.value }))
                    }
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={memberSignupForm.email}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, email: e.target.value }))
                    }
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Gender (Optional)
                  </label>
                  <select
                    value={memberSignupForm.gender}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, gender: e.target.value }))
                    }
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Select gender</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Date of Birth (Optional)
                  </label>
                  <input
                    type="date"
                    value={memberSignupForm.date_of_birth}
                    onChange={(e) =>
                      setMemberSignupForm((p) => ({ ...p, date_of_birth: e.target.value }))
                    }
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Department (Optional)
                </label>
                <select
                  value={memberSignupDeptId}
                  onChange={(e) => setMemberSignupDeptId(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">Select department</option>
                  {memberSignupDepartments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Residential Address (Optional)
                </label>
                <input
                  type="text"
                  value={memberSignupForm.address}
                  onChange={(e) =>
                    setMemberSignupForm((p) => ({ ...p, address: e.target.value }))
                  }
                  placeholder="Street, suburb, city"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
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

  if (usherParams) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 p-4 flex items-center justify-center">
        <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 space-y-5">
          <div className="border-b border-slate-100 pb-3 flex items-start justify-between gap-2">
            <div>
              <span className="text-xs font-semibold uppercase text-emerald-700">
                {usherEventInfo?.church_name || "The VineYard"} • Usher Check-In
              </span>
              <h1 className="text-xl font-bold text-slate-900 mt-0.5">
                {usherEventInfo?.title || "Event Gate Check-In"}
              </h1>
              {usherEventInfo && (
                <p className="text-xs text-slate-600 mt-0.5">
                  {usherEventInfo.event_date}
                  {usherEventInfo.department_name ? ` • ${usherEventInfo.department_name}` : ""} •{" "}
                  <span className="font-semibold text-slate-900">
                    {usherEventInfo.attendance_count ?? 0}
                  </span>{" "}
                  checked in
                </p>
              )}
            </div>
            <a
              href={`${window.location.origin}${window.location.pathname}`}
              className="text-xs text-slate-600 underline hover:text-slate-900 shrink-0"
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
                  <label className="text-xs font-medium text-slate-700">Status:</label>
                  <select
                    value={usherStatus}
                    onChange={(e) => setUsherStatus(e.target.value)}
                    className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-900"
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
                  className="flex-1 border border-slate-200 rounded-lg px-3 py-2 text-xs"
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

  if (inviteToken) {
    return (
      <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${bgImageUrl})` }}
        />
        <div className="absolute inset-0 bg-slate-950/50" />

        <div className="relative z-10 w-full max-w-md bg-white/95 backdrop-blur-sm rounded-2xl border border-slate-200 shadow-xl p-6 space-y-5">
          <div className="border-b border-slate-100 pb-4 text-center">
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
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
            <p className="text-xs text-slate-600">
              Create a strong password to activate your member account and access your profile, QR
              pass, and contributions.
            </p>
            <div>
              <label className="block text-sm font-medium text-slate-900">New Password</label>
              <PasswordInput
                required
                minLength={8}
                value={invitePassword}
                onChange={(e) => setInvitePassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                className="mt-1"
                inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500"
              />
              <PasswordStrengthChecklist password={invitePassword} />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-900">
                Confirm New Password
              </label>
              <PasswordInput
                required
                minLength={8}
                value={inviteConfirmPassword}
                onChange={(e) => setInviteConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                autoComplete="new-password"
                className="mt-1"
                inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500"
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
                  setInvitePassword("");
                  setInviteConfirmPassword("");
                  setInviteError("");
                  onClearInviteToken?.();
                }}
                className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
              >
                Go to Sign In instead
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4 overflow-hidden">
      <div
        className="absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: `url(${bgImageUrl})` }}
      />
      <div className="absolute inset-0 bg-slate-950/50" />

      <div className="relative z-10 w-full max-w-md bg-white/95 backdrop-blur-sm rounded-2xl border border-slate-200 shadow-xl p-6 space-y-5">
        <div className="border-b border-slate-100 pb-4 text-center">
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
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
        {statusBanner && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-all">
            {statusBanner}
          </div>
        )}
        {authError && (
          <div
            className={`p-3 rounded-lg text-xs border ${
              needsChurchDisambiguation
                ? "bg-amber-50 border-amber-200 text-amber-900 font-medium"
                : "bg-rose-50 border-rose-200 text-rose-700"
            }`}
          >
            {authError}
          </div>
        )}

        {twoFactorChallengeToken ? (
          <form onSubmit={handleVerifyLoginTwoFactor} className="space-y-4">
            <p className="text-xs text-slate-600">
              Enter the 6-digit code from your authenticator app or a recovery code to finish signing
              in.
            </p>
            <div>
              <label className="block text-sm font-medium text-slate-900">
                Authenticator / Recovery Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={loginTwoFactorCode}
                onChange={(e) => setLoginTwoFactorCode(e.target.value)}
                placeholder="123456"
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white font-mono focus:outline-none focus:border-emerald-500"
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
                className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
              >
                Back to Sign In
              </button>
            </div>
          </form>
        ) : (
          authMode === "login" && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-900">Email or Phone</label>
                <input
                  type="text"
                  required
                  disabled={isLoggingIn}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500 disabled:bg-slate-50"
                />
              </div>
              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-sm font-medium text-slate-900">Password</label>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode("forgot");
                      setAuthError("");
                      onClearSessionNotice?.();
                      setForgotMsg("");
                      setDeliveryChannel(null);
                      setForgotIdentifier(identifier);
                      setResetIdentifierInput(identifier);
                      setForgotChurchSlug(churchSlug);
                    }}
                    className="text-xs font-medium text-emerald-700 hover:underline"
                  >
                    Forgot Password?
                  </button>
                </div>
                <PasswordInput
                  required
                  disabled={isLoggingIn}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  className="mt-1"
                  inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500 disabled:bg-slate-50"
                />
              </div>

              {showChurchSlugField && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="login-church-slug"
                      className="block text-xs font-semibold text-amber-950"
                    >
                      Church Code / Slug
                    </label>
                    {churchSlug && (
                      <button
                        type="button"
                        onClick={() => {
                          setChurchSlug("");
                          saveChurchSlug("");
                        }}
                        className="text-[11px] font-medium text-amber-900 underline hover:text-amber-950"
                      >
                        Clear saved ({churchSlug})
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-900">
                    This email or phone number is linked to more than one church. Enter your church
                    code or slug (for example, <span className="font-mono">vineyard-accra</span>) so
                    we can sign you into the right account.
                  </p>
                  <input
                    id="login-church-slug"
                    ref={churchSlugInputRef}
                    type="text"
                    disabled={isLoggingIn}
                    value={churchSlug}
                    onChange={(e) => setChurchSlug(e.target.value)}
                    onBlur={() => setChurchSlug((v) => normalizeChurchSlug(v))}
                    placeholder="e.g. vineyard-accra"
                    className="w-full border border-amber-400 ring-2 ring-amber-200 rounded-lg px-3 py-2 text-sm bg-white font-mono focus:outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={isLoggingIn}
                className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {isLoggingIn && <SpinnerIcon />}
                <span>{isLoggingIn ? "Signing in..." : "Sign In"}</span>
              </button>

              <p className="text-center text-xs text-slate-600 pt-1">
                Don&apos;t have an account yet?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signup");
                    setAuthError("");
                    onClearSessionNotice?.();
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
                <label className="block text-xs font-medium text-slate-700">
                  Account Email or Phone
                </label>
                <input
                  type="text"
                  required
                  value={forgotIdentifier}
                  onChange={(e) => {
                    setForgotIdentifier(e.target.value);
                    setResetIdentifierInput(e.target.value);
                  }}
                  placeholder="Enter your email or phone number"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Delivery Channel
                  </label>
                  <select
                    value={forgotChannel}
                    onChange={(e) => setForgotChannel(e.target.value)}
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="auto">Auto (Email / SMS)</option>
                    <option value="email">Email Link (Brevo)</option>
                    <option value="sms">SMS OTP (Arkesel)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Church Slug (Optional)
                  </label>
                  <input
                    type="text"
                    value={forgotChurchSlug}
                    onChange={(e) => setForgotChurchSlug(e.target.value)}
                    onBlur={() => setForgotChurchSlug((v) => normalizeChurchSlug(v))}
                    placeholder="e.g. vineyard-accra"
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white font-mono"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full bg-emerald-700 text-white rounded-lg py-2 text-xs font-medium hover:bg-emerald-800"
              >
                Send Reset Instructions
              </button>
            </form>

            {forgotMsg && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1">
                <p>{forgotMsg}</p>
                {deliveryChannel === "sms" && (
                  <p className="font-medium">
                    Check your SMS for the 6-digit code and enter it below.
                  </p>
                )}
                {deliveryChannel === "email" && (
                  <p className="font-medium">
                    Check your inbox for the reset link (or paste its token below).
                  </p>
                )}
              </div>
            )}

            <form
              onSubmit={handleResetPassword}
              className="space-y-3 pt-3 border-t border-slate-100"
            >
              <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setResetMethod("sms")}
                  className={`rounded-md py-1.5 font-medium ${
                    resetMethod === "sms"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  SMS OTP Code
                </button>
                <button
                  type="button"
                  onClick={() => setResetMethod("token")}
                  className={`rounded-md py-1.5 font-medium ${
                    resetMethod === "token"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Email Link Token
                </button>
              </div>

              {resetMethod === "token" ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700">Reset Token</label>
                  <input
                    type="text"
                    required
                    value={resetTokenInput}
                    onChange={(e) => setResetTokenInput(e.target.value)}
                    placeholder="Paste token from email link"
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Email or Phone
                    </label>
                    <input
                      type="text"
                      required
                      value={resetIdentifierInput}
                      onChange={(e) => setResetIdentifierInput(e.target.value)}
                      placeholder="+23324..."
                      className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      6-Digit SMS Code
                    </label>
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      maxLength={12}
                      value={resetOtpCode}
                      onChange={(e) => setResetOtpCode(e.target.value)}
                      placeholder="123456"
                      className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white font-mono tracking-widest"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700">New Password</label>
                <PasswordInput
                  required
                  minLength={8}
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                  className="mt-1"
                  inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
                <PasswordStrengthChecklist
                  password={resetNewPassword}
                  hints={[
                    resetMethod === "token"
                      ? forgotIdentifier
                      : resetIdentifierInput || forgotIdentifier,
                  ]}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setResetTokenInput("");
                    onClearResetToken?.();
                    setAuthMode("login");
                    setAuthError("");
                  }}
                  className="text-xs text-slate-600 underline hover:text-slate-900"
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
                <label className="block text-xs font-medium text-slate-700">Church Name</label>
                <input
                  type="text"
                  required
                  value={signupForm.church_name}
                  onChange={(e) =>
                    setSignupForm((p) => ({ ...p, church_name: e.target.value }))
                  }
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Main Branch Name
                </label>
                <input
                  type="text"
                  required
                  value={signupForm.main_branch_name}
                  onChange={(e) =>
                    setSignupForm((p) => ({ ...p, main_branch_name: e.target.value }))
                  }
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Admin Full Name
              </label>
              <input
                type="text"
                required
                value={signupForm.admin_full_name}
                onChange={(e) =>
                  setSignupForm((p) => ({ ...p, admin_full_name: e.target.value }))
                }
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Admin Email</label>
                <input
                  type="email"
                  value={signupForm.admin_email}
                  onChange={(e) =>
                    setSignupForm((p) => ({ ...p, admin_email: e.target.value }))
                  }
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Admin Phone</label>
                <input
                  type="text"
                  value={signupForm.admin_phone}
                  onChange={(e) =>
                    setSignupForm((p) => ({ ...p, admin_phone: e.target.value }))
                  }
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Password</label>
              <PasswordInput
                required
                minLength={8}
                value={signupForm.password}
                onChange={(e) => setSignupForm((p) => ({ ...p, password: e.target.value }))}
                autoComplete="new-password"
                className="mt-1"
                inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
              />
              <PasswordStrengthChecklist
                password={signupForm.password}
                hints={[
                  signupForm.church_name,
                  signupForm.admin_full_name,
                  signupForm.admin_email,
                  signupForm.admin_phone,
                ]}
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
                className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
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