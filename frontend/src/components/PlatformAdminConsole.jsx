import React, { useEffect, useMemo, useState } from "react";
import { formatMoney } from "./FinanceTab";

const STORAGE_KEY = "vy_platform_admin_key";

const PLAN_PRICING = {
  pilot: {
    label: "Pilot",
    includedBranches: 1,
    extraThreshold: null,
    prices: { monthly: 0, quarterly: 0, annually: 0 },
    extraRates: { monthly: 0, quarterly: 0, annually: 0 },
    trialDays: 30,
  },
  trial: {
    label: "Trial",
    includedBranches: 1,
    extraThreshold: null,
    prices: { monthly: 0, quarterly: 0, annually: 0 },
    extraRates: { monthly: 0, quarterly: 0, annually: 0 },
    trialDays: 14,
  },
  growth: {
    label: "Growth (1-4 branches)",
    includedBranches: 4,
    extraThreshold: null,
    prices: { monthly: 150, quarterly: 400, annually: 1500 },
    extraRates: { monthly: 0, quarterly: 0, annually: 0 },
    trialDays: 14,
  },
  enterprise: {
    label: "Enterprise (5-10 branches)",
    includedBranches: 10,
    extraThreshold: 10,
    prices: { monthly: 200, quarterly: 500, annually: 2000 },
    extraRates: { monthly: 20, quarterly: 50, annually: 100 },
    trialDays: 14,
  },
};

const CYCLE_MONTHS = {
  monthly: 1,
  quarterly: 3,
  annually: 12,
};

