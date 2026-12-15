import React, { useState } from "react";
import PasswordInput from "./PasswordInput";
import PasswordStrengthChecklist from "./PasswordStrengthChecklist";
import { evaluatePasswordPolicy } from "../utils/passwordPolicy";

export default function SecurityTab({
  userEmail,
  twoFactorEnabled = false,
  onChangePassword,
  onStartTotpSetup,
  onVerifyTotpSetup,
  onDisableTotp,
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

  const qrImageUrl = setupData?.otpauthUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
        setupData.otpauthUrl
      )}`
    : "";

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-emerald-950">Security</h2>
        <p className="text-sm text-emerald-800/80">
          Manage your password and authenticator app two-factor authentication
          {userEmail ? ` for ${userEmail}` : ""}.
        </p>
      </div>

      {/* Change Password Card */}
      <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-emerald-950">
            Change Password
          </h3>
          <p className="text-xs text-emerald-800/80">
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
            <label className="block text-xs font-medium text-emerald-900 mb-1">
              Current Password
            </label>
            <PasswordInput
              required
              disabled={savingPassword}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              inputClassName="border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-emerald-50/50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-emerald-900 mb-1">
              New Password
            </label>
            <PasswordInput
              required
              disabled={savingPassword}
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              inputClassName="border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-emerald-50/50"
            />
            <PasswordStrengthChecklist password={newPassword} hints={[userEmail]} />
          </div>
          <div>
            <label className="block text-xs font-medium text-emerald-900 mb-1">
              Confirm New Password
            </label>
            <PasswordInput
              required
              disabled={savingPassword}
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              inputClassName="border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-emerald-50/50"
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

      {/* Two-Factor Authentication (Authenticator) Card */}
      <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-emerald-950">
              Two-Factor Authentication (Authenticator)
            </h3>
            <p className="text-xs text-emerald-800/80">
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
              <label className="block text-xs font-medium text-emerald-900 mb-1">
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
                className="w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white font-mono"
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
            <div className="p-3.5 rounded-lg bg-emerald-50/40 border border-emerald-100 space-y-3 text-xs">
              <p className="font-medium text-emerald-950">
                Scan this QR code or enter the manual key in your authenticator app:
              </p>

              {qrImageUrl && (
                <div className="flex justify-center">
                  <img
                    src={qrImageUrl}
                    alt="Authenticator setup QR code"
                    className="w-44 h-44 rounded-lg border border-emerald-200 bg-white p-2"
                  />
                </div>
              )}

              <div>
                <span className="block text-[11px] font-medium text-emerald-800 mb-1">
                  Manual Setup Key
                </span>
                <div className="font-mono text-emerald-900 bg-white px-3 py-2 rounded border border-emerald-200 break-all">
                  {setupData.manualKey || setupData.secret}
                </div>
              </div>

              {setupData.otpauthUrl && (
                <p className="text-[11px] text-emerald-800/80 break-all">
                  URI: {setupData.otpauthUrl}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-900 mb-1">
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
                className="w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white font-mono"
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
                className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-sm font-medium hover:bg-emerald-50"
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