import React, { useMemo } from "react";
import { formatMoney } from "./FinanceTab";

export default function OverviewTab({
  canSwitchDashboardBranches,
  overviewBranchFilter,
  onChangeOverviewBranch,
  branches = [],
  church,
  summary,
  members = [],
  departments = [],
  announcements = [],
  categories = [],
  recentContributions = [],
  recentContribCategoryFilter = "",
  onChangeRecentContribCategory,
  branchNameById = {},
  categoryNameById = {},
  getBranchCurrency,
}) {
  const defaultCurrency = useMemo(() => {
    if (overviewBranchFilter && typeof getBranchCurrency === "function") {
      return getBranchCurrency(overviewBranchFilter, summary?.currency);
    }
    return (summary?.currency || church?.currency || "GHS").toUpperCase();
  }, [overviewBranchFilter, getBranchCurrency, summary, church]);

  const postedTotal = useMemo(() => {
    if (summary && summary.posted_total !== undefined && summary.posted_total !== null) {
      return Number(summary.posted_total) || 0;
    }
    return (recentContributions || [])
      .filter((c) => String(c.status || "").toLowerCase() !== "voided")
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
  }, [summary, recentContributions]);

  const voidedTotal = useMemo(() => {
    return (recentContributions || [])
      .filter((c) => String(c.status || "").toLowerCase() === "voided")
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
  }, [recentContributions]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map();
    for (const c of recentContributions || []) {
      if (String(c.status || "").toLowerCase() === "voided") continue;
      const catId = String(c.category_id || c.category_name || "uncategorized");
      const label =
        c.category_name ||
        categoryNameById?.[String(c.category_id)] ||
        c.category ||
        "Uncategorized";
      const amt = Number(c.amount) || 0;
      const curr =
        typeof getBranchCurrency === "function"
          ? getBranchCurrency(c.branch_id, c.currency)
          : defaultCurrency;
      const existing = map.get(catId) || {
        key: catId,
        label,
        total: 0,
        count: 0,
        currency: curr,
      };
      existing.total += amt;
      existing.count += 1;
      map.set(catId, existing);
    }

    const rows = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const maxVal = rows.length > 0 ? Math.max(...rows.map((r) => r.total), 1) : 1;
    const sumAll = rows.reduce((acc, r) => acc + r.total, 0);

    return rows.map((r) => ({
      ...r,
      barPct: Math.max(4, Math.round((r.total / maxVal) * 100)),
      sharePct: sumAll > 0 ? Math.round((r.total / sumAll) * 100) : 0,
    }));
  }, [recentContributions, categoryNameById, getBranchCurrency, defaultCurrency]);

  const methodBreakdown = useMemo(() => {
    const map = new Map();
    for (const c of recentContributions || []) {
      if (String(c.status || "").toLowerCase() === "voided") continue;
      const rawMethod = String(c.payment_method || "other").trim().toLowerCase();
      const label = rawMethod.replace(/_/g, " ") || "Other";
      const amt = Number(c.amount) || 0;
      const existing = map.get(rawMethod) || {
        key: rawMethod,
        label,
        total: 0,
        count: 0,
      };
      existing.total += amt;
      existing.count += 1;
      map.set(rawMethod, existing);
    }

    const rows = Array.from(map.values()).sort((a, b) => b.total - a.total);
    const totalAmt = rows.reduce((acc, r) => acc + r.total, 0);
    return rows.map((r) => ({
      ...r,
      sharePct: totalAmt > 0 ? Math.round((r.total / totalAmt) * 100) : 0,
    }));
  }, [recentContributions]);

  const filteredRecent = useMemo(() => {
    if (!recentContribCategoryFilter) return recentContributions || [];
    return (recentContributions || []).filter(
      (c) => String(c.category_id || "") === String(recentContribCategoryFilter)
    );
  }, [recentContributions, recentContribCategoryFilter]);

  const activeMembersCount = useMemo(
    () =>
      (members || []).filter(
        (m) => String(m.membership_status || "active").toLowerCase() === "active"
      ).length,
    [members]
  );

  const activeMemberPct = useMemo(() => {
    if (!members || members.length === 0) return 0;
    return Math.round((activeMembersCount / members.length) * 100);
  }, [members, activeMembersCount]);

  const grossFlow = postedTotal + voidedTotal;
  const postedSharePct = grossFlow > 0 ? Math.round((postedTotal / grossFlow) * 100) : 100;

  return (
    <section className="space-y-6">
      {/* Header + Branch View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Dashboard Overview</h2>
          <p className="text-sm text-emerald-800/80">
            Live church directory, department, and contribution totals.
          </p>
        </div>

        {canSwitchDashboardBranches && (
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-emerald-900">Branch View:</label>
            <select
              value={overviewBranchFilter}
              onChange={(e) => onChangeOverviewBranch?.(e.target.value)}
              className="border border-emerald-200 rounded-lg px-3 py-1.5 text-xs sm:text-sm bg-white text-emerald-950"
            >
              <option value="">All Branches (Consolidated)</option>
              {(branches || []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-emerald-100 p-4 space-y-1">
          <div className="text-xs font-medium text-emerald-700">Posted Contributions</div>
          <div className="text-xl font-bold text-emerald-950">
            {formatMoney(postedTotal, defaultCurrency)}
          </div>
          <div className="h-1.5 w-full rounded-full bg-emerald-100 overflow-hidden mt-2">
            <div
              className="h-full bg-emerald-600 rounded-full"
              style={{ width: `${postedSharePct}%` }}
            />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-emerald-100 p-4 space-y-1">
          <div className="text-xs font-medium text-emerald-700">Members</div>
          <div className="text-xl font-bold text-emerald-950">
            {(members || []).length}
          </div>
          <div className="text-[11px] text-emerald-800/75">
            {activeMembersCount} active ({activeMemberPct}%)
          </div>
          <div className="h-1.5 w-full rounded-full bg-emerald-100 overflow-hidden mt-1">
            <div
              className="h-full bg-teal-600 rounded-full"
              style={{ width: `${activeMemberPct}%` }}
            />
          </div>
        </div>

        <div className="bg-white rounded-xl border border-emerald-100 p-4 space-y-1">
          <div className="text-xs font-medium text-emerald-700">Departments</div>
          <div className="text-xl font-bold text-emerald-950">
            {(departments || []).length}
          </div>
          <div className="text-[11px] text-emerald-800/75">Active ministry units</div>
        </div>

        <div className="bg-white rounded-xl border border-emerald-100 p-4 space-y-1">
          <div className="text-xs font-medium text-emerald-700">Announcements</div>
          <div className="text-xl font-bold text-emerald-950">
            {(announcements || []).length}
          </div>
          <div className="text-[11px] text-emerald-800/75">Published feed posts</div>
        </div>
      </div>

      {/* Graphical Breakdown Row: Giving by Category + Payment Methods */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-base text-emerald-950">
                Giving by Category
              </h3>
              <p className="text-xs text-emerald-800/75">
                Posted contribution share across categories
              </p>
            </div>
          </div>

          {categoryBreakdown.length === 0 ? (
            <p className="text-sm text-emerald-800/70 py-4">
              No posted contribution data to chart yet.
            </p>
          ) : (
            <div className="space-y-3">
              {categoryBreakdown.map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-medium text-emerald-950 truncate">
                      {item.label}{" "}
                      <span className="text-emerald-700/80">
                        ({item.count} • {item.sharePct}%)
                      </span>
                    </span>
                    <span className="font-semibold text-emerald-900 shrink-0">
                      {formatMoney(item.total, item.currency)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-emerald-50 border border-emerald-100 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 rounded-full transition-all"
                      style={{ width: `${item.barPct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
          <div>
            <h3 className="font-semibold text-base text-emerald-950">
              Payment Channels
            </h3>
            <p className="text-xs text-emerald-800/75">
              Distribution of posted giving by payment method
            </p>
          </div>

          {methodBreakdown.length === 0 ? (
            <p className="text-sm text-emerald-800/70 py-4">
              No payment channel data available yet.
            </p>
          ) : (
            <div className="space-y-3">
              {methodBreakdown.map((m, idx) => {
                const barColors = [
                  "bg-emerald-600",
                  "bg-teal-500",
                  "bg-cyan-600",
                  "bg-amber-500",
                ];
                return (
                  <div key={m.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-emerald-950 capitalize">
                        {m.label}{" "}
                        <span className="text-emerald-700/80">
                          ({m.count} • {m.sharePct}%)
                        </span>
                      </span>
                      <span className="font-semibold text-emerald-900 shrink-0">
                        {formatMoney(m.total, defaultCurrency)}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-emerald-50 border border-emerald-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          barColors[idx % barColors.length]
                        }`}
                        style={{ width: `${Math.max(4, m.sharePct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {voidedTotal > 0 && (
            <div className="pt-3 border-t border-emerald-100 flex items-center justify-between text-xs text-rose-700">
              <span>Voided entries in recent feed</span>
              <span className="font-semibold">
                {formatMoney(voidedTotal, defaultCurrency)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Recent Contributions */}
      <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-base text-emerald-950">
            Recent Contributions
          </h3>
          {(categories || []).length > 0 && (
            <select
              value={recentContribCategoryFilter}
              onChange={(e) => onChangeRecentContribCategory?.(e.target.value)}
              className="border border-emerald-200 rounded-lg px-2.5 py-1 text-xs bg-white text-emerald-950"
            >
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {filteredRecent.length === 0 ? (
          <p className="text-sm text-emerald-800/70">
            No recent contributions to display.
          </p>
        ) : (
          <div className="divide-y divide-emerald-50 text-sm">
            {filteredRecent.map((c) => {
              const isVoided = String(c.status || "").toLowerCase() === "voided";
              const catLabel =
                c.category_name ||
                categoryNameById?.[String(c.category_id)] ||
                c.category ||
                "Contribution";
              const branchLabel = c.branch_id
                ? branchNameById?.[String(c.branch_id)] || ""
                : "";
              const curr =
                typeof getBranchCurrency === "function"
                  ? getBranchCurrency(c.branch_id, c.currency)
                  : defaultCurrency;

              return (
                <div
                  key={c.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-emerald-950 block sm:inline">
                      {catLabel}
                    </span>
                    <span className="text-xs text-emerald-800 sm:ml-2">
                      {c.contributor_name || c.member_name || "Whole Church"}
                    </span>
                    <span className="text-xs text-emerald-700/80 sm:ml-2">
                      {c.transaction_date} • {c.payment_method}
                      {branchLabel ? ` • ${branchLabel}` : ""}
                    </span>
                  </div>
                  <div
                    className={`font-semibold whitespace-nowrap shrink-0 ${
                      isVoided ? "text-rose-700 line-through" : "text-emerald-900"
                    }`}
                  >
                    {formatMoney(c.amount, curr)}{" "}
                    <span
                      className={`text-xs font-medium no-underline inline-block ${
                        isVoided ? "text-rose-700" : "text-emerald-700"
                      }`}
                    >
                      ({c.status})
                    </span>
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