function VineYardLogoBadge({ size = 38 }) {
  const [imgFailed, setImgFailed] = useState(false);
  const logoSrc =
    typeof window !== "undefined" ? `${window.location.origin}/favicon.jpeg` : "/favicon.jpeg";

  if (imgFailed) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        style={{ width: size, height: size }}
        className="shrink-0 rounded-lg"
      >
        <rect width="40" height="40" rx="10" fill="#0d3b22" />
        <path
          d="M20 9C15.2 9 12 12.8 12 17.6C12 23 20 31 20 31C20 31 28 23 28 17.6C28 12.8 24.8 9 20 9Z"
          fill="#ecfdf5"
        />
        <path
          d="M10 23C16 23 24 19 30 14"
          stroke="#d49b27"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return (
    <img
      src={logoSrc}
      alt="The VineYard logo"
      width={size}
      height={size}
      onError={() => setImgFailed(true)}
      style={{ width: size, height: size }}
      className="shrink-0 rounded-lg object-cover border border-emerald-900/20"
    />
  );
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function addMonthsIso(startIso, months) {
  if (!startIso) return "";
  const parts = String(startIso).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return "";
  const [year, month, day] = parts;
  const idx = month - 1 + Number(months || 1);
  const nextYear = year + Math.floor(idx / 12);
  const nextMonth = (idx % 12) + 1;
  const maxDay = new Date(nextYear, nextMonth, 0).getDate();
  const safeDay = Math.min(day, maxDay);
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(safeDay).padStart(2, "0")}`;
}

function addDaysIso(startIso, days) {
  const base = startIso ? new Date(`${startIso}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return "";
  base.setDate(base.getDate() + Number(days || 0));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function computeCycleEnd(planKey, cycleKey, startIso) {
  if (!startIso) return "";
  if (planKey === "trial") {
    return addDaysIso(startIso, PLAN_PRICING.trial.trialDays);
  }
  return addMonthsIso(startIso, CYCLE_MONTHS[cycleKey] || 1);
}

function resolveEffectivePlan(planKey, activeBranches) {
  const normalized = (planKey || "pilot").toLowerCase();
  if (normalized === "growth" && Number(activeBranches || 0) >= 5) {
    return "enterprise";
  }
  return normalized;
}

function getExtraBranchCount(planKey, activeBranches) {
  const effectivePlan = resolveEffectivePlan(planKey, activeBranches);
  const spec = PLAN_PRICING[effectivePlan] || PLAN_PRICING.pilot;
  if (spec.extraThreshold === null || spec.extraThreshold === undefined) {
    return 0;
  }
  return Math.max(0, Number(activeBranches || 0) - Number(spec.extraThreshold));
}

function getExtraBranchRate(planKey, cycleKey, activeBranches = 0) {
  const effectivePlan = resolveEffectivePlan(planKey, activeBranches);
  const spec = PLAN_PRICING[effectivePlan] || PLAN_PRICING.pilot;
  if (spec.extraThreshold === null || spec.extraThreshold === undefined) {
    return 0;
  }
  return Number(spec.extraRates?.[cycleKey] ?? 0);
}

function computeConfiguredPrice(planKey, cycleKey, activeBranches) {
  const effectivePlan = resolveEffectivePlan(planKey, activeBranches);
  const spec = PLAN_PRICING[effectivePlan] || PLAN_PRICING.pilot;
  const base = Number(spec.prices?.[cycleKey] ?? 0);
  const extraCount = getExtraBranchCount(effectivePlan, activeBranches);
  const extraRate = getExtraBranchRate(effectivePlan, cycleKey, activeBranches);
  return (base + extraCount * extraRate).toFixed(2);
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
  const [billingCycle, setBillingCycle] = useState("monthly");
  const [billingStatus, setBillingStatus] = useState("trialing");
  const [cycleStart, setCycleStart] = useState("");
  const [cycleEnd, setCycleEnd] = useState("");
  const [autoCalcCycle, setAutoCalcCycle] = useState(true);
  const [isExempt, setIsExempt] = useState(false);
  const [exemptionReason, setExemptionReason] = useState("");

  // Invoice form state
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [periodStart, setPeriodStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [periodEnd, setPeriodEnd] = useState(() =>
    addMonthsIso(new Date().toISOString().slice(0, 10), 1)
  );
  const [dueDate, setDueDate] = useState(() =>
    addDaysIso(new Date().toISOString().slice(0, 10), 7)
  );
  const [invoiceAmount, setInvoiceAmount] = useState("0.00");
  const [invoiceCurrency, setInvoiceCurrency] = useState("GHS");
  const [invoiceNotes, setInvoiceNotes] = useState("");

  // Preview & Share Modal state
  const [previewInvoice, setPreviewInvoice] = useState(null);
  const [recipientContact, setRecipientContact] = useState("");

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
    const branchCount = ch.active_branch_count ?? 1;
    const pKey = resolveEffectivePlan(ch.plan_name || "pilot", branchCount);
    const cKey = ch.billing_cycle || "monthly";
    const sDate = ch.billing_cycle_start ? String(ch.billing_cycle_start).slice(0, 10) : "";
    const eDate = ch.billing_cycle_end
      ? String(ch.billing_cycle_end).slice(0, 10)
      : computeCycleEnd(pKey, cKey, sDate);

    setPlanName(pKey);
    setBillingCycle(cKey);
    setBillingStatus(ch.billing_status || "trialing");
    setCycleStart(sDate);
    setCycleEnd(eDate);
    setIsExempt(Boolean(ch.is_exempt));
    setExemptionReason(ch.exemption_reason || "");
    setInvoiceCurrency((ch.currency || "GHS").toUpperCase());
    setPeriodStart(sDate || new Date().toISOString().slice(0, 10));
    setPeriodEnd(eDate || computeCycleEnd(pKey, cKey, new Date().toISOString().slice(0, 10)));
    setDueDate(addDaysIso(sDate || new Date().toISOString().slice(0, 10), 7));
    setInvoiceAmount(computeConfiguredPrice(pKey, cKey, branchCount));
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
    const activeCount = selectedChurch?.active_branch_count ?? 1;
    const effectivePlan = resolveEffectivePlan(planName, activeCount);
    try {
      await platformFetch(`/api/platform/churches/${selectedChurchId}/subscription`, {
        method: "PATCH",
        body: JSON.stringify({
          plan_name: effectivePlan,
          billing_cycle: billingCycle,
          billing_status: billingStatus,
          billing_cycle_start: cycleStart || null,
          billing_cycle_end: autoCalcCycle ? null : cycleEnd || null,
          auto_calculate_cycle: autoCalcCycle,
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
    const activeCount = selectedChurch?.active_branch_count ?? 1;
    const effectivePlan = resolveEffectivePlan(planName, activeCount);
    try {
      const created = await platformFetch("/api/platform/invoices", {
        method: "POST",
        body: JSON.stringify({
          church_id: selectedChurchId,
          invoice_number: invoiceNumber.trim() || undefined,
          plan_name: effectivePlan,
          billing_cycle: billingCycle,
          amount: Number(invoiceAmount),
          currency: invoiceCurrency.trim().toUpperCase() || "GHS",
          period_start: periodStart,
          period_end: periodEnd,
          due_date: dueDate,
          status: "issued",
          notes: invoiceNotes.trim() || null,
        }),
      });
      setInvoiceNumber("");
      setInvoiceNotes("");
      setNotice(`Issued invoice ${created.invoice_number}. Preview, print PDF, or share below.`);
      setRecipientContact(created.church_contact || "");
      setPreviewInvoice(created);
      await loadPlatformData(adminKey, selectedChurchId);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleIssueDraftInvoice(inv) {
    if (!inv?.id) return;
    setNotice("");
    setAuthError("");
    try {
      const updated = await platformFetch(`/api/platform/invoices/${inv.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "issued",
          advance_billing_cycle: false,
        }),
      });
      setRecipientContact(updated.church_contact || "");
      setPreviewInvoice(updated);
      setNotice(`Invoice ${updated.invoice_number} is now issued.`);
      await loadPlatformData(adminKey, String(inv.church_id));
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function handleMarkInvoicePaid(inv) {
    if (!inv?.id) return;
    setNotice("");
    setAuthError("");
    try {
      const updated = await platformFetch(`/api/platform/invoices/${inv.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: "paid",
          advance_billing_cycle: true,
        }),
      });
      if (previewInvoice && String(previewInvoice.id) === String(inv.id)) {
        setPreviewInvoice(updated);
      }
      setNotice(`Invoice ${inv.invoice_number} marked paid and church billing cycle updated.`);
      await loadPlatformData(adminKey, String(inv.church_id));
    } catch (err) {
      setAuthError(err.message);
    }
  }

  function resolveInvoiceCustomerInfo(inv) {
    const matchingChurch = churches.find((c) => String(c.id) === String(inv.church_id));
    return {
      name: inv.church_name || matchingChurch?.name || "Church",
      address: inv.church_address || matchingChurch?.address || "Not specified",
      contact: inv.church_contact || matchingChurch?.contact || "Not specified",
    };
  }

  function formatInvoiceShareText(inv) {
    const customer = resolveInvoiceCustomerInfo(inv);
    const formattedAmt = formatMoney(inv.amount, inv.currency || "GHS");
    return [
      `MS Technologies — Invoice ${inv.invoice_number}`,
      `Invoice to: "${customer.name}"`,
      `Address: ${customer.address}`,
      `Contact: ${customer.contact}`,
      `Plan: ${String(inv.plan_name || "pilot").toUpperCase()} (${inv.billing_cycle || "monthly"})`,
      `Billing Period: ${inv.period_start} to ${inv.period_end}`,
      `Due Date: ${inv.due_date}`,
      `Amount Due: ${formattedAmt}`,
      `Status: ${String(inv.status || "issued").toUpperCase()}`,
      inv.notes ? `Notes: ${inv.notes}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  function handlePrintInvoicePdf(inv) {
    if (!inv) return;
    const customer = resolveInvoiceCustomerInfo(inv);
    const formattedAmt = escapeHtml(formatMoney(inv.amount, inv.currency || "GHS"));
    const logoUrl = escapeHtml(`${window.location.origin}/favicon.jpeg`);
    const extraRate = getExtraBranchRate(
      inv.plan_name,
      inv.billing_cycle,
      inv.active_branch_count ?? 1
    );
    const printWin = window.open("", "_blank", "width=820,height=920");
    if (!printWin) {
      setNotice("Pop-up blocked. Allow pop-ups to preview or save the invoice as PDF.");
      return;
    }

    printWin.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Invoice ${escapeHtml(inv.invoice_number)} - MS Technologies</title>
          <style>
            @page { size: A4 portrait; margin: 14mm; }
            * { box-sizing: border-box; }
            body {
              margin: 0;
              padding: 20px;
              font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
              background: #f8fafc;
              color: #0f172a;
            }
            .actions-bar {
              max-width: 740px;
              margin: 0 auto 14px;
              display: flex;
              justify-content: flex-end;
              gap: 10px;
            }
            .actions-bar button {
              background: #059669;
              color: #fff;
              border: none;
              border-radius: 8px;
              padding: 8px 16px;
              font-size: 13px;
              font-weight: 600;
              cursor: pointer;
            }
            .invoice-sheet {
              max-width: 740px;
              margin: 0 auto;
              background: #ffffff;
              border: 1px solid #cbd5e1;
              border-radius: 12px;
              padding: 28px;
            }
            .header-row {
              display: flex;
              justify-content: space-between;
              align-items: center;
              gap: 20px;
              border-bottom: 2px solid #e2e8f0;
              padding-bottom: 18px;
            }
            .vendor-name {
              font-size: 20px;
              font-weight: 800;
              color: #0f172a;
            }
            .vendor-sub {
              font-size: 12px;
              color: #475569;
              margin-top: 2px;
            }
            .product-block {
              display: flex;
              align-items: center;
              gap: 10px;
              text-align: right;
            }
            .product-name {
              font-size: 15px;
              font-weight: 700;
              color: #064e3b;
            }
            .vineyard-logo {
              width: 40px;
              height: 40px;
              border-radius: 10px;
              object-fit: cover;
              border: 1px solid #d1fae5;
            }
            .invoice-to-box {
              margin-top: 16px;
              padding: 12px 14px;
              border: 1px solid #e2e8f0;
              border-radius: 8px;
              background: #ffffff;
              font-size: 12px;
            }
            .invoice-to-title {
              font-size: 13px;
              font-weight: 700;
              color: #0f172a;
            }
            .invoice-to-line {
              color: #334155;
              margin-top: 3px;
            }
            .meta-grid {
              display: grid;
              grid-template-columns: repeat(3, 1fr);
              gap: 12px;
              margin-top: 14px;
              background: #f8fafc;
              padding: 14px;
              border-radius: 8px;
              font-size: 12px;
            }
            .meta-label { color: #64748b; font-size: 11px; }
            .meta-val { font-weight: 600; color: #0f172a; margin-top: 2px; text-transform: capitalize; }
            table {
              width: 100%;
              border-collapse: collapse;
              margin-top: 20px;
              font-size: 13px;
            }
            th, td {
              padding: 10px 12px;
              border-bottom: 1px solid #e2e8f0;
              text-align: left;
            }
            th { background: #ecfdf5; color: #064e3b; font-size: 12px; }
            .total-row td {
              font-size: 16px;
              font-weight: 800;
              border-top: 2px solid #064e3b;
              border-bottom: none;
              color: #064e3b;
            }
            @media print {
              body { background: #fff; padding: 0; }
              .actions-bar { display: none !important; }
              .invoice-sheet { border: none; padding: 0; }
            }
          </style>
        </head>
        <body>
          <div class="actions-bar">
            <button type="button" onclick="window.print()">Print / Save as PDF</button>
          </div>
          <div class="invoice-sheet">
            <div class="header-row">
              <div>
                <div class="vendor-name">MS Technologies</div>
                <div class="vendor-sub">Invoice #${escapeHtml(inv.invoice_number)} • Issued ${escapeHtml(
                  String(inv.issued_at || inv.created_at || "").slice(0, 10) || todayIso
                )}</div>
              </div>
              <div class="product-block">
                <div class="product-name">The VineYard</div>
                <img src="${logoUrl}" alt="The VineYard logo" class="vineyard-logo" />
              </div>
            </div>

            <div class="invoice-to-box">
              <div class="invoice-to-title">Invoice to: &quot;${escapeHtml(customer.name)}&quot;</div>
              <div class="invoice-to-line"><strong>Address:</strong> ${escapeHtml(customer.address)}</div>
              <div class="invoice-to-line"><strong>Contact:</strong> ${escapeHtml(customer.contact)}</div>
            </div>

            <div class="meta-grid">
              <div>
                <div class="meta-label">Billing Period</div>
                <div class="meta-val">${escapeHtml(inv.period_start)} → ${escapeHtml(inv.period_end)}</div>
              </div>
              <div>
                <div class="meta-label">Due Date</div>
                <div class="meta-val">${escapeHtml(inv.due_date)}</div>
              </div>
              <div>
                <div class="meta-label">Status</div>
                <div class="meta-val">${escapeHtml(inv.status)}</div>
              </div>
            </div>

            <table>
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Cycle</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>${escapeHtml(inv.plan_name)}</strong> subscription (${escapeHtml(
                      inv.active_branch_count ?? 1
                    )} branch(es)${
                      (inv.extra_branches ?? 0) > 0
                        ? `, +${escapeHtml(inv.extra_branches)} extra (>10 branches) @ GHS ${escapeHtml(extraRate)}`
                        : ""
                    })
                    ${inv.notes ? `<div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(inv.notes)}</div>` : ""}
                  </td>
                  <td style="text-transform:capitalize;">${escapeHtml(inv.billing_cycle || "monthly")}</td>
                  <td>${formattedAmt}</td>
                </tr>
                <tr class="total-row">
                  <td colspan="2">Total Due</td>
                  <td>${formattedAmt}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <script>
            (function () {
              var logo = document.querySelector("img.vineyard-logo");
              function trigger() {
                setTimeout(function () { window.print(); }, 200);
              }
              if (!logo || logo.complete) {
                trigger();
              } else {
                logo.addEventListener("load", trigger);
                logo.addEventListener("error", trigger);
                setTimeout(trigger, 2500);
              }
            })();
          </script>
        </body>
      </html>
    `);
    printWin.document.close();
  }

  async function handleCopyInvoiceSummary(inv) {
    const text = formatInvoiceShareText(inv);
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`Copied invoice ${inv.invoice_number} details to clipboard.`);
    } catch {
      setNotice(text);
    }
  }

  function handleShareViaWhatsApp(inv) {
    const text = formatInvoiceShareText(inv);
    const digitsOnly = (recipientContact || "").replace(/[^\d]/g, "");
    const url = digitsOnly
      ? `https://wa.me/${digitsOnly}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function handleShareViaEmail(inv) {
    const customer = resolveInvoiceCustomerInfo(inv);
    const subject = encodeURIComponent(
      `MS Technologies Invoice ${inv.invoice_number} — ${customer.name}`
    );
    const body = encodeURIComponent(formatInvoiceShareText(inv));
    const to = encodeURIComponent((recipientContact || "").trim());
    window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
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
              MS Technologies • VineYard Platform Owner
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
          <div className="flex items-center gap-3">
            <VineYardLogoBadge size={40} />
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                MS Technologies • The VineYard Platform Console
              </span>
              <h1 className="text-2xl font-bold text-white">
                Subscriptions, Billing Cycles &amp; Invoices
              </h1>
            </div>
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
                <th className="py-3 px-4">Plan &amp; Cycle</th>
                <th className="py-3 px-4">Branches</th>
                <th className="py-3 px-4">Cycle Start</th>
                <th className="py-3 px-4">Cycle End</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {churches.map((ch) => {
                const endStr = ch.billing_cycle_end
                  ? String(ch.billing_cycle_end).slice(0, 10)
                  : "";
                const isExpired = Boolean(endStr && endStr < todayIso && !ch.is_exempt);
                const isSelected = String(ch.id) === String(selectedChurchId);
                return (
                  <tr key={ch.id} className={isSelected ? "bg-emerald-950/30" : ""}>
                    <td className="py-3 px-4 font-medium text-white">{ch.name}</td>
                    <td className="py-3 px-4 text-xs text-slate-300 capitalize">
                      {ch.plan_name || "pilot"} • {ch.billing_cycle || "monthly"}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300">
                      {ch.active_branch_count ?? 1}
                      {(ch.extra_branches ?? 0) > 0 ? ` (+${ch.extra_branches} extra >10)` : ""}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300">
                      {ch.billing_cycle_start ? String(ch.billing_cycle_start).slice(0, 10) : "—"}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={isExpired ? "text-amber-400 font-semibold" : "text-slate-300"}
                      >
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
                        {ch.is_exempt ? "exempt" : ch.billing_status || "trialing"}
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
                  Branches in DB: <strong>{selectedChurch.active_branch_count ?? 1}</strong> •
                  Auto-calculated total:{" "}
                  <strong>
                    {formatMoney(
                      computeConfiguredPrice(
                        planName,
                        billingCycle,
                        selectedChurch.active_branch_count ?? 1
                      ),
                      selectedChurch.currency || "GHS"
                    )}
                  </strong>
                  {resolveEffectivePlan(planName, selectedChurch.active_branch_count ?? 1) ===
                    "enterprise" &&
                    getExtraBranchCount(planName, selectedChurch.active_branch_count ?? 1) > 0 && (
                      <span>
                        {" "}
                        (+{getExtraBranchCount(planName, selectedChurch.active_branch_count ?? 1)}{" "}
                        extra &gt;10 @{" "}
                        {getExtraBranchRate(
                          planName,
                          billingCycle,
                          selectedChurch.active_branch_count ?? 1
                        )}{" "}
                        GHS each)
                      </span>
                    )}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300">Plan</label>
                  <select
                    value={planName}
                    onChange={(e) => {
                      const nextPlan = e.target.value;
                      const effectivePlan = resolveEffectivePlan(
                        nextPlan,
                        selectedChurch.active_branch_count ?? 1
                      );
                      setPlanName(effectivePlan);
                      if (autoCalcCycle && cycleStart) {
                        setCycleEnd(computeCycleEnd(effectivePlan, billingCycle, cycleStart));
                      }
                      setInvoiceAmount(
                        computeConfiguredPrice(
                          effectivePlan,
                          billingCycle,
                          selectedChurch.active_branch_count ?? 1
                        )
                      );
                    }}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  >
                    <option value="pilot">Pilot (0)</option>
                    <option value="trial">Trial (0)</option>
                    <option value="growth">Growth (1-4 branches)</option>
                    <option value="enterprise">Enterprise (5-10 branches)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300">Billing Cycle</label>
                  <select
                    value={billingCycle}
                    onChange={(e) => {
                      const nextCycle = e.target.value;
                      setBillingCycle(nextCycle);
                      if (autoCalcCycle && cycleStart) {
                        setCycleEnd(computeCycleEnd(planName, nextCycle, cycleStart));
                      }
                      setInvoiceAmount(
                        computeConfiguredPrice(
                          planName,
                          nextCycle,
                          selectedChurch.active_branch_count ?? 1
                        )
                      );
                    }}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="annually">Annually</option>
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
                    <option value="past_due">Past-Due</option>
                    <option value="suspended">Suspended</option>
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
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setCycleStart(nextStart);
                      if (autoCalcCycle) {
                        setCycleEnd(computeCycleEnd(planName, billingCycle, nextStart));
                      }
                    }}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Billing Cycle End
                  </label>
                  <input
                    type="date"
                    disabled={autoCalcCycle}
                    value={cycleEnd}
                    onChange={(e) => setCycleEnd(e.target.value)}
                    className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white disabled:opacity-60"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={autoCalcCycle}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAutoCalcCycle(checked);
                    if (checked && cycleStart) {
                      setCycleEnd(computeCycleEnd(planName, billingCycle, cycleStart));
                    }
                  }}
                />
                <span>Auto-calculate cycle end from DB dates, plan &amp; billing cycle</span>
              </label>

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
                  Drafts are also auto-generated 3 days before due dates for you to review and
                  issue.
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
                    min="0"
                    required
                    value={invoiceAmount}
                    onChange={(e) => setInvoiceAmount(e.target.value)}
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
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setPeriodStart(nextStart);
                      setPeriodEnd(computeCycleEnd(planName, billingCycle, nextStart));
                    }}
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
                  Issue &amp; Preview Invoice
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
                      <th className="py-2.5 px-3">Plan &amp; Cycle</th>
                      <th className="py-2.5 px-3">Billing Period</th>
                      <th className="py-2.5 px-3">Due Date</th>
                      <th className="py-2.5 px-3">Amount</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800 text-xs">
                    {churchInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2.5 px-3 font-mono text-white">{inv.invoice_number}</td>
                        <td className="py-2.5 px-3 text-slate-300 capitalize">
                          {inv.plan_name} • {inv.billing_cycle || "monthly"}
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">
                          {inv.period_start} → {inv.period_end}
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">{inv.due_date}</td>
                        <td className="py-2.5 px-3 font-semibold text-white">
                          {formatMoney(inv.amount, inv.currency || selectedChurch.currency)}
                        </td>
                        <td className="py-2.5 px-3 capitalize">{inv.status}</td>
                        <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              const info = resolveInvoiceCustomerInfo(inv);
                              setRecipientContact(
                                info.contact !== "Not specified" ? info.contact : ""
                              );
                              setPreviewInvoice(inv);
                            }}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
                          >
                            Preview / Share
                          </button>
                          {inv.status === "draft" && (
                            <button
                              type="button"
                              onClick={() => handleIssueDraftInvoice(inv)}
                              className="px-2.5 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white font-medium"
                            >
                              Issue Invoice
                            </button>
                          )}
                          {inv.status !== "paid" && (
                            <button
                              type="button"
                              onClick={() => handleMarkInvoicePaid(inv)}
                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                            >
                              Mark Paid
                            </button>
                          )}
                          {inv.status === "paid" && (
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

        {/* Invoice Preview, PDF Print & Share Modal */}
        {previewInvoice && (() => {
          const customer = resolveInvoiceCustomerInfo(previewInvoice);
          return (
            <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
              <div className="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
                {/* Company on Left, The VineYard + Logo on Right */}
                <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-4">
                  <div>
                    <div className="text-xl font-extrabold tracking-tight text-slate-950">
                      MS Technologies
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      Invoice #{previewInvoice.invoice_number} • Issued{" "}
                      {String(previewInvoice.issued_at || previewInvoice.created_at || "").slice(
                        0,
                        10
                      ) || todayIso}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-sm font-bold text-emerald-950">The VineYard</span>
                    <VineYardLogoBadge size={38} />
                  </div>
                </div>

                {/* Invoice To: Church Name, Address & Contact */}
                <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-1 text-xs">
                  <div className="text-sm font-bold text-slate-950">
                    Invoice to: &quot;{customer.name}&quot;
                  </div>
                  <div className="text-slate-700">
                    <span className="font-semibold text-slate-800">Address:</span>{" "}
                    {customer.address}
                  </div>
                  <div className="text-slate-700">
                    <span className="font-semibold text-slate-800">Contact:</span>{" "}
                    {customer.contact}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 rounded-xl p-3.5 text-xs">
                  <div>
                    <span className="text-slate-500 block">Plan &amp; Cycle</span>
                    <span className="font-semibold text-slate-900 capitalize">
                      {previewInvoice.plan_name} ({previewInvoice.billing_cycle || "monthly"})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Billing Cycle Period</span>
                    <span className="font-semibold text-slate-900">
                      {previewInvoice.period_start} → {previewInvoice.period_end}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Due Date / Status</span>
                    <span className="font-semibold text-slate-900 capitalize">
                      {previewInvoice.due_date} • {previewInvoice.status}
                    </span>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden text-sm">
                  <table className="w-full text-left">
                    <thead className="bg-emerald-50 text-xs text-emerald-950">
                      <tr>
                        <th className="py-2.5 px-4">Item</th>
                        <th className="py-2.5 px-4 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-t border-slate-100">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 capitalize">
                            {previewInvoice.plan_name} Subscription —{" "}
                            {previewInvoice.billing_cycle || "monthly"}
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            Branches: {previewInvoice.active_branch_count ?? 1}
                            {(previewInvoice.extra_branches ?? 0) > 0
                              ? ` (+${previewInvoice.extra_branches} extra >10 branches @ ${getExtraBranchRate(
                                  previewInvoice.plan_name,
                                  previewInvoice.billing_cycle,
                                  previewInvoice.active_branch_count ?? 1
                                )} each)`
                              : ""}
                          </div>
                          {previewInvoice.notes && (
                            <div className="text-xs text-slate-500 mt-0.5">
                              {previewInvoice.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-950">
                          {formatMoney(previewInvoice.amount, previewInvoice.currency || "GHS")}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Share with Contacts */}
                <div className="space-y-2 border-t border-slate-200 pt-4">
                  <label
                    htmlFor="invoice-contact-input"
                    className="block text-xs font-semibold text-slate-800"
                  >
                    Share with Contact (Phone / WhatsApp or Email — Optional)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      id="invoice-contact-input"
                      type="text"
                      value={recipientContact}
                      onChange={(e) => setRecipientContact(e.target.value)}
                      placeholder="e.g., +233... or billing@church.org"
                      className="flex-1 min-w-[200px] border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => handleShareViaWhatsApp(previewInvoice)}
                      className="px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium"
                    >
                      Share WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShareViaEmail(previewInvoice)}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-medium"
                    >
                      Share Email
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyInvoiceSummary(previewInvoice)}
                      className="px-3 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-medium"
                    >
                      Copy Text
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPreviewInvoice(null)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Close Preview
                  </button>
                  <div className="flex items-center gap-2">
                    {previewInvoice.status === "draft" && (
                      <button
                        type="button"
                        onClick={() => handleIssueDraftInvoice(previewInvoice)}
                        className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-medium"
                      >
                        Issue Invoice
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handlePrintInvoicePdf(previewInvoice)}
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                    >
                      Print / Save as PDF
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}