import React, { useMemo, useState } from "react";

export function formatMoney(amount, currency = "GHS", locale = "en-US") {
  const num = Number(amount);
  const safeNum = Number.isFinite(num) ? num : 0;
  const formattedNumber = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeNum);
  const code = (currency || "").toString().trim().toUpperCase();
  return code ? `${code} ${formattedNumber}` : formattedNumber;
}

function toIsoDateLocal(dateObj = new Date()) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, "0");
  const day = String(dateObj.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function resolveFinanceDateRange(preset, customStart = "", customEnd = "", now = new Date()) {
  const cleanPreset = String(preset || "all").toLowerCase();
  const todayStr = toIsoDateLocal(now);

  if (cleanPreset === "today") {
    return { startDate: todayStr, endDate: todayStr };
  }

  if (cleanPreset === "this_week") {
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
    const endOfWeek = new Date(
      startOfWeek.getFullYear(),
      startOfWeek.getMonth(),
      startOfWeek.getDate() + 6
    );
    return {
      startDate: toIsoDateLocal(startOfWeek),
      endDate: toIsoDateLocal(endOfWeek),
    };
  }

  if (cleanPreset === "this_month") {
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    return {
      startDate: toIsoDateLocal(startOfMonth),
      endDate: todayStr,
    };
  }

  if (cleanPreset === "this_year") {
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    return {
      startDate: toIsoDateLocal(startOfYear),
      endDate: todayStr,
    };
  }

  if (cleanPreset === "custom") {
    return {
      startDate: customStart || "",
      endDate: customEnd || "",
    };
  }

  return { startDate: "", endDate: "" };
}

export default function FinanceTab({
  financeSummary,
  branches,
  canSwitchBranches,
  canWriteFinance,
  financeBranchFilter,
  onChangeFinanceBranchFilter,
  financePeriodPreset,
  financeStartDate,
  financeEndDate,
  onChangeFinancePeriod,
  financeMsg,
  onNavigateTab,
  onOpenExpenseModal,
  getBranchCurrency,
}) {
  const [localPreset, setLocalPreset] = useState("all");
  const [localStartDate, setLocalStartDate] = useState("");
  const [localEndDate, setLocalEndDate] = useState("");

  const activePreset = financePeriodPreset !== undefined ? financePeriodPreset : localPreset;
  const activeStartDate = financeStartDate !== undefined ? financeStartDate : localStartDate;
  const activeEndDate = financeEndDate !== undefined ? financeEndDate : localEndDate;

  const emitPeriodChange = (nextPreset, nextStart, nextEnd) => {
    setLocalPreset(nextPreset);
    setLocalStartDate(nextStart);
    setLocalEndDate(nextEnd);
    onChangeFinancePeriod?.({
      preset: nextPreset,
      startDate: nextStart,
      endDate: nextEnd,
    });
  };

  const handlePresetChange = (nextPreset) => {
    if (nextPreset === "custom") {
      const fallbackStart = activeStartDate || toIsoDateLocal();
      const fallbackEnd = activeEndDate || toIsoDateLocal();
      emitPeriodChange("custom", fallbackStart, fallbackEnd);
      return;
    }
    const { startDate, endDate } = resolveFinanceDateRange(
      nextPreset,
      activeStartDate,
      activeEndDate
    );
    emitPeriodChange(nextPreset, startDate, endDate);
  };

  const handleCustomStartChange = (val) => {
    const nextEnd = activeEndDate && val && val > activeEndDate ? val : activeEndDate;
    emitPeriodChange("custom", val, nextEnd);
  };

  const handleCustomEndChange = (val) => {
    const nextStart = activeStartDate && val && val < activeStartDate ? val : activeStartDate;
    emitPeriodChange("custom", nextStart, val);
  };

  const currency = useMemo(() => {
    if (financeSummary?.currency) return String(financeSummary.currency).toUpperCase();
    if (financeBranchFilter && typeof getBranchCurrency === "function") {
      return getBranchCurrency(financeBranchFilter);
    }
    return "GHS";
  }, [financeSummary, financeBranchFilter, getBranchCurrency]);

  const assetCards = useMemo(() => {
    if (Array.isArray(financeSummary?.assets) && financeSummary.assets.length > 0) {
      return financeSummary.assets;
    }
    return [
      { key: "cash", label: "Cash", amount: financeSummary?.cash_total || "0.00", count: 0 },
      {
        key: "mobile_money",
        label: "Mobile Money (MoMo)",
        amount: financeSummary?.momo_total || "0.00",
        count: 0,
      },
      {
        key: "bank_transfer",
        label: "Bank",
        amount: financeSummary?.bank_total || "0.00",
        count: 0,
      },
    ];
  }, [financeSummary]);

  const totalInflow = financeSummary?.total_inflow ?? "0.00";
  const totalOutflow = financeSummary?.total_outflow ?? financeSummary?.expenses_total ?? "0.00";
  const currentBalance = financeSummary?.current_balance ?? "0.00";
  const isNegativeBalance = Number(currentBalance) < 0;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Finance</h2>
          <p className="text-sm text-emerald-800/80">
            View cash, MoMo, and bank assets, expenses, and net balance, or open Contributions and
            Expenses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <label htmlFor="finance-period-select" className="text-xs font-medium text-emerald-900">
              Period:
            </label>
            <select
              id="finance-period-select"
              aria-label="Filter finance by period"
              value={activePreset}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white text-emerald-950"
            >
              <option value="all">All Time</option>
              <option value="today">Today</option>
              <option value="this_week">This Week</option>
              <option value="this_month">This Month</option>
              <option value="this_year">This Year</option>
              <option value="custom">Custom Dates</option>
            </select>
          </div>

          {canSwitchBranches && (
            <select
              aria-label="Filter finance by branch"
              value={financeBranchFilter}
              onChange={(e) => onChangeFinanceBranchFilter(e.target.value)}
              className="border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white text-emerald-950"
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

      {(activePreset === "custom" || activeStartDate || activeEndDate) && (
        <div className="bg-white rounded-xl border border-emerald-100 px-4 py-3 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="finance-start-date" className="block text-xs font-medium text-emerald-800">
              From Date
            </label>
            <input
              id="finance-start-date"
              type="date"
              value={activeStartDate}
              onChange={(e) => handleCustomStartChange(e.target.value)}
              className="mt-1 border border-emerald-200 rounded-lg px-3 py-1.5 text-xs sm:text-sm bg-white text-emerald-950"
            />
          </div>

          <div>
            <label htmlFor="finance-end-date" className="block text-xs font-medium text-emerald-800">
              To Date
            </label>
            <input
              id="finance-end-date"
              type="date"
              value={activeEndDate}
              onChange={(e) => handleCustomEndChange(e.target.value)}
              className="mt-1 border border-emerald-200 rounded-lg px-3 py-1.5 text-xs sm:text-sm bg-white text-emerald-950"
            />
          </div>

          {(activeStartDate || activeEndDate || activePreset !== "all") && (
            <button
              type="button"
              onClick={() => emitPeriodChange("all", "", "")}
              className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium text-emerald-800 hover:bg-emerald-50"
            >
              Reset Period
            </button>
          )}
        </div>
      )}

      {financeMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {financeMsg}
        </div>
      )}

      {/* Quick Navigation to Contributions & Expenses */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab("contributions")}
          className="text-left bg-white rounded-xl border border-emerald-200 p-5 hover:border-emerald-400 hover:bg-emerald-50/40 transition flex items-center justify-between gap-3"
        >
          <div>
            <div className="text-base font-bold text-emerald-950">Contributions</div>
            <p className="text-xs text-emerald-800/80 mt-0.5">
              View giving records, issue receipts, manage categories, and record contributions.
            </p>
          </div>
          <span className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-600 text-white shrink-0">
            Open Contributions →
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab("expenses")}
          className="text-left bg-white rounded-xl border border-emerald-200 p-5 hover:border-emerald-400 hover:bg-emerald-50/40 transition flex items-center justify-between gap-3"
        >
          <div>
            <div className="text-base font-bold text-emerald-950">Expenses</div>
            <p className="text-xs text-emerald-800/80 mt-0.5">
              View recorded expenses, void entries, and open the Record Expense modal.
            </p>
          </div>
          <span className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-700 text-white shrink-0">
            Open Expenses →
          </span>
        </button>
      </div>

      {/* Asset Cards (Cash, MoMo, Bank, etc.) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-emerald-800">
          <span className="font-semibold uppercase tracking-wide">Assets & Inflow Channels</span>
          <span>
            Total Inflow:{" "}
            <strong className="text-emerald-950">{formatMoney(totalInflow, currency)}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {assetCards.map((asset) => (
            <div
              key={asset.key}
              className="bg-white rounded-xl border border-emerald-100 p-4 space-y-1"
            >
              <div className="text-xs font-medium text-emerald-700">{asset.label}</div>
              <div className="text-xl font-bold text-emerald-950">
                {formatMoney(asset.amount, currency)}
              </div>
              <div className="text-[11px] text-emerald-800/70">
                {asset.count ?? 0} posted {(asset.count ?? 0) === 1 ? "entry" : "entries"}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Expenses & Current Balance Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-rose-100 p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-rose-700">
              Expenses (Total Outflow)
            </div>
            {canWriteFinance && (
              <button
                type="button"
                onClick={onOpenExpenseModal}
                className="text-xs font-medium text-emerald-700 underline hover:text-emerald-900"
              >
                + Record Expense
              </button>
            )}
          </div>
          <div className="text-2xl font-bold text-rose-900">
            {formatMoney(totalOutflow, currency)}
          </div>
          <div className="text-xs text-rose-800/75">
            {financeSummary?.expenses_count ?? 0} posted expense{" "}
            {(financeSummary?.expenses_count ?? 0) === 1 ? "record" : "records"}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-emerald-200 p-5 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
            Current Balance (Inflow − Outflow)
          </div>
          <div
            className={`text-2xl font-bold ${
              isNegativeBalance ? "text-rose-700" : "text-emerald-950"
            }`}
          >
            {formatMoney(currentBalance, currency)}
          </div>
          <div className="text-xs text-emerald-800/75">
            {formatMoney(totalInflow, currency)} inflow − {formatMoney(totalOutflow, currency)}{" "}
            outflow
          </div>
        </div>
      </div>
    </section>
  );
}