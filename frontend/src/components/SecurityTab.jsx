import React, { useCallback, useEffect, useState } from "react";
import PasswordInput from "./PasswordInput";
import PasswordStrengthChecklist from "./PasswordStrengthChecklist";
import { evaluatePasswordPolicy } from "../utils/passwordPolicy";

function isWebAuthnRegistrationSupported() {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(window.PublicKeyCredential && navigator.credentials?.create)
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

function prepareCreationOptions(rawOptions) {
  const opts = rawOptions?.publicKey ? rawOptions.publicKey : rawOptions || {};
  return {
    ...opts,
    challenge: base64UrlToArrayBuffer(opts.challenge),
    user: opts.user
      ? {
          ...opts.user,
          id: base64UrlToArrayBuffer(opts.user.id),
        }
      : undefined,
    excludeCredentials: Array.isArray(opts.excludeCredentials)
      ? opts.excludeCredentials.map((cred) => ({
          ...cred,
          id: base64UrlToArrayBuffer(cred.id),
        }))
      : undefined,
  };
}

function serializeAttestation(credential) {
  const response = credential.response;
  return {
    id: credential.id,
    rawId: arrayBufferToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment || null,
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      attestationObject: arrayBufferToBase64Url(response.attestationObject),
      transports:
        typeof response.getTransports === "function"
          ? response.getTransports()
          : undefined,
    },
  };
}

