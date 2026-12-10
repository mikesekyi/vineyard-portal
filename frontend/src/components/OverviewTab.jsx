import React, { useMemo } from "react";
import { formatMoney } from "./FinanceTab";

export function formatInteger(value, locale = "en-US") {
  const num = Number(value);
  const safeNum = Number.isFinite(num) ? Math.trunc(num) : 0;
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(safeNum);
}

export default function OverviewTab({
  canSwitchDashboardBranches,
  overviewBranchFilter,
  onChangeOverviewBranch,
  branches,
  church,
  summary,
  members,
  departments,
  announcements,
  categories,
  recentContributions,
  recentContribCategoryFilter,
  onChangeRecentContribCategory,
  branchNameById,
  categoryNameById,
  getBranchCurrency,
}) {
  const filteredRecentContributions = useMemo(() => {
    return (recentContributions || []).filter((c) => {
      if (
        canSwitchDashboardBranches &&
        overviewBranchFilter &&
        String(c.branch_id) !== String(overviewBranchFilter)
      ) {
        return false;
      }
      if (
        recentContribCategoryFilter &&
        String(c.category_id) !== String(recentContribCategoryFilter)
      ) {
        return false;
      }
      return true;
    });
  }, [
    recentContributions,
    canSwitchDashboardBranches,
    overviewBranchFilter,
    recentContribCategoryFilter,
  ]);

  const overviewMemberCount = useMemo(() => {
    if (!canSwitchDashboardBranches || !overviewBranchFilter) return (members || []).length;
    return (members || []).filter((m) => String(m.branch_id) === String(overviewBranchFilter))
      .length;
  }, [members, canSwitchDashboardBranches, overviewBranchFilter]);

  const overviewDepartmentCount = useMemo(() => {
    if (!canSwitchDashboardBranches || !overviewBranchFilter) return (departments || []).length;
    return (departments || []).filter((d) => String(d.branch_id) === String(overviewBranchFilter))
      .length;
  }, [departments, canSwitchDashboardBranches, overviewBranchFilter]);

  const overviewAnnouncementCount = useMemo(() => {
    if (!canSwitchDashboardBranches || !overviewBranchFilter) return (announcements || []).length;
    return (announcements || []).filter(
      (a) => !a.branch_id || String(a.branch_id) === String(overviewBranchFilter)
    ).length;
  }, [announcements, canSwitchDashboardBranches, overviewBranchFilter]);

  const overviewCurrencyDisplay = useMemo(() => {
    if (canSwitchDashboardBranches && overviewBranchFilter) {
      return getBranchCurrency(overviewBranchFilter, summary?.currency);
    }
    const distinctCurrencies = Array.from(
      new Set(
        (summary?.by_branch || [])
          .map((row) => (row.currency || "").toUpperCase())
          .filter(Boolean)
      )
    );
    if (distinctCurrencies.length > 1) {
      return distinctCurrencies.join(" / ");
    }
    return (
      distinctCurrencies[0] ||
      summary?.currency ||
      (church?.currency || "GHS").toUpperCase()
    );
  }, [canSwitchDashboardBranches, overviewBranchFilter, summary, church, getBranchCurrency]);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Dashboard Overview</h2>
          <p className="text-sm text-emerald-800/80">
            {canSwitchDashboardBranches && overviewBranchFilter
              ? `Viewing ${branchNameById[String(overviewBranchFilter)] || "Branch"} dashboard.`
              : "Live church directory, department, and contribution totals."}
          </p>
        </div>

        {canSwitchDashboardBranches && (
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-emerald-800">Branch View:</label>
            <select
              value={overviewBranchFilter}
              onChange={(e) => onChangeOverviewBranch(e.target.value)}
              className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white text-emerald-950"
            >
              <option value="">All Branches (Consolidated)</option>
              {(branches || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.currency || church?.currency || "GHS"})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-emerald-100 p-4">
          <span className="text-xs text-emerald-700 block">Posted Contributions</span>
          <span className="text-xl font-bold text-emerald-950">
            {formatMoney(summary?.posted_total ?? "0.00", overviewCurrencyDisplay)}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-emerald-100 p-4">
          <span className="text-xs text-emerald-700 block">Members</span>
          <span className="text-xl font-bold text-emerald-950">
            {formatInteger(overviewMemberCount)}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-emerald-100 p-4">
          <span className="text-xs text-emerald-700 block">Departments</span>
          <span className="text-xl font-bold text-emerald-950">
            {formatInteger(overviewDepartmentCount)}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-emerald-100 p-4">
          <span className="text-xs text-emerald-700 block">Announcements</span>
          <span className="text-xl font-bold text-emerald-950">
            {formatInteger(overviewAnnouncementCount)}
          </span>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-base text-emerald-950">Recent Contributions</h3>
          <select
            value={recentContribCategoryFilter}
            onChange={(e) => onChangeRecentContribCategory(e.target.value)}
            className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-emerald-950"
          >
            <option value="">All Categories</option>
            {(categories || []).map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </div>

        {filteredRecentContributions.length === 0 ? (
          <p className="text-sm text-emerald-800/70">No recent contributions to display.</p>
        ) : (
          <div className="divide-y divide-emerald-50 text-sm">
            {filteredRecentContributions.map((c) => {
              const catLabel = c.category_name || categoryNameById[String(c.category_id)] || "";
              const partyLabel =
                c.contributor_name || c.member_name || (catLabel ? "" : "Whole Church");
              const headingLabel = catLabel || partyLabel || "Contribution";
              const currCode = getBranchCurrency(c.branch_id, c.currency);
              return (
                <div
                  key={c.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-emerald-950 block sm:inline">
                      {headingLabel}
                    </span>
                    {catLabel && partyLabel && (
                      <span className="text-xs text-emerald-800 sm:ml-2">{partyLabel}</span>
                    )}
                    <span className="text-xs text-emerald-700 sm:ml-2">
                      {c.transaction_date} • {c.payment_method}
                    </span>
                  </div>
                  <div className="font-semibold text-emerald-900 whitespace-nowrap shrink-0">
                    {formatMoney(c.amount, currCode)} ({c.status})
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}