import React, { useCallback, useEffect, useRef, useState } from "react";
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

function formatMemberFullName(member) {
  if (!member) return "";
  const parts = [
    member.first_name,
    member.other_names ?? member.middle_name,
    member.last_name,
  ]
    .map((part) => String(part || "").trim())
    .filter(Boolean);
  if (parts.length > 0) return parts.join(" ");
  return String(member.full_name || "").trim();
}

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

function isSafeHttpOrRelativeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed, window.location.origin);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isWebAuthnSupported() {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(window.PublicKeyCredential && navigator.credentials?.get)
  );
}

function base64UrlToArrayBuffer(base64Url) {
  const padded = String(base64Url || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(String(base64Url || "").length / 4) * 4, "=");
  const binary = window.atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function arrayBufferToBase64Url(buffer) {
  if (!buffer) return "";
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function prepareRequestOptions(rawOptions) {
  const opts = rawOptions?.publicKey ? rawOptions.publicKey : rawOptions || {};
  return {
    ...opts,
    challenge: base64UrlToArrayBuffer(opts.challenge),
    allowCredentials: Array.isArray(opts.allowCredentials)
      ? opts.allowCredentials.map((cred) => ({
          ...cred,
          id: base64UrlToArrayBuffer(cred.id),
        }))
      : undefined,
  };
}

function serializeAssertion(credential) {
  const response = credential.response;
  return {
    id: credential.id,
    rawId: arrayBufferToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment || null,
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      authenticatorData: arrayBufferToBase64Url(response.authenticatorData),
      signature: arrayBufferToBase64Url(response.signature),
      userHandle: response.userHandle
        ? arrayBufferToBase64Url(response.userHandle)
        : null,
    },
  };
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

function FingerprintIcon({ className = "w-4 h-4" }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        d="M12 3a7 7 0 0 0-7 7v2.5c0 2.8-.6 5.5-1.8 7.8"
      />
      <path
        strokeLinecap="round"
        d="M19 10a7 7 0 0 0-7-7M19 10v2.5c0 2.6-.4 5.1-1.3 7.5"
      />
      <path
        strokeLinecap="round"
        d="M8.5 10a3.5 3.5 0 0 1 7 0v3.2c0 2.4-.5 4.8-1.5 6.8"
      />
      <path
        strokeLinecap="round"
        d="M12 10v4.2c0 2-.4 4-1.2 5.8"
      />
    </svg>
  );
}

export default function PublicAuthViews({
  apiBaseUrl,
  bgImageUrl,
  usherParams,
  onClearUsherParams,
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
  onClearStatusBanner,
  onRecordActivity,
}) {
  const initialSlug = readSavedChurchSlug();
  const cleanUrlResetToken = String(resetToken || "").trim();
  const cleanInviteToken = String(inviteToken || "").trim();
  const passkeySupported = isWebAuthnSupported();

  // Member Self-Signup via Membership Link (?join_church=...)
  const [memberSignupForm, setMemberSignupForm] = useState(EMPTY_MEMBER_SIGNUP_FORM);
  const [memberSignupBranchId] = useState(memberJoinParams?.branchId || "");
  const [memberSignupDeptId, setMemberSignupDeptId] = useState("");
  const [memberSignupDepartments, setMemberSignupDepartments] = useState([]);
  const [memberSignupResult, setMemberSignupResult] = useState(null);
  const [memberSignupError, setMemberSignupError] = useState("");
  const [memberSignupSubmitting, setMemberSignupSubmitting] = useState(false);

  // Provisioned Usher Gate Check-In state
  const [usherEventInfo, setUsherEventInfo] = useState(null);
  const [usherTabMode, setUsherTabMode] = useState("qr"); // "qr" | "manual"
  const [usherManualType, setUsherManualType] = useState("member"); // "member" | "guest"
  const [usherCameraOpen, setUsherCameraOpen] = useState(Boolean(usherParams));
  const [usherQrInput, setUsherQrInput] = useState("");
  const [usherStatus, setUsherStatus] = useState("present");
  const [usherMemberSearch, setUsherMemberSearch] = useState("");
  const [usherMembers, setUsherMembers] = useState([]);
  const [usherCheckedInIds, setUsherCheckedInIds] = useState(() => new Set());
  const [usherMembersLoading, setUsherMembersLoading] = useState(false);
  const [usherSelectedMemberId, setUsherSelectedMemberId] = useState("");
  const [usherGuestName, setUsherGuestName] = useState("");
  const [usherGuestPhone, setUsherGuestPhone] = useState("");
  const [usherMsg, setUsherMsg] = useState("");
  const [usherAlreadyMsg, setUsherAlreadyMsg] = useState("");
  const [usherError, setUsherError] = useState("");
  const [usherSubmitting, setUsherSubmitting] = useState(false);
  const usherInFlightRef = useRef(false);
  const alreadyTimerRef = useRef(null);

  // Invite password setup state
  const [invitePassword, setInvitePassword] = useState("");
  const [inviteConfirmPassword, setInviteConfirmPassword] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [inviteSubmitting, setInviteSubmitting] = useState(false);

  // Auth / Church Signup / Forgot Password / 2FA / Passkey state
  const [authMode, setAuthMode] = useState(cleanUrlResetToken ? "forgot" : "login");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [churchSlug, setChurchSlug] = useState(initialSlug);
  const [showChurchSlugField, setShowChurchSlugField] = useState(false);
  const [needsChurchDisambiguation, setNeedsChurchDisambiguation] = useState(false);
  const [twoFactorChallengeToken, setTwoFactorChallengeToken] = useState("");
  const [loginTwoFactorCode, setLoginTwoFactorCode] = useState("");
  const [signupForm, setSignupForm] = useState(EMPTY_SIGNUP_FORM);
  const [signupSubmitting, setSignupSubmitting] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);

  // Forgot & Reset Password state (Email link token OR Arkesel SMS OTP)
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [forgotChannel, setForgotChannel] = useState("auto"); // "auto" | "email" | "sms"
  const [forgotChurchSlug, setForgotChurchSlug] = useState(initialSlug);
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [resetMethod, setResetMethod] = useState(cleanUrlResetToken ? "token" : "sms"); // "token" | "sms"
  const [resetTokenInput, setResetTokenInput] = useState(cleanUrlResetToken);
  const [resetIdentifierInput, setResetIdentifierInput] = useState("");
  const [resetOtpCode, setResetOtpCode] = useState("");
  const [resetNewPassword, setResetNewPassword] = useState("");
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [forgotMsg, setForgotMsg] = useState("");
  const [deliveryChannel, setDeliveryChannel] = useState(null);
  const [authError, setAuthError] = useState("");
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const churchSlugInputRef = useRef(null);
  const authBusy = isLoggingIn || passkeyLoading;

  const showTimedAlreadyCheckedIn = useCallback((text) => {
    setUsherAlreadyMsg(text);
    if (alreadyTimerRef.current) {
      window.clearTimeout(alreadyTimerRef.current);
    }
    alreadyTimerRef.current = window.setTimeout(() => {
      setUsherAlreadyMsg("");
      alreadyTimerRef.current = null;
    }, 3000);
  }, []);

  const markMemberCheckedIn = useCallback((memberId) => {
    if (!memberId) return;
    const key = String(memberId);
    setUsherCheckedInIds((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setUsherMembers((prev) => prev.filter((m) => String(m.id) !== key));
    setUsherSelectedMemberId((prev) => (String(prev) === key ? "" : prev));
  }, []);

  useEffect(() => {
    return () => {
      if (alreadyTimerRef.current) {
        window.clearTimeout(alreadyTimerRef.current);
      }
    };
  }, []);

  function clearTransientNotices() {
    setAuthError("");
    onClearSessionNotice?.();
    onClearStatusBanner?.();
  }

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
          `${apiBaseUrl}/api/auth/public/departments?${params.toString()}`,
          { credentials: "include" }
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
    setUsherCheckedInIds(new Set());
    async function loadUsherEvent() {
      setUsherError("");
      try {
        const res = await fetch(
          `${apiBaseUrl}/api/attendance/usher-event?event_id=${encodeURIComponent(
            usherParams.eventId
          )}&event_qr_token=${encodeURIComponent(usherParams.eventToken)}`,
          { credentials: "include" }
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

  useEffect(() => {
    if (!usherParams || usherTabMode !== "manual" || usherManualType !== "member") {
      return;
    }
    let active = true;
    async function loadUsherMembers() {
      setUsherMembersLoading(true);
      try {
        const qs = new URLSearchParams({
          event_id: usherParams.eventId,
          event_qr_token: usherParams.eventToken,
        });
        if (usherMemberSearch.trim()) {
          qs.set("q", usherMemberSearch.trim());
        }
        const res = await fetch(
          `${apiBaseUrl}/api/attendance/usher-members?${qs.toString()}`,
          { credentials: "include" }
        );
        const data = await res.json().catch(() => []);
        if (!res.ok) {
          throw new Error(data.detail || "Could not load members for this event.");
        }
        if (active && Array.isArray(data)) {
          const filtered = data.filter((m) => !usherCheckedInIds.has(String(m.id)));
          setUsherMembers(filtered);
          setUsherSelectedMemberId((prev) =>
            prev && filtered.some((m) => String(m.id) === String(prev))
              ? prev
              : filtered[0]
              ? String(filtered[0].id)
              : ""
          );
        }
      } catch (err) {
        if (active) {
          setUsherMembers([]);
          setUsherError(err.message || "Could not load members.");
        }
      } finally {
        if (active) setUsherMembersLoading(false);
      }
    }
    loadUsherMembers();
    return () => {
      active = false;
    };
  }, [
    apiBaseUrl,
    usherParams,
    usherTabMode,
    usherManualType,
    usherMemberSearch,
    usherCheckedInIds,
  ]);

  async function submitUsherQrPayload(rawPayload) {
    const cleanPayload = String(rawPayload || "").trim();
    if (!usherParams || !cleanPayload || usherInFlightRef.current) return;
    usherInFlightRef.current = true;
    setUsherSubmitting(true);
    setUsherError("");
    setUsherMsg("");
    try {
      const res = await fetch(`${apiBaseUrl}/api/attendance/usher-check-in`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: usherParams.eventId,
          event_qr_token: usherParams.eventToken,
          member_qr_payload: cleanPayload,
          status: usherStatus,
        }),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Check-in failed");
        return d;
      });
      setUsherQrInput("");
      if (res.member_id) {
        markMemberCheckedIn(res.member_id);
      }
      if (res.already_checked_in) {
        showTimedAlreadyCheckedIn(
          `${res.member_name} has already been checked in (${res.status}).`
        );
      } else {
        setUsherAlreadyMsg("");
        setUsherMsg(`Checked in ${res.member_name} (${res.status}).`);
      }
      setUsherEventInfo((prev) => {
        if (!prev) return prev;
        if (typeof res.attendance_count === "number") {
          return { ...prev, attendance_count: res.attendance_count };
        }
        return res.already_checked_in
          ? prev
          : { ...prev, attendance_count: (prev.attendance_count ?? 0) + 1 };
      });
    } catch (err) {
      setUsherError(err.message);
    } finally {
      usherInFlightRef.current = false;
      setUsherSubmitting(false);
    }
  }

  async function submitUsherManualCheckIn(e) {
    e.preventDefault();
    if (!usherParams || usherInFlightRef.current) return;

    const isGuest = usherManualType === "guest";
    const trimmedGuestName = usherGuestName.trim();
    if (isGuest && !trimmedGuestName) {
      setUsherError("Please enter the guest's full name.");
      return;
    }
    if (!isGuest && !usherSelectedMemberId) {
      setUsherError("Please select a member to check in.");
      return;
    }

    usherInFlightRef.current = true;
    setUsherSubmitting(true);
    setUsherError("");
    setUsherMsg("");

    const payload = isGuest
      ? {
          event_id: usherParams.eventId,
          event_qr_token: usherParams.eventToken,
          attendee_type: "guest",
          guest_name: trimmedGuestName,
          guest_phone: usherGuestPhone.trim() || null,
          status: usherStatus,
        }
      : {
          event_id: usherParams.eventId,
          event_qr_token: usherParams.eventToken,
          attendee_type: "member",
          member_id: usherSelectedMemberId,
          status: usherStatus,
        };

    try {
      const res = await fetch(`${apiBaseUrl}/api/attendance/usher-manual-check-in`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          throw new Error(d.detail || "Manual check-in failed");
        }
        return d;
      });

      const attendeeLabel =
        res.member_name || res.guest_name || trimmedGuestName || "Attendee";
      if (!isGuest && res.member_id) {
        markMemberCheckedIn(res.member_id);
      }
      if (res.already_checked_in) {
        showTimedAlreadyCheckedIn(
          `${attendeeLabel} has already been checked in (${res.status}).`
        );
      } else {
        setUsherAlreadyMsg("");
        setUsherMsg(`Checked in ${attendeeLabel} (${res.status}) manually.`);
      }
      if (isGuest) {
        setUsherGuestName("");
        setUsherGuestPhone("");
      }
      setUsherEventInfo((prev) => {
        if (!prev) return prev;
        if (typeof res.attendance_count === "number") {
          return { ...prev, attendance_count: res.attendance_count };
        }
        return res.already_checked_in
          ? prev
          : { ...prev, attendance_count: (prev.attendance_count ?? 0) + 1 };
      });
    } catch (err) {
      setUsherError(err.message);
    } finally {
      usherInFlightRef.current = false;
      setUsherSubmitting(false);
    }
  }

  async function handleMemberSelfSignup(e) {
    e.preventDefault();
    if (!memberJoinParams?.churchId || memberSignupSubmitting) return;
    setMemberSignupError("");
    setMemberSignupResult(null);
    setMemberSignupSubmitting(true);
    const scopedBranch = (memberJoinParams?.branchId || memberSignupBranchId || "").trim() || null;
    try {
      const data = await fetch(`${apiBaseUrl}/api/auth/member-signup`, {
        method: "POST",
        credentials: "include",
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
    } finally {
      setMemberSignupSubmitting(false);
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

  async function handlePasskeyLogin() {
    if (authBusy || !passkeySupported) return;
    setAuthError("");
    const isDisambiguationRetry = needsChurchDisambiguation || showChurchSlugField;
    setNeedsChurchDisambiguation(false);
    onClearSessionNotice?.();
    onClearStatusBanner?.();
    setTwoFactorChallengeToken("");
    setLoginTwoFactorCode("");
    setPasskeyLoading(true);

    const normalizedSlug = normalizeChurchSlug(churchSlug);
    const trimmedIdentifier = identifier.trim();
    const optionsPayload = {};
    if (trimmedIdentifier) {
      optionsPayload.identifier = trimmedIdentifier;
    }
    if (isDisambiguationRetry && normalizedSlug) {
      optionsPayload.church_slug = normalizedSlug;
    }

    try {
      const optionsRes = await fetch(`${apiBaseUrl}/api/auth/passkey/login/options`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(optionsPayload),
      });
      const optionsData = await optionsRes.json().catch(() => ({}));
      if (!optionsRes.ok) {
        if (optionsRes.status === 409) {
          setNeedsChurchDisambiguation(true);
          setShowChurchSlugField(true);
          setTimeout(() => churchSlugInputRef.current?.focus(), 0);
        }
        throw new Error(optionsData.detail || "Could not start passkey sign-in.");
      }

      const publicKey = prepareRequestOptions(optionsData);
      const assertion = await navigator.credentials.get({ publicKey });
      if (!assertion) {
        throw new Error("Passkey verification was canceled.");
      }

      const verifyPayload = {
        challenge_id: optionsData.challenge_id || optionsData.challengeId || null,
        credential: serializeAssertion(assertion),
      };
      if (isDisambiguationRetry && normalizedSlug) {
        verifyPayload.church_slug = normalizedSlug;
      }

      const verifyRes = await fetch(`${apiBaseUrl}/api/auth/passkey/login/verify`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(verifyPayload),
      });
      const verifyData = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) {
        if (verifyRes.status === 409) {
          setNeedsChurchDisambiguation(true);
          setShowChurchSlugField(true);
          setTimeout(() => churchSlugInputRef.current?.focus(), 0);
        }
        throw new Error(verifyData.detail || "Passkey verification failed.");
      }

      completeLoginWithData(verifyData);
    } catch (err) {
      if (err?.name === "NotAllowedError") {
        setAuthError(
          "Biometric prompt was canceled or timed out. You can try again or sign in with password."
        );
      } else {
        setAuthError(err?.message || "Passkey sign-in failed.");
      }
    } finally {
      setPasskeyLoading(false);
    }
  }

  async function handleAcceptInvite(e) {
    e.preventDefault();
    if (inviteSubmitting) return;
    setInviteError("");
    if (!cleanInviteToken) {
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
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: cleanInviteToken,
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
    if (authBusy) return;
    setAuthError("");
    const isDisambiguationRetry = needsChurchDisambiguation || showChurchSlugField;
    setNeedsChurchDisambiguation(false);
    onClearSessionNotice?.();
    onClearStatusBanner?.();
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
        credentials: "include",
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
    if (!twoFactorChallengeToken || authBusy) return;
    setAuthError("");
    setIsLoggingIn(true);
    try {
      const data = await fetch(`${apiBaseUrl}/api/auth/2fa/login-verify`, {
        method: "POST",
        credentials: "include",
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
    if (signupSubmitting) return;
    setAuthError("");
    onClearSessionNotice?.();
    onClearStatusBanner?.();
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
    setSignupSubmitting(true);
    try {
      const data = await fetch(`${apiBaseUrl}/api/auth/signup`, {
        method: "POST",
        credentials: "include",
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
    } finally {
      setSignupSubmitting(false);
    }
  }

  async function handleRequestPasswordReset(e) {
    e.preventDefault();
    if (forgotSubmitting) return;
    setAuthError("");
    setForgotMsg("");
    setDeliveryChannel(null);
    setForgotSubmitting(true);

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
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.detail || "Could not request password reset");
        return d;
      });

      const channelUsed = data.delivery_channel || null;
      setDeliveryChannel(channelUsed);
      setResetIdentifierInput((prev) => prev || trimmedIdentifier);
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
    } finally {
      setForgotSubmitting(false);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    if (resetSubmitting) return;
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

    setResetSubmitting(true);
    try {
      const res = await fetch(`${apiBaseUrl}/api/auth/reset-password`, {
        method: "POST",
        credentials: "include",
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
    } finally {
      setResetSubmitting(false);
    }
  }

  if (memberJoinParams) {
    const joinHeaderTitle = memberJoinParams.churchName || "The VineYard";
    const scopedBranchDisplay = (memberJoinParams.branchId || memberSignupBranchId || "").trim();
    const safeInviteUrl = isSafeHttpOrRelativeUrl(memberSignupResult?.invite_url)
      ? memberSignupResult.invite_url
      : "";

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
              {safeInviteUrl && (
                <div className="p-2.5 rounded-lg bg-white border border-slate-200 break-all text-xs">
                  <a href={safeInviteUrl} className="font-medium text-emerald-700 underline">
                    {safeInviteUrl}
                  </a>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {safeInviteUrl && (
                  <a
                    href={safeInviteUrl}
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    Set Password &amp; Open Profile
                  </a>
                )}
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
                    disabled={memberSignupSubmitting}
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
                    disabled={memberSignupSubmitting}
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
                    type="tel"
                    required
                    disabled={memberSignupSubmitting}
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
                    disabled={memberSignupSubmitting}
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
                    disabled={memberSignupSubmitting}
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
                    disabled={memberSignupSubmitting}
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
                  disabled={memberSignupSubmitting}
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
                  disabled={memberSignupSubmitting}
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
                disabled={memberSignupSubmitting}
                className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {memberSignupSubmitting && <SpinnerIcon />}
                <span>
                  {memberSignupSubmitting ? "Registering..." : "Complete Member Signup"}
                </span>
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
              onClick={(e) => {
                if (onClearUsherParams) {
                  e.preventDefault();
                  onClearUsherParams();
                }
              }}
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

          {usherAlreadyMsg && (
            <div
              role="status"
              aria-live="polite"
              className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-sm font-semibold"
            >
              {usherAlreadyMsg}
            </div>
          )}

          {usherMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-medium">
              {usherMsg}
            </div>
          )}

          {!usherError && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setUsherTabMode("qr")}
                    className={`px-3 py-1 rounded-md font-medium ${
                      usherTabMode === "qr"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600"
                    }`}
                  >
                    QR Scan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUsherTabMode("manual");
                      setUsherCameraOpen(false);
                    }}
                    className={`px-3 py-1 rounded-md font-medium ${
                      usherTabMode === "manual"
                        ? "bg-white text-slate-900 shadow-2xs"
                        : "text-slate-600"
                    }`}
                  >
                    Manual (No QR / Guest)
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <label
                    htmlFor="usher-status-select"
                    className="text-xs font-medium text-slate-700"
                  >
                    Status:
                  </label>
                  <select
                    id="usher-status-select"
                    value={usherStatus}
                    onChange={(e) => setUsherStatus(e.target.value)}
                    className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-900"
                  >
                    <option value="present">Present</option>
                    <option value="late">Late</option>
                    <option value="excused">Excused</option>
                  </select>
                </div>
              </div>

              {usherTabMode === "qr" ? (
                <>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setUsherCameraOpen((v) => !v)}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                    >
                      {usherCameraOpen ? "Close Camera" : "Open Camera"}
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
                      disabled={usherSubmitting}
                      value={usherQrInput}
                      onChange={(e) => setUsherQrInput(e.target.value)}
                      placeholder="Scan with camera or hardware scanner..."
                      className="flex-1 border border-slate-200 rounded-lg px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={usherSubmitting}
                      className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-60 shrink-0"
                    >
                      {usherSubmitting ? "Checking..." : "Check In"}
                    </button>
                  </form>
                </>
              ) : (
                <form onSubmit={submitUsherManualCheckIn} className="space-y-3">
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setUsherManualType("member")}
                      className={`px-3 py-1 rounded-md font-medium ${
                        usherManualType === "member"
                          ? "bg-emerald-700 text-white"
                          : "text-slate-700"
                      }`}
                    >
                      Member (No QR)
                    </button>
                    <button
                      type="button"
                      onClick={() => setUsherManualType("guest")}
                      className={`px-3 py-1 rounded-md font-medium ${
                        usherManualType === "guest"
                          ? "bg-sky-700 text-white"
                          : "text-slate-700"
                      }`}
                    >
                      Guest
                    </button>
                  </div>

                  {usherManualType === "member" ? (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={usherMemberSearch}
                        onChange={(e) => setUsherMemberSearch(e.target.value)}
                        placeholder="Search member by name or phone..."
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs bg-white"
                      />
                      <select
                        required
                        disabled={usherSubmitting || usherMembersLoading}
                        value={usherSelectedMemberId}
                        onChange={(e) => setUsherSelectedMemberId(e.target.value)}
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs bg-white"
                      >
                        {usherMembers.length === 0 ? (
                          <option value="">
                            {usherMembersLoading
                              ? "Loading members..."
                              : "No unchecked-in members remaining"}
                          </option>
                        ) : (
                          usherMembers.map((m) => (
                            <option key={m.id} value={m.id}>
                              {formatMemberFullName(m)}
                            </option>
                          ))
                        )}
                      </select>
                      <button
                        type="submit"
                        disabled={usherSubmitting || !usherSelectedMemberId}
                        className="w-full py-2.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-60"
                      >
                        {usherSubmitting ? "Checking In..." : "Check In Member Manually"}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        required
                        disabled={usherSubmitting}
                        value={usherGuestName}
                        onChange={(e) => setUsherGuestName(e.target.value)}
                        placeholder="Guest full name *"
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs bg-white"
                      />
                      <input
                        type="tel"
                        disabled={usherSubmitting}
                        value={usherGuestPhone}
                        onChange={(e) => setUsherGuestPhone(e.target.value)}
                        placeholder="Guest phone (optional)"
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-xs bg-white"
                      />
                      <button
                        type="submit"
                        disabled={usherSubmitting}
                        className="w-full py-2.5 rounded-lg bg-sky-700 text-white text-xs font-medium hover:bg-sky-800 disabled:opacity-60"
                      >
                        {usherSubmitting ? "Checking In..." : "Check In Guest"}
                      </button>
                    </div>
                  )}
                </form>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  if (cleanInviteToken && !cleanUrlResetToken) {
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
                  clearTransientNotices();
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
              disabled={authBusy}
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
                  disabled={authBusy}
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
                      clearTransientNotices();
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
                  disabled={authBusy}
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
                          setForgotChurchSlug("");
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
                    disabled={authBusy}
                    value={churchSlug}
                    onChange={(e) => {
                      setChurchSlug(e.target.value);
                      setForgotChurchSlug(e.target.value);
                    }}
                    onBlur={() => {
                      const normalized = normalizeChurchSlug(churchSlug);
                      setChurchSlug(normalized);
                      setForgotChurchSlug(normalized);
                    }}
                    placeholder="e.g. vineyard-accra"
                    className="w-full border border-amber-400 ring-2 ring-amber-200 rounded-lg px-3 py-2 text-sm bg-white font-mono focus:outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full bg-emerald-600 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {isLoggingIn && <SpinnerIcon />}
                <span>{isLoggingIn ? "Signing in..." : "Sign In"}</span>
              </button>

              {passkeySupported && (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handlePasskeyLogin}
                  className="w-full border border-slate-300 bg-white text-slate-900 rounded-lg py-2.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {passkeyLoading ? <SpinnerIcon /> : <FingerprintIcon />}
                  <span>
                    {passkeyLoading
                      ? "Waiting for biometrics..."
                      : "Sign in with Fingerprint / Passkey"}
                  </span>
                </button>
              )}

              <p className="text-center text-xs text-slate-600 pt-1">
                Don&apos;t have an account yet?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signup");
                    clearTransientNotices();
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
                  disabled={forgotSubmitting}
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
                    disabled={forgotSubmitting}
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
                    disabled={forgotSubmitting}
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
                disabled={forgotSubmitting}
                className="w-full bg-emerald-700 text-white rounded-lg py-2 text-xs font-medium hover:bg-emerald-800 disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {forgotSubmitting && <SpinnerIcon />}
                <span>{forgotSubmitting ? "Sending..." : "Send Reset Instructions"}</span>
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
                  onClick={() => {
                    setResetMethod("sms");
                    setAuthError("");
                  }}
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
                  onClick={() => {
                    setResetMethod("token");
                    setAuthError("");
                  }}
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
                    disabled={resetSubmitting}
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
                      disabled={resetSubmitting}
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
                      disabled={resetSubmitting}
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
                  disabled={resetSubmitting}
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
                    clearTransientNotices();
                  }}
                  className="text-xs text-slate-600 underline hover:text-slate-900"
                >
                  Back to Sign In
                </button>
                <button
                  type="submit"
                  disabled={resetSubmitting}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-60 flex items-center gap-2"
                >
                  {resetSubmitting && <SpinnerIcon />}
                  <span>{resetSubmitting ? "Resetting..." : "Reset Password"}</span>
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
                  disabled={signupSubmitting}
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
                  disabled={signupSubmitting}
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
                disabled={signupSubmitting}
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
                  disabled={signupSubmitting}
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
                  type="tel"
                  disabled={signupSubmitting}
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
                disabled={signupSubmitting}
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
              disabled={signupSubmitting}
              className="w-full bg-emerald-600 text-white rounded-lg py-2 text-sm font-medium hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {signupSubmitting && <SpinnerIcon />}
              <span>{signupSubmitting ? "Registering..." : "Register Church & Admin"}</span>
            </button>
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  clearTransientNotices();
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