import React, { useMemo, useState } from "react";

export function formatMoney(amount, currency = "GHS") {
  const num = Number(amount ?? 0);
  const safeNum = Number.isFinite(num) ? num : 0;
  const formatted = safeNum.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${formatted}`;
}

function formatAmountNumber(amount) {
  const num = Number(amount ?? 0);
  const safeNum = Number.isFinite(num) ? num : 0;
  return safeNum.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function InflowArrowIcon() {
  return (
    <svg
      className="w-4 h-4 text-emerald-700"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="17" y1="7" x2="7" y2="17" />
      <polyline points="17 17 7 17 7 7" />
    </svg>
  );
}

function OutflowArrowIcon() {
  return (
    <svg
      className="w-4 h-4 text-rose-600"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="7" y1="17" x2="17" y2="7" />
      <polyline points="7 7 17 7 17 17" />
    </svg>
  );
}

function WalletCardIcon({ className = "w-4 h-4 text-white" }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <line x1="2" y1="10" x2="22" y2="10" />
    </svg>
  );
}

function CashBillIcon() {
  return (
    <svg
      className="w-4 h-4 text-emerald-700"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <circle cx="12" cy="12" r="2" />
      <path d="M6 12h.01M18 12h.01" />
    </svg>
  );
}

function MobilePhoneIcon() {
  return (
    <svg
      className="w-4 h-4 text-emerald-700"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="6" y="2" width="12" height="20" rx="2" />
      <line x1="11" y1="18" x2="13" y2="18" />
    </svg>
  );
}

function BankBuildingIcon() {
  return (
    <svg
      className="w-4 h-4 text-emerald-700"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 10l9-7 9 7" />
      <path d="M4 10h16" />
      <path d="M6 10v8M10 10v8M14 10v8M18 10v8" />
      <path d="M3 20h18" />
    </svg>
  );
}

function toIsoDate(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function FinanceTab({
  financeSummary,
  branches,
  canSwitchBranches = false,
  canWriteFinance = false,
  financeBranchFilter,
  onChangeFinanceBranchFilter,
  financePeriodPreset = "all",
  financeStartDate = "",
  financeEndDate = "",
  onChangeFinancePeriod,
  financeMsg,
  onNavigateTab,
  onOpenExpenseModal,
  getBranchCurrency,
}) {
  const [localPreset, setLocalPreset] = useState(financePeriodPreset || "all");
  const [localStartDate, setLocalStartDate] = useState(financeStartDate || "");
  const [localEndDate, setLocalEndDate] = useState(financeEndDate || "");

  const activePreset =
    typeof onChangeFinancePeriod === "function" ? financePeriodPreset : localPreset;
  const activeStart =
    typeof onChangeFinancePeriod === "function" ? financeStartDate : localStartDate;
  const activeEnd =
    typeof onChangeFinancePeriod === "function" ? financeEndDate : localEndDate;

  const currency = useMemo(() => {
    if (financeSummary?.currency) return String(financeSummary.currency).toUpperCase();
    if (financeBranchFilter && typeof getBranchCurrency === "function") {
      return getBranchCurrency(financeBranchFilter);
    }
    return "GHS";
  }, [financeSummary, financeBranchFilter, getBranchCurrency]);

  const totalInflow = Number(financeSummary?.total_inflow ?? 0);
  const totalOutflow = Number(financeSummary?.total_outflow ?? 0);
  const currentBalance = Number(
    financeSummary?.current_balance ?? totalInflow - totalOutflow
  );
  const expenseCount = Number(financeSummary?.expense_count ?? 0);

  const channels = financeSummary?.channels || {};
  const cashAmount = Number(channels?.cash?.amount ?? 0);
  const cashCount = Number(channels?.cash?.count ?? 0);
  const momoAmount = Number(channels?.mobile_money?.amount ?? 0);
  const momoCount = Number(channels?.mobile_money?.count ?? 0);
  const bankAmount = Number(channels?.bank_transfer?.amount ?? 0);
  const bankCount = Number(channels?.bank_transfer?.count ?? 0);

  function applyPreset(nextPreset) {
    const now = new Date();
    let start = "";
    let end = "";

    if (nextPreset === "today") {
      start = toIsoDate(now);
      end = toIsoDate(now);
    } else if (nextPreset === "this_week") {
      const dayOfWeek = now.getDay();
      const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      const monday = new Date(now);
      monday.setDate(now.getDate() - diffToMonday);
      start = toIsoDate(monday);
      end = toIsoDate(now);
    } else if (nextPreset === "this_month") {
      const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      start = toIsoDate(firstOfMonth);
      end = toIsoDate(now);
    } else if (nextPreset === "this_year") {
      const firstOfYear = new Date(now.getFullYear(), 0, 1);
      start = toIsoDate(firstOfYear);
      end = toIsoDate(now);
    } else if (nextPreset === "custom") {
      start = activeStart;
      end = activeEnd;
    }

    if (typeof onChangeFinancePeriod === "function") {
      onChangeFinancePeriod({
        preset: nextPreset,
        startDate: start,
        endDate: end,
      });
    } else {
      setLocalPreset(nextPreset);
      setLocalStartDate(start);
      setLocalEndDate(end);
    }
  }

  function handleCustomDateChange(nextStart, nextEnd) {
    if (typeof onChangeFinancePeriod === "function") {
      onChangeFinancePeriod({
        preset: "custom",
        startDate: nextStart,
        endDate: nextEnd,
      });
    } else {
      setLocalPreset("custom");
      setLocalStartDate(nextStart);
      setLocalEndDate(nextEnd);
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Finance</h2>
          <p className="text-sm text-emerald-800/80">
            View cash, MoMo, and bank assets, expenses, and net balance, or open Contributions and
            Expenses.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          {canSwitchBranches && typeof onChangeFinanceBranchFilter === "function" && (
            <select
              value={financeBranchFilter || ""}
              onChange={(e) => onChangeFinanceBranchFilter(e.target.value)}
              className="w-full sm:w-auto border border-emerald-200 rounded-lg px-3 py-2 text-xs sm:text-sm bg-white text-emerald-950"
            >
              <option value="">All Branches</option>
              {(branches || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Period Filter Bar */}
      <div className="bg-white rounded-xl border border-emerald-100 p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: "all", label: "All Time" },
            { key: "today", label: "Today" },
            { key: "this_week", label: "This Week" },
            { key: "this_month", label: "This Month" },
            { key: "this_year", label: "This Year" },
            { key: "custom", label: "Custom Range" },
          ].map((item) => {
            const active = activePreset === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => applyPreset(item.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  active
                    ? "bg-emerald-700 text-white"
                    : "bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100/70"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {(activePreset === "custom" || activeStart || activeEnd) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="text-emerald-800 font-medium">From</label>
            <input
              type="date"
              value={activeStart}
              onChange={(e) => handleCustomDateChange(e.target.value, activeEnd)}
              className="border border-emerald-200 rounded-lg px-2.5 py-1 text-xs bg-white text-emerald-950"
            />
            <label className="text-emerald-800 font-medium">To</label>
            <input
              type="date"
              value={activeEnd}
              onChange={(e) => handleCustomDateChange(activeStart, e.target.value)}
              className="border border-emerald-200 rounded-lg px-2.5 py-1 text-xs bg-white text-emerald-950"
            />
          </div>
        )}
      </div>

      {financeMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {financeMsg}
        </div>
      )}

      {/* Financial Overview */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-emerald-950">Financial Overview</h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Total Inflow */}
          <div className="bg-white rounded-2xl border border-emerald-100/90 p-5 flex flex-col justify-between min-h-[136px] shadow-2xs">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
                <InflowArrowIcon />
              </span>
              <span className="text-sm font-semibold text-emerald-950">Total Inflow</span>
            </div>

            <div className="mt-4 flex items-baseline gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {currency}
              </span>
              <span className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-emerald-950 leading-none">
                {formatAmountNumber(totalInflow)}
              </span>
            </div>

            <div className="mt-3 text-xs text-slate-500">Across all payment channels</div>
          </div>

          {/* Total Outflow */}
          <div className="bg-white rounded-2xl border border-emerald-100/90 p-5 flex flex-col justify-between min-h-[136px] shadow-2xs">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-rose-50 border border-rose-100 flex items-center justify-center shrink-0">
                <OutflowArrowIcon />
              </span>
              <span className="text-sm font-semibold text-emerald-950">Total Outflow</span>
            </div>

            <div className="mt-4 flex items-baseline gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {currency}
              </span>
              <span className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-emerald-950 leading-none">
                {formatAmountNumber(totalOutflow)}
              </span>
            </div>

            <div className="mt-3 text-xs text-slate-500">
              {expenseCount} posted {expenseCount === 1 ? "expense record" : "expense records"}
            </div>
          </div>

          {/* Current Balance (Dark Forest Green Hero Card) */}
          <div className="relative overflow-hidden rounded-2xl bg-[#044729] text-white p-5 flex flex-col justify-between min-h-[136px] shadow-sm">
            <svg
              className="pointer-events-none absolute -right-4 -bottom-6 w-36 h-36 text-emerald-300/15"
              viewBox="0 0 140 140"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M20 135V75C20 44.6243 44.6243 20 75 20H135"
                stroke="currentColor"
                strokeWidth="2.5"
              />
              <path
                d="M42 135V82C42 59.9086 59.9086 42 82 42H135"
                stroke="currentColor"
                strokeWidth="2.5"
              />
              <path
                d="M64 135V89C64 75.1929 75.1929 64 89 64H135"
                stroke="currentColor"
                strokeWidth="2.5"
              />
            </svg>

            <div className="relative flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                <WalletCardIcon className="w-4 h-4 text-white" />
              </span>
              <span className="text-sm font-semibold text-white">Current Balance</span>
            </div>

            <div className="relative mt-4 flex items-baseline gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-emerald-200/85">
                {currency}
              </span>
              <span className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-white leading-none">
                {formatAmountNumber(currentBalance)}
              </span>
            </div>

            <div className="relative mt-3 text-xs text-emerald-100/80">
              Available balance across all channels
            </div>
          </div>
        </div>
      </div>

      {/* Assets & Inflow Channels */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-emerald-950">Assets & Inflow Channels</h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Cash */}
          <div className="bg-white rounded-2xl border border-emerald-100/90 p-5 flex flex-col justify-between min-h-[132px] shadow-2xs">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
                <CashBillIcon />
              </span>
              <span className="text-sm font-semibold text-emerald-950">Cash</span>
            </div>

            <div className="mt-4 flex items-baseline gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {currency}
              </span>
              <span className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-emerald-950 leading-none">
                {formatAmountNumber(cashAmount)}
              </span>
            </div>

            <div className="mt-3 text-xs text-slate-500">
              {cashCount} posted {cashCount === 1 ? "entry" : "entries"}
            </div>
          </div>

          {/* Mobile Money (MoMo) */}
          <div className="bg-white rounded-2xl border border-emerald-100/90 p-5 flex flex-col justify-between min-h-[132px] shadow-2xs">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
                <MobilePhoneIcon />
              </span>
              <span className="text-sm font-semibold text-emerald-950">Mobile Money (MoMo)</span>
            </div>

            <div className="mt-4 flex items-baseline gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {currency}
              </span>
              <span className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-emerald-950 leading-none">
                {formatAmountNumber(momoAmount)}
              </span>
            </div>

            <div className="mt-3 text-xs text-slate-500">
              {momoCount} posted {momoCount === 1 ? "entry" : "entries"}
            </div>
          </div>

          {/* Bank */}
          <div className="bg-white rounded-2xl border border-emerald-100/90 p-5 flex flex-col justify-between min-h-[132px] shadow-2xs">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center shrink-0">
                <BankBuildingIcon />
              </span>
              <span className="text-sm font-semibold text-emerald-950">Bank</span>
            </div>

            <div className="mt-4 flex items-baseline gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {currency}
              </span>
              <span className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-emerald-950 leading-none">
                {formatAmountNumber(bankAmount)}
              </span>
            </div>

            <div className="mt-3 text-xs text-slate-500">
              {bankCount} posted {bankCount === 1 ? "entry" : "entries"}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-emerald-950">Quick Actions</h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-emerald-100/90 p-5 flex flex-col justify-between gap-4 shadow-2xs">
            <div>
              <h4 className="font-semibold text-base text-emerald-950">Contributions</h4>
              <p className="text-xs text-slate-500 mt-1">
                Record tithes, offerings, and pledges, issue receipts, manage categories, and void
                erroneous entries.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={() => onNavigateTab?.("contributions")}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Open Contributions
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-emerald-100/90 p-5 flex flex-col justify-between gap-4 shadow-2xs">
            <div>
              <h4 className="font-semibold text-base text-emerald-950">Expenses</h4>
              <p className="text-xs text-slate-500 mt-1">
                Track church and branch expenses across cash, MoMo, and bank channels and void
                erroneous entries.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab?.("expenses")}
                className="px-4 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-950 text-xs font-medium hover:bg-emerald-50"
              >
                View Expenses
              </button>
              {canWriteFinance && typeof onOpenExpenseModal === "function" && (
                <button
                  type="button"
                  onClick={onOpenExpenseModal}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  Record Expense
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}