import React, { useMemo, useState } from "react";
import { formatMoney } from "./FinanceTab";
import { filterVisibleEvents, parseEventDateTime } from "../utils/eventFilters";

const CATEGORY_BAR_COLORS = [
  "#059669", // emerald-600
  "#0d9488", // teal-600
  "#0284c7", // sky-600
  "#d97706", // amber-600
  "#4f46e5", // indigo-600
  "#65a30d", // lime-600
];

const BRANCH_BAR_COLORS = [
  "#047857", // emerald-700
  "#0f766e", // teal-700
  "#0369a1", // sky-700
  "#b45309", // amber-700
  "#4338ca", // indigo-700
];

function getEventLifecycleLabel(ev, nowMs = Date.now()) {
  const dt = parseEventDateTime(ev?.event_date, ev?.start_time);
  if (!dt) return { label: "Upcoming", badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200" };
  const diffMs = dt.getTime() - nowMs;
  if (diffMs < 0) {
    return { label: "Past", badgeClass: "bg-slate-100 text-slate-700 border-slate-200" };
  }
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);
  if (dt.getTime() >= todayStart.getTime() && dt.getTime() <= todayEnd.getTime()) {
    return { label: "Ongoing", badgeClass: "bg-amber-50 text-amber-800 border-amber-200" };
  }
  return { label: "Upcoming", badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200" };
}

function CategoryBarGraph({ items, defaultCurrency }) {
  if (!items || items.length === 0) {
    return (
      <p className="text-sm text-emerald-800/70 py-8 text-center">
        No posted contribution data to chart yet.
      </p>
    );
  }

  const maxVal = Math.max(...items.map((d) => d.total), 1);
  const svgWidth = Math.max(420, items.length * 96);
  const svgHeight = 230;
  const padLeft = 16;
  const padRight = 16;
  const padTop = 26;
  const padBottom = 46;
  const chartHeight = svgHeight - padTop - padBottom;
  const plotWidth = svgWidth - padLeft - padRight;
  const slotWidth = plotWidth / items.length;
  const barWidth = Math.min(48, Math.max(20, slotWidth * 0.52));

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        className="w-full min-w-[360px] h-56 select-none"
        role="img"
        aria-label="Giving by Category bar graph"
      >
        {[0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padTop + chartHeight * (1 - ratio);
          return (
            <line
              key={ratio}
              x1={padLeft}
              y1={y}
              x2={svgWidth - padRight}
              y2={y}
              stroke="#d1fae5"
              strokeDasharray="4 4"
              strokeWidth="1"
            />
          );
        })}

        <line
          x1={padLeft}
          y1={padTop + chartHeight}
          x2={svgWidth - padRight}
          y2={padTop + chartHeight}
          stroke="#a7f3d0"
          strokeWidth="1.5"
        />

        {items.map((item, idx) => {
          const h = Math.max(4, (item.total / maxVal) * chartHeight);
          const x = padLeft + idx * slotWidth + (slotWidth - barWidth) / 2;
          const y = padTop + chartHeight - h;
          const color = CATEGORY_BAR_COLORS[idx % CATEGORY_BAR_COLORS.length];
          const shortLabel =
            item.label.length > 13 ? `${item.label.slice(0, 12)}…` : item.label;

          return (
            <g key={item.key}>
              <title>{`${item.label}: ${formatMoney(item.total, item.currency || defaultCurrency)} (${item.count} entries, ${item.sharePct}%)`}</title>
              <text
                x={x + barWidth / 2}
                y={Math.max(12, y - 6)}
                textAnchor="middle"
                className="fill-emerald-950 text-[10px] font-semibold"
              >
                {item.sharePct}%
              </text>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={h}
                rx="6"
                fill={color}
              />
              <text
                x={x + barWidth / 2}
                y={padTop + chartHeight + 16}
                textAnchor="middle"
                className="fill-emerald-900 text-[11px] font-medium"
              >
                {shortLabel}
              </text>
              <text
                x={x + barWidth / 2}
                y={padTop + chartHeight + 30}
                textAnchor="middle"
                className="fill-emerald-700 text-[10px]"
              >
                {formatMoney(item.total, item.currency || defaultCurrency)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function BranchGrowthGraph({ branchesData }) {
  if (!branchesData || branchesData.length === 0) {
    return (
      <p className="text-sm text-emerald-800/70 py-8 text-center">
        No branch active member data available yet.
      </p>
    );
  }

  const maxVal = Math.max(...branchesData.map((b) => b.activeCount), 1);
  const svgWidth = Math.max(440, branchesData.length * 115);
  const svgHeight = 235;
  const padLeft = 18;
  const padRight = 18;
  const padTop = 28;
  const padBottom = 48;
  const chartHeight = svgHeight - padTop - padBottom;
  const plotWidth = svgWidth - padLeft - padRight;
  const slotWidth = plotWidth / branchesData.length;
  const barWidth = Math.min(54, Math.max(24, slotWidth * 0.5));

  const points = branchesData.map((b, idx) => {
    const h = b.activeCount > 0 ? Math.max(6, (b.activeCount / maxVal) * chartHeight) : 2;
    const cx = padLeft + idx * slotWidth + slotWidth / 2;
    const cy = padTop + chartHeight - h;
    return { ...b, cx, cy, h };
  });

  const linePath = points
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.cx} ${pt.cy}`)
    .join(" ");

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        className="w-full min-w-[380px] h-56 select-none"
        role="img"
        aria-label="Consolidated branch active member growth graph"
      >
        {[0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = padTop + chartHeight * (1 - ratio);
          return (
            <line
              key={ratio}
              x1={padLeft}
              y1={y}
              x2={svgWidth - padRight}
              y2={y}
              stroke="#d1fae5"
              strokeDasharray="4 4"
              strokeWidth="1"
            />
          );
        })}

        <line
          x1={padLeft}
          y1={padTop + chartHeight}
          x2={svgWidth - padRight}
          y2={padTop + chartHeight}
          stroke="#a7f3d0"
          strokeWidth="1.5"
        />

        {points.map((pt, idx) => {
          const x = pt.cx - barWidth / 2;
          const color = BRANCH_BAR_COLORS[idx % BRANCH_BAR_COLORS.length];
          const shortName =
            pt.name.length > 15 ? `${pt.name.slice(0, 14)}…` : pt.name;
          const memberLabel = `${pt.activeCount} ${pt.activeCount === 1 ? "member" : "members"}`;

          return (
            <g key={pt.id}>
              <title>{`${pt.name}: ${memberLabel} active (${pt.sharePct}% of active members, ${pt.totalMembers} total)`}</title>
              <text
                x={pt.cx}
                y={Math.max(12, pt.cy - 8)}
                textAnchor="middle"
                className="fill-emerald-950 text-[10px] font-semibold"
              >
                {memberLabel}
              </text>
              <rect
                x={x}
                y={pt.cy}
                width={barWidth}
                height={pt.h}
                rx="6"
                fill={color}
                fillOpacity="0.88"
              />
              <text
                x={pt.cx}
                y={padTop + chartHeight + 16}
                textAnchor="middle"
                className="fill-emerald-900 text-[11px] font-medium"
              >
                {shortName}
              </text>
              <text
                x={pt.cx}
                y={padTop + chartHeight + 30}
                textAnchor="middle"
                className="fill-emerald-700 text-[10px]"
              >
                {pt.sharePct}% share ({pt.totalMembers} total)
              </text>
            </g>
          );
        })}

        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="#059669"
            strokeWidth="2"
          />
        )}
        {points.map((pt) => (
          <circle
            key={`dot-${pt.id}`}
            cx={pt.cx}
            cy={pt.cy}
            r="4"
            fill="#ffffff"
            stroke="#047857"
            strokeWidth="2"
          />
        ))}
      </svg>
    </div>
  );
}

export default function OverviewTab({
  canSwitchDashboardBranches,
  isGlobalAdmin = false,
  roleName = "",
  overviewBranchFilter,
  branches = [],
  church,
  summary,
  financeSummary,
  memberPortalSummary,
  members = [],
  departments = [],
  announcements = [],
  categories = [],
  events = [],
  assignedDeptIds = new Set(),
  leaderDeptIds = new Set(),
  recentContributions = [],
  recentContribCategoryFilter = "",
  onChangeRecentContribCategory,
  branchNameById = {},
  categoryNameById = {},
  getBranchCurrency,
}) {
  const [showExpiredEvents, setShowExpiredEvents] = useState(false);

  const normalizedRole = String(roleName || "").trim().toLowerCase();
  const isMemberUser = normalizedRole === "member";
  const isBranchAdmin = normalizedRole === "branch_admin";
  const showMembersKpi = Boolean(
    canSwitchDashboardBranches ||
      isGlobalAdmin ||
      ["super_admin", "church_admin", "branch_admin"].includes(normalizedRole)
  );
  const isConsolidatedAdminView =
    Boolean(canSwitchDashboardBranches) && !overviewBranchFilter;

  const dashboardEvents = useMemo(() => {
    const nowMs = Date.now();
    const scoped = filterVisibleEvents(events, {
      isGlobalAdmin,
      assignedDeptIds,
      leaderDeptIds,
      forAdminGeneralEventsTab: isGlobalAdmin,
      includeExpiredOverOneMonth: showExpiredEvents,
      nowMs,
    });

    if (isMemberUser) {
      return scoped.filter((ev) => {
        if (showExpiredEvents) return true;
        const dt = parseEventDateTime(ev?.event_date, ev?.start_time);
        return !dt || dt.getTime() >= nowMs;
      });
    }

    return scoped;
  }, [
    events,
    isGlobalAdmin,
    isMemberUser,
    assignedDeptIds,
    leaderDeptIds,
    showExpiredEvents,
  ]);

  const defaultCurrency = useMemo(() => {
    if (overviewBranchFilter && typeof getBranchCurrency === "function") {
      return getBranchCurrency(
        overviewBranchFilter,
        financeSummary?.currency || summary?.currency
      );
    }
    return (
      financeSummary?.currency ||
      summary?.currency ||
      church?.currency ||
      "GHS"
    ).toUpperCase();
  }, [overviewBranchFilter, getBranchCurrency, financeSummary, summary, church]);

  const totalInflow = useMemo(() => {
    if (financeSummary?.total_inflow !== undefined && financeSummary?.total_inflow !== null) {
      return Number(financeSummary.total_inflow) || 0;
    }
    if (summary && summary.posted_total !== undefined && summary.posted_total !== null) {
      return Number(summary.posted_total) || 0;
    }
    return (recentContributions || [])
      .filter((c) => String(c.status || "").toLowerCase() !== "voided")
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
  }, [financeSummary, summary, recentContributions]);

  const totalOutflow = useMemo(() => {
    if (financeSummary?.total_outflow !== undefined && financeSummary?.total_outflow !== null) {
      return Number(financeSummary.total_outflow) || 0;
    }
    if (financeSummary?.expenses_total !== undefined && financeSummary?.expenses_total !== null) {
      return Number(financeSummary.expenses_total) || 0;
    }
    return 0;
  }, [financeSummary]);

  const currentBalance = useMemo(() => {
    if (financeSummary?.current_balance !== undefined && financeSummary?.current_balance !== null) {
      return Number(financeSummary.current_balance) || 0;
    }
    return totalInflow - totalOutflow;
  }, [financeSummary, totalInflow, totalOutflow]);

  const isNegativeBalance = currentBalance < 0;

  const memberVisibleCategories = useMemo(() => {
    if (Array.isArray(memberPortalSummary?.visible_categories)) {
      return memberPortalSummary.visible_categories;
    }
    return (categories || []).filter(
      (cat) => cat.is_active !== false && cat.show_on_member_dashboard !== false
    );
  }, [memberPortalSummary, categories]);

  const memberDashboardLabel = useMemo(() => {
    if (memberPortalSummary && "dashboard_label" in memberPortalSummary) {
      return memberPortalSummary.dashboard_label;
    }
    if (!memberVisibleCategories.length) return null;
    if (memberVisibleCategories.length > 1) return "My Contributions";
    const catName = String(memberVisibleCategories[0]?.name || "").trim();
    if (!catName) return "My Contribution";
    const lower = catName.toLowerCase();
    if (lower.startsWith("my ")) return catName;
    if (lower.endsWith("contribution") || lower.endsWith("contributions")) {
      return `My ${catName}`;
    }
    return `My ${catName} Contribution`;
  }, [memberPortalSummary, memberVisibleCategories]);

  const memberPostedTotal = useMemo(() => {
    if (
      memberPortalSummary &&
      memberPortalSummary.posted_total !== undefined &&
      memberPortalSummary.posted_total !== null
    ) {
      return Number(memberPortalSummary.posted_total) || 0;
    }
    const allowedIds = new Set(memberVisibleCategories.map((c) => String(c.id)));
    return (recentContributions || [])
      .filter(
        (c) =>
          String(c.status || "").toLowerCase() !== "voided" &&
          allowedIds.has(String(c.category_id || ""))
      )
      .reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
  }, [memberPortalSummary, memberVisibleCategories, recentContributions]);

  const showMemberContributionCard = isMemberUser && Boolean(memberDashboardLabel);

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
    const sumAll = rows.reduce((acc, r) => acc + r.total, 0);

    return rows.map((r) => ({
      ...r,
      sharePct: sumAll > 0 ? Math.round((r.total / sumAll) * 100) : 0,
    }));
  }, [recentContributions, categoryNameById, getBranchCurrency, defaultCurrency]);

  const branchGrowthData = useMemo(() => {
    const statsByBranch = new Map();
    for (const b of branches || []) {
      const idStr = String(b.id);
      statsByBranch.set(idStr, {
        id: idStr,
        name: b.name || "Branch",
        activeCount: 0,
        totalMembers: 0,
      });
    }

    for (const m of members || []) {
      const bId = String(m.branch_id || "unassigned");
      const bName =
        branchNameById?.[bId] ||
        m.branch_name ||
        (bId === "unassigned" ? "Main / Unassigned" : `Branch ${bId.slice(0, 6)}`);
      const isActive =
        String(m.membership_status || "active").toLowerCase() === "active";

      const entry = statsByBranch.get(bId) || {
        id: bId,
        name: bName,
        activeCount: 0,
        totalMembers: 0,
      };
      entry.totalMembers += 1;
      if (isActive) {
        entry.activeCount += 1;
      }
      statsByBranch.set(bId, entry);
    }

    const list = Array.from(statsByBranch.values());
    const totalActiveAllBranches = list.reduce(
      (acc, item) => acc + item.activeCount,
      0
    );
    return list.map((item) => ({
      ...item,
      sharePct:
        totalActiveAllBranches > 0
          ? Math.round((item.activeCount / totalActiveAllBranches) * 100)
          : 0,
    }));
  }, [branches, members, branchNameById]);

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

  const grossFlow = Math.max(totalInflow, 0) + Math.max(totalOutflow, 0);
  const balanceSharePct =
    grossFlow > 0
      ? Math.max(0, Math.min(100, Math.round((Math.max(currentBalance, 0) / grossFlow) * 100)))
      : 100;

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-emerald-950">Dashboard Overview</h2>
        <p className="text-sm text-emerald-800/80">
          {isBranchAdmin
            ? "Live branch directory, department, and balance totals."
            : "Live church directory, department, and balance totals."}
        </p>
      </div>

      {/* Top KPI Cards */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          showMembersKpi ? "lg:grid-cols-4" : "lg:grid-cols-3"
        } gap-4`}
      >
        {isMemberUser ? (
          showMemberContributionCard && (
            <div className="bg-white rounded-xl border border-emerald-100 p-4 space-y-1">
              <div className="text-xs font-medium text-emerald-700">
                {memberDashboardLabel}
              </div>
              <div className="text-xl font-bold text-emerald-950">
                {formatMoney(memberPostedTotal, defaultCurrency)}
              </div>
              <div className="text-[11px] text-emerald-800/75">
                {memberVisibleCategories.map((c) => c.name).join(", ")}
              </div>
            </div>
          )
        ) : (
          <div className="bg-white rounded-xl border border-emerald-100 p-4 space-y-1">
            <div className="text-xs font-medium text-emerald-700">Current Balance</div>
            <div
              className={`text-xl font-bold ${
                isNegativeBalance ? "text-rose-700" : "text-emerald-950"
              }`}
            >
              {formatMoney(currentBalance, defaultCurrency)}
            </div>
            <div className="text-[11px] text-emerald-800/75">
              In: {formatMoney(totalInflow, defaultCurrency)} • Out:{" "}
              {formatMoney(totalOutflow, defaultCurrency)}
            </div>
            <div className="h-1.5 w-full rounded-full bg-emerald-100 overflow-hidden mt-1">
              <div
                className={`h-full rounded-full ${
                  isNegativeBalance ? "bg-rose-500" : "bg-emerald-600"
                }`}
                style={{ width: `${balanceSharePct}%` }}
              />
            </div>
          </div>
        )}

        {showMembersKpi && (
          <div className="bg-white rounded-xl border border-emerald-100 p-4 space-y-1">
            <div className="text-xs font-medium text-emerald-700">
              {isBranchAdmin ? "Branch Members" : "Members"}
            </div>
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
        )}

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

      {/* Events Feed on Dashboard (Member Upcoming/Ongoing + General Branch Events; Departmental events stay in workspace) */}
      <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-base text-emerald-950">
              {isMemberUser ? "Upcoming & Ongoing Events" : "Branch Events"}
            </h3>
            <p className="text-xs text-emerald-800/75">
              {isMemberUser
                ? "Branch events and your assigned departmental events."
                : "General branch events. Open a department workspace to manage departmental events."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowExpiredEvents((v) => !v)}
            className="px-3 py-1 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
          >
            {showExpiredEvents
              ? "Hide Expired Events (> 1 Month)"
              : "Show Past / Expired Events (> 1 Month)"}
          </button>
        </div>

        {dashboardEvents.length === 0 ? (
          <p className="text-sm text-emerald-800/70">
            No {isMemberUser && !showExpiredEvents ? "upcoming or ongoing " : ""}events to display.
          </p>
        ) : (
          <div className="divide-y divide-emerald-50 text-sm">
            {dashboardEvents.slice(0, 6).map((ev) => {
              const lifecycle = getEventLifecycleLabel(ev);
              const branchLabel = ev.branch_id
                ? branchNameById?.[String(ev.branch_id)] || ""
                : "";
              return (
                <div
                  key={ev.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-emerald-950">{ev.title}</span>
                    <span className="text-xs text-emerald-700/80 sm:ml-2">
                      {ev.event_date}
                      {ev.start_time ? ` • ${ev.start_time}` : ""}
                      {branchLabel ? ` • ${branchLabel}` : ""}
                    </span>
                  </div>
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border w-fit shrink-0 ${lifecycle.badgeClass}`}
                  >
                    {lifecycle.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Consolidated Branch Growth Graph (Active Members) */}
      {isConsolidatedAdminView && (
        <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-base text-emerald-950">
                Branch Growth (Active Members)
              </h3>
              <p className="text-xs text-emerald-800/75">
                Comparison of active membership across branches in consolidated view
              </p>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
              {activeMembersCount} Active Across {branchGrowthData.length}{" "}
              {branchGrowthData.length === 1 ? "Branch" : "Branches"}
            </span>
          </div>

          <BranchGrowthGraph branchesData={branchGrowthData} />
        </div>
      )}

      {/* Graphical Breakdown Row: Giving by Category Graph + Payment Channels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
          <div>
            <h3 className="font-semibold text-base text-emerald-950">
              Giving by Category
            </h3>
            <p className="text-xs text-emerald-800/75">
              Graph of posted contribution amounts and share by category
            </p>
          </div>

          <CategoryBarGraph
            items={categoryBreakdown}
            defaultCurrency={defaultCurrency}
          />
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