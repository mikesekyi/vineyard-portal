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
  onApplySessionTokens,
  sessionNotice,
  onClearSessionNotice,
  statusBanner,
  onSetStatusBanner,
  onRecordActivity,
}) {
  const initialSlug = readSavedChurchSlug();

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
  const [authMode, setAuthMode] = useState("login");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [churchSlug, setChurchSlug] = useState(initialSlug);
  const [showChurchSlugField, setShowChurchSlugField] = useState(false);
  const [needsChurchDisambiguation, setNeedsChurchDisambiguation] = useState(false);
  const [twoFactorChallengeToken, setTwoFactorChallengeToken] = useState("");
  const [loginTwoFactorCode, setLoginTwoFactorCode] = useState("");
  const [signupForm, setSignupForm] = useState(EMPTY_SIGNUP_FORM);
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [forgotChurchSlug, setForgotChurchSlug] = useState(initialSlug);
  const [resetTokenInput, setResetTokenInput] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [forgotMsg, setForgotMsg] = useState("");
  const [authError, setAuthError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const churchSlugInputRef = useRef(null);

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
    if (normalizedSlug) {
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
    const normalizedSlug = normalizeChurchSlug(forgotChurchSlug);
    const payload = {
      identifier: forgotIdentifier.trim(),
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
    const policy = evaluatePasswordPolicy(resetNewPassword, [forgotIdentifier]);
    if (!policy.valid) {
      setAuthError(
        policy.message ||
          "Password must be at least 8 characters and include uppercase, lowercase, number, and special character."
      );
      return;
    }
    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/reset-password`, {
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
            {memberJoinParams.churchSlug && (
              <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                {memberJoinParams.churchSlug}
              </p>
            )}
            <a
              href={`${window.location.origin}${window.location.pathname}`}
              className="text-xs text-slate-600 underline inline-block mt-1 hover:text-slate-900"
            >
              Sign In
            </a>
          </div>
          {/* ... rest of memberJoinParams JSX unchanged ... */}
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
        <div className="absolute inset-0 bg-slate-950/55" />

        <div className="relative z-10 w-full max-w-md bg-white/95 backdrop-blur-sm rounded-2xl border border-slate-200 shadow-xl p-6 space-y-5">
          <div className="border-b border-slate-100 pb-4 text-center">
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
              The VineYard
            </h1>
            <p className="text-sm font-medium text-emerald-700 mt-1">
              Set Your Account Password
            </p>
          </div>

          {inviteError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {inviteError}
            </div>
          )}

          <form onSubmit={handleAcceptInvite} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-900">
                New Password
              </label>
              <PasswordInput
                required
                disabled={inviteSubmitting}
                value={invitePassword}
                onChange={(e) => setInvitePassword(e.target.value)}
                autoComplete="new-password"
                className="mt-1"
                inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500 disabled:bg-slate-50"
              />
              <div className="mt-2">
                <PasswordStrengthChecklist password={invitePassword} />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-900">
                Confirm New Password
              </label>
              <PasswordInput
                required
                disabled={inviteSubmitting}
                value={inviteConfirmPassword}
                onChange={(e) => setInviteConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="mt-1"
                inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-emerald-500 disabled:bg-slate-50"
              />
            </div>

            <button
              type="submit"
              disabled={inviteSubmitting}
              className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {inviteSubmitting && <SpinnerIcon />}
              <span>{inviteSubmitting ? "Setting password..." : "Set Password & Continue"}</span>
            </button>

            <p className="text-center text-xs text-slate-600 pt-1">
              Already have a password?{" "}
              <button
                type="button"
                onClick={() => {
                  setInviteError("");
                  onClearInviteToken?.();
                  setAuthMode("login");
                }}
                className="font-semibold text-emerald-700 underline hover:text-emerald-800"
              >
                Back to Sign In
              </button>
            </p>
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

        {!twoFactorChallengeToken && authMode === "login" && (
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
                    setForgotIdentifier(identifier);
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
      <label htmlFor="login-church-slug" className="block text-xs font-semibold text-amber-950">
        Church Code / Slug
      </label>
      {churchSlug && (
        <button
          type="button"
          onClick={() => { setChurchSlug(""); saveChurchSlug(""); }}
          className="text-[11px] font-medium text-amber-900 underline hover:text-amber-950"
        >
          Clear saved ({churchSlug})
        </button>
      )}
    </div>
    <p className="text-[11px] leading-relaxed text-amber-900">
      This email or phone number is linked to more than one church. Enter your church code or slug (for example, <span className="font-mono">vineyard-accra</span>) so we can sign you into the right account.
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
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  placeholder="Enter your email or phone number"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Church Code / Slug (Optional)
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
              <button
                type="submit"
                className="w-full bg-emerald-700 text-white rounded-lg py-2 text-xs font-medium hover:bg-emerald-800"
              >
                Request Reset Token
              </button>
            </form>
            {/* ... rest of forgot/reset JSX unchanged ... */}
          </div>
        )}
      </div>
    </div>
  );
}