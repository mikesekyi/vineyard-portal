import React, { useEffect, useMemo, useState } from "react";
import { formatMoney } from "./FinanceTab";

const STORAGE_KEY = "vy_platform_admin_key";

function addDaysIso(isoDateStr, days) {
  const base = isoDateStr ? new Date(`${isoDateStr}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return "";
  base.setDate(base.getDate() + days);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function PlatformAdminConsole({ apiBaseUrl, onExitConsole }) {
  const [adminKey, setAdminKey] = useState(() => sessionStorage.getItem(STORAGE_KEY) || "");
  const [keyInput, setKeyInput] = useState(() => sessionStorage.getItem(STORAGE_KEY) || "");
  const [authenticated, setAuthenticated] = useState(false);
  const [authError, setAuthError] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");

  const [churches, setChurches] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [selectedChurchId, setSelectedChurchId] = useState("");

  // Subscription editor state
  const [planName, setPlanName] = useState("pilot");
  const [billingStatus, setBillingStatus] = useState("trialing");
  const [cycleStart, setCycleStart] = useState("");
  const [cycleEnd, setCycleEnd] = useState("");
  const [isExempt, setIsExempt] = useState(false);
  const [exemptionReason, setExemptionReason] = useState("");

  // Invoice form state
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [periodStart, setPeriodStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [periodEnd, setPeriodEnd] = useState(() => addDaysIso(new Date().toISOString().slice(0, 10), 30));
  const [dueDate, setDueDate] = useState(() => addDaysIso(new Date().toISOString().slice(0, 10), 7));
  const [invoiceAmount, setInvoiceAmount] = useState("");
  const [invoiceCurrency, setInvoiceCurrency] = useState("GHS");
  const [invoiceNotes, setInvoiceNotes] = useState("");

  async function platformFetch(path, options = {}, keyOverride = null) {
    const activeKey = keyOverride !== null ? keyOverride : adminKey;
    const res = await fetch(`${apiBaseUrl}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "X-Platform-Admin-Key": activeKey,
        ...(options.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || `Platform request failed (${res.status})`);
    }
    return data;
  }

  async function loadPlatformData(keyToUse = adminKey, preferredChurchId = "") {
    setLoading(true);
    setAuthError("");
    try {
      const [churchList, invoiceList] = await Promise.all([
        platformFetch("/api/platform/churches", {}, keyToUse),
        platformFetch("/api/platform/invoices", {}, keyToUse).catch(() => []),
      ]);
      const cRows = Array.isArray(churchList) ? churchList : [];
      const iRows = Array.isArray(invoiceList) ? invoiceList : [];
      setChurches(cRows);
      setInvoices(iRows);
      setAuthenticated(true);
      sessionStorage.setItem(STORAGE_KEY, keyToUse);
      setAdminKey(keyToUse);

      const targetId = preferredChurchId || selectedChurchId || cRows[0]?.id || "";
      if (targetId) {
        selectChurchForEdit(targetId, cRows);
      }
    } catch (err) {
      setAuthenticated(false);
      setAuthError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function selectChurchForEdit(idStr, list = churches) {
    setSelectedChurchId(String(idStr));
    const ch = list.find((c) => String(c.id) === String(idStr));
    if (!ch) return;
    setPlanName(ch.plan_name || "pilot");
    setBillingStatus(ch.billing_status || "trialing");
    setCycleStart(ch.billing_cycle_start ? String(ch.billing_cycle_start).slice(0, 10) : "");
    setCycleEnd(ch.billing_cycle_end ? String(ch.billing_cycle_end).slice(0, 10) : "");
    setIsExempt(Boolean(ch.is_exempt));
    setExemptionReason(ch.exemption_reason || "");
    setInvoiceCurrency((ch.currency || "GHS").toUpperCase());
  }

  useEffect(() => {
    if (adminKey) {
      loadPlatformData(adminKey);
    }
  }, []);

  const selectedChurch = useMemo(
    () => churches.find((c) => String(c.id) === String(selectedChurchId)) || null,
    [churches, selectedChurchId]
  );

  const churchInvoices = useMemo(
    () => invoices.filter((inv) => String(inv.church_id) === String(selectedChurchId)),
    [invoices, selectedChurchId]
  );

  async function handleUnlockConsole(e) {
    e.preventDefault();
    await loadPlatformData(keyInput.trim());
  }

  async function handleSaveSubscription(e) {
    e.preventDefault();
    if (!selectedChurchId) return;
    setNotice("");
    setAuthError("");
    try {
      await platformFetch(`/api/platform/churches/${selectedChurchId}/subscription`, {
        method: "PATCH",
        body: JSON.stringify({
          plan_name: planName,
          billing_status: billingStatus,
          billing_cycle_start: cycleStart || null,
          billing_cycle_end: cycleEnd || null,
          is_exempt: isExempt,
          exemption_reason: isExempt ? exemptionReason.trim() || null : null,
        }),
      });
      setNotice("Church subscription & billing cycle updated.");
      await loadPlatformData(adminKey, selectedChurchId);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleQuickSuspendChurch(ch) {
    if (!ch?.id) return;
    setNotice("");
    setAuthError("");
    try {
      await platformFetch(`/api/platform/churches/${ch.id}/subscription`, {
        method: "PATCH",
        body: JSON.stringify({
          billing_status: "suspended",
          is_exempt: false,
        }),
      });
      setNotice(`Suspended "${ch.name}" due to unpaid trial/billing cycle.`);
      await loadPlatformData(adminKey, String(ch.id));
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleIssueInvoice(e) {
    e.preventDefault();
    if (!selectedChurchId) return;
    setNotice("");
    setAuthError("");
    try {
      await platformFetch("/api/platform/invoices", {
        method: "POST",
        body: JSON.stringify({
          church_id: selectedChurchId,
          invoice_number: invoiceNumber.trim() || undefined,
          plan_name: planName,
          amount: Number(invoiceAmount),
          currency: invoiceCurrency.trim().toUpperCase() || "GHS",
          period_start: periodStart,
          period_end: periodEnd,
          due_date: dueDate,
          notes: invoiceNotes.trim() || null,
        }),
      });
      setInvoiceNumber("");
      setInvoiceAmount("");
      setInvoiceNotes("");
      setNotice("Invoice issued.");
      await loadPlatformData(adminKey, selectedChurchId);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleMarkInvoicePaid(inv) {
    if (!inv?.id) return;
    setNotice("");
    setAuthError("");
    try {
      await platformFetch(`/api/platform/invoices/${inv.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "paid",
          advance_billing_cycle: true,
        }),
      });
      setNotice(`Invoice ${inv.invoice_number} marked paid and church billing cycle updated.`);
      await loadPlatformData(adminKey, String(inv.church_id));
    } catch (err) {
      setAuthError(err.message);
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <form
          onSubmit={handleUnlockConsole}
          className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl"
        >
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              VineYard Platform Owner
            </span>
            <h1 className="text-xl font-bold text-white mt-1">Platform Admin Console</h1>
            <p className="text-xs text-slate-400 mt-1">
              Enter your server <code>PLATFORM_ADMIN_KEY</code> to manage church subscriptions,
              billing cycles, and manual invoices.
            </p>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
              {authError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300">Platform Admin Key</label>
            <input
              type="password"
              required
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="Paste PLATFORM_ADMIN_KEY"
              className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onExitConsole}
              className="text-xs text-slate-400 underline hover:text-slate-200"
            >
              ← Back to App Login
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 disabled:opacity-50"
            >
              {loading ? "Verifying..." : "Open Console"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              VineYard Owner Console
            </span>
            <h1 className="text-2xl font-bold text-white">
              Subscriptions, Billing Cycles &amp; Invoices
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadPlatformData(adminKey, selectedChurchId)}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                sessionStorage.removeItem(STORAGE_KEY);
                setAuthenticated(false);
                onExitConsole?.();
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium"
            >
              Lock &amp; Exit
            </button>
          </div>
        </header>

        {notice && (
          <div className="p-3 rounded-lg bg-emerald-950/70 border border-emerald-700 text-emerald-200 text-sm">
            {notice}
          </div>
        )}
        {authError && (
          <div className="p-3 rounded-lg bg-rose-950/70 border border-rose-800 text-rose-200 text-sm">
            {authError}
          </div>
        )}

        {/* Churches Subscription Overview Table */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-800/80 text-xs text-slate-300">
              <tr>
                <th className="py-3 px-4">Church</th>
                <th className="py-3 px-4">Plan</th>
                <th className="py-3 px-4">Cycle Start</th>
                <th className="py-3 px-4">Cycle End</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {churches.map((ch) => {
                const endStr = ch.billing_cycle_end ? String(ch.billing_cycle_end).slice(0, 10) : "";
                const isExpired = Boolean(endStr && endStr < todayIso && !ch.is_exempt);
                const isSelected = String(ch.id) === String(selectedChurchId);
                return (
                  <tr key={ch.id} className={isSelected ? "bg-emerald-950/30" : ""}>
                    <td className="py-3 px-4 font-medium text-white">{ch.name}</td>
                    <td className="py-3 px-4 capitalize text-slate-300">
                      {ch.plan_name || "pilot"}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300">
                      {ch.billing_cycle_start ? String(ch.billing_cycle_start).slice(0, 10) : "—"}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span className={isExpired ? "text-amber-400 font-semibold" : "text-slate-300"}>
                        {endStr || "—"}
                      </span>
                      {isExpired && (
                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800">
                          Cycle Ended
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded capitalize font-medium ${
                          ch.is_exempt
                            ? "bg-sky-950 text-sky-300 border border-sky-800"
                            : ch.billing_status === "suspended"
                            ? "bg-rose-950 text-rose-300 border border-rose-800"
                            : ch.billing_status === "past_due"
                            ? "bg-amber-950 text-amber-300 border border-amber-800"
                            : "bg-emerald-950 text-emerald-300 border border-emerald-800"
                        }`}
                      >
                        {ch.is_exempt ? "exempt" : ch.billing_status || "active"}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => selectChurchForEdit(ch.id)}
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium"
                      >
                        Manage
                      </button>
                      {!ch.is_exempt && ch.billing_status !== "suspended" && (
                        <button
                          type="button"
                          onClick={() => handleQuickSuspendChurch(ch)}
                          className="px-2.5 py-1 rounded bg-rose-900/70 hover:bg-rose-800 text-rose-100 text-xs font-medium"
                        >
                          Suspend
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Selected Church Subscription + Manual Invoice Grid */}
        {selectedChurch && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleSaveSubscription}
              className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4"
            >
              <div>
                <h2 className="text-base font-bold text-white">
                  Subscription &amp; Cycle — {selectedChurch.name}
                </h2>
                <p className="text-xs text-slate-400">
                  Control plan, billing status (including suspension when unpaid), and billing cycle
                  dates.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Plan Tier</label>
                  <select
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  >
                    <option value="pilot">Pilot</option>
                    <option value="growth">Growth</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300">Billing Status</label>
                  <select
                    value={billingStatus}
                    onChange={(e) => setBillingStatus(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  >
                    <option value="trialing">Trialing</option>
                    <option value="active">Active</option>
                    <option value="past_due">Past Due</option>
                    <option value="suspended">Suspended (Unpaid / Expired)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Billing Cycle Start
                  </label>
                  <input
                    type="date"
                    value={cycleStart}
                    onChange={(e) => setCycleStart(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Billing Cycle End
                  </label>
                  <input
                    type="date"
                    value={cycleEnd}
                    onChange={(e) => setCycleEnd(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={isExempt}
                  onChange={(e) => setIsExempt(e.target.checked)}
                />
                <span>Exempt from billing suspension/lockout</span>
              </label>

              {isExempt && (
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Exemption Reason
                  </label>
                  <input
                    type="text"
                    value={exemptionReason}
                    onChange={(e) => setExemptionReason(e.target.value)}
                    placeholder="e.g., Founding partner or pilot grant"
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                >
                  Save Subscription Changes
                </button>
              </div>
            </form>

            {/* Manual Invoice Issuer */}
            <form
              onSubmit={handleIssueInvoice}
              className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4"
            >
              <div>
                <h2 className="text-base font-bold text-white">
                  Issue Manual Invoice — {selectedChurch.name}
                </h2>
                <p className="text-xs text-slate-400">
                  Create an invoice for a trial or billing period and mark it paid once settled.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Invoice # (Optional)
                  </label>
                  <input
                    type="text"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    placeholder="Auto-generated"
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Amount</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={invoiceAmount}
                    onChange={(e) => setInvoiceAmount(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Currency</label>
                  <input
                    type="text"
                    value={invoiceCurrency}
                    onChange={(e) => setInvoiceCurrency(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Period Start</label>
                  <input
                    type="date"
                    required
                    value={periodStart}
                    onChange={(e) => setPeriodStart(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Period End</label>
                  <input
                    type="date"
                    required
                    value={periodEnd}
                    onChange={(e) => setPeriodEnd(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">Due Date</label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">Notes (Optional)</label>
                <input
                  type="text"
                  value={invoiceNotes}
                  onChange={(e) => setInvoiceNotes(e.target.value)}
                  placeholder="e.g., Monthly subscription invoice"
                  className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                >
                  Issue Invoice
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Invoices List for Selected Church */}
        {selectedChurch && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-base font-bold text-white">
              Invoices for {selectedChurch.name} ({churchInvoices.length})
            </h3>
            {churchInvoices.length === 0 ? (
              <p className="text-xs text-slate-400">No invoices issued for this church yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-800/70 text-xs text-slate-300">
                    <tr>
                      <th className="py-2.5 px-3">Invoice #</th>
                      <th className="py-2.5 px-3">Billing Period</th>
                      <th className="py-2.5 px-3">Due Date</th>
                      <th className="py-2.5 px-3">Amount</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-xs">
                    {churchInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2.5 px-3 font-mono text-white">{inv.invoice_number}</td>
                        <td className="py-2.5 px-3 text-slate-300">
                          {inv.period_start} → {inv.period_end}
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">{inv.due_date}</td>
                        <td className="py-2.5 px-3 font-semibold text-white">
                          {formatMoney(inv.amount, inv.currency || selectedChurch.currency)}
                        </td>
                        <td className="py-2.5 px-3 capitalize">{inv.status}</td>
                        <td className="py-2.5 px-3 text-right">
                          {inv.status !== "paid" ? (
                            <button
                              type="button"
                              onClick={() => handleMarkInvoicePaid(inv)}
                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                            >
                              Mark Paid
                            </button>
                          ) : (
                            <span className="text-emerald-400">Paid</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}