export default function SecurityTab({
  userEmail,
  twoFactorEnabled = false,
  onChangePassword,
  onStartTotpSetup,
  onVerifyTotpSetup,
  onDisableTotp,
  onListPasskeys,
  onStartPasskeyRegistration,
  onVerifyPasskeyRegistration,
  onDeletePasskey,
}) {
  // Change Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordMsg, setPasswordMsg] = useState("");
  const [passwordErr, setPasswordErr] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  // Authenticator 2FA state
  const [setupData, setSetupData] = useState(null);
  const [totpCode, setTotpCode] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [twoFaMsg, setTwoFaMsg] = useState("");
  const [twoFaErr, setTwoFaErr] = useState("");
  const [busy2Fa, setBusy2Fa] = useState(false);

  // Fingerprint / Passkey state
  const passkeySupported = isWebAuthnRegistrationSupported();
  const [passkeys, setPasskeys] = useState([]);
  const [passkeyLabel, setPasskeyLabel] = useState("");
  const [passkeyMsg, setPasskeyMsg] = useState("");
  const [passkeyErr, setPasskeyErr] = useState("");
  const [loadingPasskeys, setLoadingPasskeys] = useState(false);
  const [busyPasskey, setBusyPasskey] = useState(false);
  const [deletingPasskeyId, setDeletingPasskeyId] = useState("");

  const refreshPasskeys = useCallback(async () => {
    if (!onListPasskeys) return;
    setLoadingPasskeys(true);
    try {
      const list = await onListPasskeys();
      setPasskeys(Array.isArray(list) ? list : []);
    } catch (err) {
      setPasskeyErr(err?.message || "Could not load registered passkeys.");
    } finally {
      setLoadingPasskeys(false);
    }
  }, [onListPasskeys]);

  useEffect(() => {
    refreshPasskeys();
  }, [refreshPasskeys]);

  async function handlePasswordSubmit(e) {
    e.preventDefault();
    setPasswordMsg("");
    setPasswordErr("");

    const policy = evaluatePasswordPolicy(newPassword, [userEmail]);
    if (!policy.valid) {
      setPasswordErr(
        policy.message ||
          "Password must be at least 8 characters and include uppercase, lowercase, number, and special character."
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordErr("New password and confirmation do not match.");
      return;
    }

    setSavingPassword(true);
    try {
      await onChangePassword?.({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMsg("Password updated.");
    } catch (err) {
      setPasswordErr(err?.message || "Could not update password.");
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleBeginSetup() {
    setTwoFaMsg("");
    setTwoFaErr("");
    setRecoveryCodes([]);
    setBusy2Fa(true);
    try {
      const data = await onStartTotpSetup?.();
      setSetupData(data || null);
      setTotpCode("");
    } catch (err) {
      setTwoFaErr(err?.message || "Could not start authenticator setup.");
    } finally {
      setBusy2Fa(false);
    }
  }

  async function handleVerifySetup(e) {
    e.preventDefault();
    setTwoFaMsg("");
    setTwoFaErr("");
    setBusy2Fa(true);
    try {
      const res = await onVerifyTotpSetup?.(totpCode.trim());
      setSetupData(null);
      setTotpCode("");
      if (Array.isArray(res?.recoveryCodes)) {
        setRecoveryCodes(res.recoveryCodes);
      }
      setTwoFaMsg("Authenticator 2FA is now enabled.");
    } catch (err) {
      setTwoFaErr(err?.message || "Invalid authenticator code.");
    } finally {
      setBusy2Fa(false);
    }
  }

  async function handleDisableSubmit(e) {
    e.preventDefault();
    setTwoFaMsg("");
    setTwoFaErr("");
    setBusy2Fa(true);
    try {
      await onDisableTotp?.(disableCode.trim());
      setDisableCode("");
      setSetupData(null);
      setRecoveryCodes([]);
      setTwoFaMsg("Authenticator 2FA has been disabled.");
    } catch (err) {
      setTwoFaErr(err?.message || "Could not disable authenticator 2FA.");
    } finally {
      setBusy2Fa(false);
    }
  }

  async function handleRegisterPasskey(e) {
    e.preventDefault();
    if (busyPasskey) return;
    setPasskeyMsg("");
    setPasskeyErr("");

    if (!passkeySupported) {
      setPasskeyErr("This browser does not support fingerprint or passkey registration.");
      return;
    }
    if (!onStartPasskeyRegistration || !onVerifyPasskeyRegistration) {
      setPasskeyErr("Passkey registration handlers are not configured.");
      return;
    }

    setBusyPasskey(true);
    try {
      const trimmedLabel = passkeyLabel.trim();
      const optionsData = await onStartPasskeyRegistration({
        device_label: trimmedLabel || null,
      });
      const publicKey = prepareCreationOptions(optionsData);
      const credential = await navigator.credentials.create({ publicKey });
      if (!credential) {
        throw new Error("Passkey registration was canceled.");
      }

      await onVerifyPasskeyRegistration({
        challenge_id: optionsData?.challenge_id || optionsData?.challengeId || null,
        device_label: trimmedLabel || null,
        credential: serializeAttestation(credential),
      });

      setPasskeyLabel("");
      setPasskeyMsg("Fingerprint / passkey registered for this account.");
      await refreshPasskeys();
    } catch (err) {
      if (err?.name === "NotAllowedError") {
        setPasskeyErr("Biometric prompt was canceled or timed out.");
      } else {
        setPasskeyErr(err?.message || "Could not register passkey.");
      }
    } finally {
      setBusyPasskey(false);
    }
  }

  async function handleRemovePasskey(passkeyId) {
    if (!passkeyId || !onDeletePasskey || deletingPasskeyId) return;
    setPasskeyMsg("");
    setPasskeyErr("");
    setDeletingPasskeyId(passkeyId);
    try {
      await onDeletePasskey(passkeyId);
      setPasskeys((prev) => prev.filter((item) => item.id !== passkeyId));
      setPasskeyMsg("Passkey removed.");
    } catch (err) {
      setPasskeyErr(err?.message || "Could not remove passkey.");
    } finally {
      setDeletingPasskeyId("");
    }
  }

  const qrImageUrl = setupData?.otpauthUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
        setupData.otpauthUrl
      )}`
    : "";

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Security</h2>
        <p className="text-sm text-slate-600">
          Manage your password, fingerprint/passkeys, and authenticator app two-factor
          authentication{userEmail ? ` for ${userEmail}` : ""}.
        </p>
      </div>

      {/* Change Password Card */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-4 shadow-2xs">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            Change Password
          </h3>
          <p className="text-xs text-slate-600">
            Enter your current password and choose a strong new password.
          </p>
        </div>

        {passwordMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
            {passwordMsg}
          </div>
        )}
        {passwordErr && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            {passwordErr}
          </div>
        )}

        <form onSubmit={handlePasswordSubmit} className="space-y-3 max-w-md">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Current Password
            </label>
            <PasswordInput
              required
              disabled={savingPassword}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              New Password
            </label>
            <PasswordInput
              required
              disabled={savingPassword}
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-slate-50"
            />
            <PasswordStrengthChecklist password={newPassword} hints={[userEmail]} />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Confirm New Password
            </label>
            <PasswordInput
              required
              disabled={savingPassword}
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              inputClassName="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-slate-50"
            />
          </div>
          <button
            type="submit"
            disabled={savingPassword}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
          >
            {savingPassword ? "Updating..." : "Update Password"}
          </button>
        </form>
      </div>

      {/* Fingerprint / Passkeys Card */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Fingerprint &amp; Passkeys (WebAuthn)
            </h3>
            <p className="text-xs text-slate-600">
              Sign in faster using device biometrics (Touch ID, Face ID, or Android fingerprint).
            </p>
          </div>
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
              passkeys.length > 0
                ? "bg-emerald-100 text-emerald-900 border border-emerald-200"
                : "bg-slate-100 text-slate-700 border border-slate-200"
            }`}
          >
            {passkeys.length > 0 ? `${passkeys.length} Registered` : "None"}
          </span>
        </div>

        {passkeyMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
            {passkeyMsg}
          </div>
        )}
        {passkeyErr && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            {passkeyErr}
          </div>
        )}

        {!passkeySupported ? (
          <p className="text-xs text-slate-500">
            Passkey registration is not supported in this browser or context.
          </p>
        ) : (
          <form onSubmit={handleRegisterPasskey} className="space-y-3 max-w-md">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Device Label (Optional)
              </label>
              <input
                type="text"
                disabled={busyPasskey}
                value={passkeyLabel}
                onChange={(e) => setPasskeyLabel(e.target.value)}
                placeholder="e.g. Pixel 9 Fingerprint or MacBook Touch ID"
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-slate-50"
              />
            </div>
            <button
              type="submit"
              disabled={busyPasskey}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
            >
              {busyPasskey ? "Waiting for Biometrics..." : "Register Fingerprint / Passkey"}
            </button>
          </form>
        )}

        {onListPasskeys && (
          <div className="pt-2 border-t border-slate-100 max-w-lg space-y-2">
            <div className="text-xs font-medium text-slate-700">Registered Passkeys</div>
            {loadingPasskeys ? (
              <p className="text-xs text-slate-500">Loading passkeys...</p>
            ) : passkeys.length === 0 ? (
              <p className="text-xs text-slate-500">No passkeys enrolled yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200/80 rounded-lg">
                {passkeys.map((pk) => (
                  <li
                    key={pk.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">
                        {pk.device_label || pk.label || "Passkey"}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {pk.created_at ? `Added ${pk.created_at}` : "Device credential"}
                        {pk.last_used_at ? ` • Last used ${pk.last_used_at}` : ""}
                      </div>
                    </div>
                    {onDeletePasskey && (
                      <button
                        type="button"
                        disabled={deletingPasskeyId === pk.id}
                        onClick={() => handleRemovePasskey(pk.id)}
                        className="px-2.5 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-50 shrink-0"
                      >
                        {deletingPasskeyId === pk.id ? "Removing..." : "Remove"}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Two-Factor Authentication (Authenticator) Card */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-5 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Two-Factor Authentication (Authenticator)
            </h3>
            <p className="text-xs text-slate-600">
              Use an authenticator app to generate a 6-digit verification code on sign-in.
            </p>
          </div>
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
              twoFactorEnabled
                ? "bg-emerald-100 text-emerald-900 border border-emerald-200"
                : "bg-slate-100 text-slate-700 border border-slate-200"
            }`}
          >
            {twoFactorEnabled ? "Enabled" : "Disabled"}
          </span>
        </div>

        {twoFaMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
            {twoFaMsg}
          </div>
        )}
        {twoFaErr && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            {twoFaErr}
          </div>
        )}

        {recoveryCodes.length > 0 && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 space-y-2 max-w-md">
            <p className="text-xs font-semibold text-amber-950">
              Save these recovery codes in a safe place:
            </p>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-amber-900">
              {recoveryCodes.map((code) => (
                <span
                  key={code}
                  className="bg-white px-2 py-1 rounded border border-amber-200"
                >
                  {code}
                </span>
              ))}
            </div>
          </div>
        )}

        {twoFactorEnabled ? (
          <form onSubmit={handleDisableSubmit} className="space-y-3 max-w-md">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Authenticator Code to Disable 2FA
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={16}
                required
                value={disableCode}
                onChange={(e) => setDisableCode(e.target.value)}
                placeholder="123456"
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={busy2Fa}
              className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-medium hover:bg-rose-700 disabled:opacity-50"
            >
              {busy2Fa ? "Disabling..." : "Disable Authenticator 2FA"}
            </button>
          </form>
        ) : !setupData ? (
          <button
            type="button"
            disabled={busy2Fa}
            onClick={handleBeginSetup}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy2Fa ? "Preparing Setup..." : "Set Up Authenticator App"}
          </button>
        ) : (
          <form onSubmit={handleVerifySetup} className="space-y-3 max-w-md">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-3 text-xs">
              <p className="font-medium text-slate-900">
                Scan this QR code or enter the manual key in your authenticator app:
              </p>

              {qrImageUrl && (
                <div className="flex justify-center">
                  <img
                    src={qrImageUrl}
                    alt="Authenticator setup QR code"
                    className="w-44 h-44 rounded-lg border border-slate-200 bg-white p-2"
                  />
                </div>
              )}

              <div>
                <span className="block text-[11px] font-medium text-slate-600 mb-1">
                  Manual Setup Key
                </span>
                <div className="font-mono text-slate-900 bg-white px-3 py-2 rounded border border-slate-200 break-all">
                  {setupData.manualKey || setupData.secret}
                </div>
              </div>

              {setupData.otpauthUrl && (
                <p className="text-[11px] text-slate-500 break-all">
                  URI: {setupData.otpauthUrl}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Enter 6-Digit Authenticator Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={12}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456"
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white font-mono"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={busy2Fa}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy2Fa ? "Verifying..." : "Verify & Enable 2FA"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSetupData(null);
                  setTotpCode("");
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}