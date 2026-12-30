import React, { useEffect, useMemo, useState } from "react";
import { formatMoney } from "./FinanceTab";
import { hasEventElapsed, sortEventsNewestFirst } from "../utils/formatters";
import { filterVisibleEvents } from "../utils/eventFilters";
import EventsTab from "./EventsTab";

const DEPT_LEADER_ROLES = new Set(["hod", "assistant_hod"]);

function getTodayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDeptMsg(msg) {
  if (!msg) return "";
  if (typeof msg === "string") return msg;
  if (Array.isArray(msg?.detail)) {
    return msg.detail
      .map((item) => {
        if (typeof item === "string") return item;
        const field = Array.isArray(item?.loc) ? item.loc.slice(1).join(".") : "";
        const text = item?.msg || "Invalid value";
        return field ? `${field}: ${text}` : text;
      })
      .join("; ");
  }
  if (typeof msg?.detail === "string") return msg.detail;
  if (typeof msg?.message === "string") return msg.message;
  try {
    return JSON.stringify(msg);
  } catch {
    return "An unexpected error occurred.";
  }
}

function getCauseCurrency(cause, getBranchCurrency) {
  if (typeof getBranchCurrency === "function") {
    return getBranchCurrency(cause?.branch_id, cause?.currency);
  }
  return (cause?.currency || "GHS").toUpperCase();
}

export default function DepartmentsTab({
  departments,
  deptCauses,
  deptContributions = [],
  announcements,
  deptWorkspace,
  workspaceDeptId,
  activeWorkspaceDept,
  leaderDeptIds = new Set(),
  assignedDeptIds = new Set(),
  isGlobalAdmin,
  isAnyDeptLeader = false,
  isBranchScopedUser = false,
  scopedBranchId = "",
  canWriteDepartments,
  canAssignDeptRoles,
  canManageDeptWorkspace,
  branches = [],
  members = [],
  branchNameById,
  getBranchCurrency,
  deptMsg,
  authToken = "",
  apiBaseUrl = "",
  onVoidDeptContribution = null,
  onExportCausePdf = null,
  onEnterWorkspace,
  onExitWorkspace,
  onOpenMemberDetails = null,
  onOpenCreateEventModal,
  onOpenCreateAnnouncementModal,
  onOpenEventInAttendance,
  onCopyUsherCheckInLink,
  onRecordDeptContribution,
  deptModalMode,
  onOpenDeptModal,
  onCloseDeptModal,
  newDeptBranchId,
  onChangeNewDeptBranchId,
  newDeptName,
  onChangeNewDeptName,
  newDeptDesc,
  onChangeNewDeptDesc,
  onCreateDepartment,
  assignMemberId,
  onChangeAssignMemberId,
  assignDeptId,
  onChangeAssignDeptId,
  assignDeptRole,
  onChangeAssignDeptRole,
  assignPrimary,
  onChangeAssignPrimary,
  onAssignDeptRole,
  onUnassignDeptMember,
  projectBranchId,
  onChangeProjectBranchId,
  projectDeptId,
  onChangeProjectDeptId,
  projectTitle,
  onChangeProjectTitle,
  projectTarget,
  onChangeProjectTarget,
  projectDesc,
  onChangeProjectDesc,
  onCreateDepartmentProject,
  // Optional props forwarded to the department-scoped EventsTab sub-page
  eventsTabProps = null,
  onSelectDeptEvent = null,
}) {
  const [activeSubView, setActiveSubView] = useState("hub"); // "hub" | "members" | "events" | "announcements" | "projects" | "welfare"
  const [deptEventsViewMode, setDeptEventsViewMode] = useState("upcoming"); // "upcoming" | "past"
  const [deptIncludeExpiredEvents, setDeptIncludeExpiredEvents] = useState(false);

  const [contribCauseId, setContribCauseId] = useState("");
  const [contribMemberId, setContribMemberId] = useState("");
  const [contribAmount, setContribAmount] = useState("");
  const [contribMethod, setContribMethod] = useState("cash");
  const [contribDate, setContribDate] = useState(() => getTodayIsoDate());
  const [contribNotes, setContribNotes] = useState("");
  const [submittingContrib, setSubmittingContrib] = useState(false);

  // Contributors modal state
  const [contributorsCause, setContributorsCause] = useState(null);
  const [causeContributions, setCauseContributions] = useState([]);
  const [loadingContributors, setLoadingContributors] = useState(false);
  const [contributorsError, setContributorsError] = useState("");
  const [groupByContributor, setGroupByContributor] = useState(false);
  const [voidingId, setVoidingId] = useState("");

  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const lockedBranchDisplayName = lockedBranchId
    ? branchNameById?.[lockedBranchId] ||
      (branches || []).find((b) => String(b.id) === lockedBranchId)?.name ||
      lockedBranchId
    : "";

  const formattedDeptMsg = useMemo(() => formatDeptMsg(deptMsg), [deptMsg]);

  const memberNameById = useMemo(() => {
    const map = {};
    for (const m of members || []) {
      map[String(m.id)] =
        `${m.first_name || ""} ${m.last_name || ""}`.trim() || m.phone || "Member";
    }
    return map;
  }, [members]);

  const workspaceDeptObj = useMemo(() => {
    if (workspaceDeptId) {
      return (
        activeWorkspaceDept ||
        (departments || []).find((d) => String(d.id) === String(workspaceDeptId)) ||
        null
      );
    }
    return null;
  }, [workspaceDeptId, activeWorkspaceDept, departments]);

  const canManageCurrentWorkspace = workspaceDeptObj
    ? typeof canManageDeptWorkspace === "function"
      ? canManageDeptWorkspace(workspaceDeptObj.id)
      : Boolean(isGlobalAdmin || leaderDeptIds.has(String(workspaceDeptObj.id)))
    : Boolean(isGlobalAdmin || isAnyDeptLeader);

  const canViewMemberDetails = useMemo(() => {
    if (!workspaceDeptObj) return false;
    if (Boolean(isGlobalAdmin)) return true;
    const deptIdStr = String(workspaceDeptObj.id);
    if (leaderDeptIds instanceof Set && leaderDeptIds.has(deptIdStr)) return true;
    const wsRole = String(deptWorkspace?.current_user_dept_role || "")
      .trim()
      .toLowerCase();
    return DEPT_LEADER_ROLES.has(wsRole);
  }, [workspaceDeptObj, isGlobalAdmin, leaderDeptIds, deptWorkspace?.current_user_dept_role]);

  const workspaceMembers = useMemo(() => {
    if (!workspaceDeptObj) return [];
    const list = Array.isArray(deptWorkspace?.members) ? deptWorkspace.members : [];
    return list.map((item) => {
      const mId = String(item.member_id || item.id || "");
      const fullName =
        item.member_name ||
        item.full_name ||
        `${item.first_name || ""} ${item.last_name || ""}`.trim() ||
        memberNameById[mId] ||
        "Member";
      return {
        ...item,
        member_id: mId,
        full_name: fullName,
        role: (item.role || "member").toLowerCase(),
        is_primary: Boolean(item.is_primary),
      };
    });
  }, [workspaceDeptObj, deptWorkspace, memberNameById]);

  const workspaceCauses = useMemo(() => {
    if (!workspaceDeptObj) return [];
    const deptIdStr = String(workspaceDeptObj.id);
    const fromWs = Array.isArray(deptWorkspace?.causes) ? deptWorkspace.causes : null;
    if (fromWs) return fromWs;
    return (deptCauses || []).filter((c) => String(c.department_id) === deptIdStr);
  }, [workspaceDeptObj, deptWorkspace, deptCauses]);

  const workspaceEvents = useMemo(() => {
    if (!workspaceDeptObj) return [];
    const deptIdStr = String(workspaceDeptObj.id);
    const rawWsEvents = Array.isArray(deptWorkspace?.events) ? deptWorkspace.events : [];
    const deptScopedEvents = rawWsEvents.filter(
      (ev) => String(ev.department_id || "") === deptIdStr
    );
    const visibleDeptEvents = filterVisibleEvents(deptScopedEvents, {
      isGlobalAdmin: false,
      assignedDeptIds,
      leaderDeptIds,
      forAdminGeneralEventsTab: false,
      includeExpiredOverOneMonth: true,
    });
    return sortEventsNewestFirst(visibleDeptEvents);
  }, [workspaceDeptObj, deptWorkspace, assignedDeptIds, leaderDeptIds]);

  const deptPastEventsCount = useMemo(
    () => workspaceEvents.filter((ev) => hasEventElapsed(ev)).length,
    [workspaceEvents]
  );

  const workspaceAnnouncements = useMemo(() => {
    if (!workspaceDeptObj) return [];
    const deptIdStr = String(workspaceDeptObj.id);
    const rawWsPosts = Array.isArray(deptWorkspace?.announcements)
      ? deptWorkspace.announcements
      : null;
    const sourcePosts = rawWsPosts !== null ? rawWsPosts : announcements || [];
    return sourcePosts.filter((p) => String(p.department_id || "") === deptIdStr);
  }, [workspaceDeptObj, deptWorkspace, announcements]);

  const workspaceWelfare = useMemo(() => {
    if (!workspaceDeptObj || !canManageCurrentWorkspace) return [];
    const deptIdStr = String(workspaceDeptObj.id);
    const rawWsWelfare = Array.isArray(deptWorkspace?.welfare_reports)
      ? deptWorkspace.welfare_reports
      : [];
    return rawWsWelfare.filter(
      (w) => !w.department_id || String(w.department_id) === deptIdStr
    );
  }, [workspaceDeptObj, canManageCurrentWorkspace, deptWorkspace]);

  const activeCauseForContrib = useMemo(() => {
    if (workspaceCauses.length === 0) return null;
    if (contribCauseId) {
      return (
        workspaceCauses.find((c) => String(c.id) === String(contribCauseId)) ||
        workspaceCauses[0]
      );
    }
    return workspaceCauses[0];
  }, [workspaceCauses, contribCauseId]);

  const workspaceMemberSelectList = useMemo(() => {
    if (workspaceMembers.length > 0) {
      return workspaceMembers.map((m) => ({
        id: m.member_id || m.id,
        first_name: m.full_name,
        last_name: "",
      }));
    }
    return members || [];
  }, [workspaceMembers, members]);

  const selectedDeptEventId = useMemo(() => {
    const currentId = eventsTabProps?.selectedEventId;
    if (currentId && workspaceEvents.some((ev) => String(ev.id) === String(currentId))) {
      return String(currentId);
    }
    return workspaceEvents[0] ? String(workspaceEvents[0].id) : "";
  }, [eventsTabProps?.selectedEventId, workspaceEvents]);

  const selectedDeptEventObj = useMemo(
    () =>
      workspaceEvents.find((ev) => String(ev.id) === String(selectedDeptEventId)) || null,
    [workspaceEvents, selectedDeptEventId]
  );

  const fallbackContributionsForCause = (causeId) => {
    const combined = [
      ...(Array.isArray(deptWorkspace?.contributions) ? deptWorkspace.contributions : []),
      ...(Array.isArray(deptContributions) ? deptContributions : []),
    ];
    const seen = new Set();
    return combined.filter((row) => {
      if (String(row?.cause_id || "") !== String(causeId)) return false;
      const key = String(row?.id || `${row?.transaction_date}-${row?.amount}-${row?.contributor_name}`);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  async function fetchContributionsForCause(cause) {
    if (!cause?.id) return;
    setLoadingContributors(true);
    setContributorsError("");

    const localRows = fallbackContributionsForCause(cause.id);
    if (localRows.length > 0) {
      setCauseContributions(localRows);
    }

    if (!authToken) {
      setLoadingContributors(false);
      return;
    }

    try {
      const base = String(apiBaseUrl || "").replace(/\/$/, "");
      const res = await fetch(
        `${base}/api/department-finance/contributions?cause_id=${encodeURIComponent(cause.id)}`,
        {
          headers: { Authorization: `Bearer ${authToken}` },
        }
      );
      if (!res.ok) {
        if (localRows.length === 0) {
          setContributorsError(`Could not load contributors (HTTP ${res.status}).`);
        }
        return;
      }
      const data = await res.json();
      if (Array.isArray(data)) {
        setCauseContributions(data);
      }
    } catch {
      if (localRows.length === 0) {
        setContributorsError("Could not load contributors right now.");
      }
    } finally {
      setLoadingContributors(false);
    }
  }

  async function handleOpenContributorsModal(cause) {
    setContributorsCause(cause);
    setGroupByContributor(false);
    setCauseContributions([]);
    await fetchContributionsForCause(cause);
  }

  function handleCloseContributorsModal() {
    setContributorsCause(null);
    setCauseContributions([]);
    setContributorsError("");
    setLoadingContributors(false);
    setVoidingId("");
  }

  async function handleVoidRow(row) {
    if (!row?.id || typeof onVoidDeptContribution !== "function") return;
    const reason = window.prompt("Enter reason for voiding this contribution:");
    if (!reason || reason.trim().length < 3) return;
    setVoidingId(String(row.id));
    try {
      await onVoidDeptContribution(row.id, reason.trim());
      if (contributorsCause) {
        await fetchContributionsForCause(contributorsCause);
      }
    } finally {
      setVoidingId("");
    }
  }

  const contributorStats = useMemo(() => {
    const rows = Array.isArray(causeContributions) ? causeContributions : [];
    let postedTotal = 0;
    let voidedTotal = 0;
    let postedCount = 0;
    const groupedMap = new Map();

    for (const r of rows) {
      const amt = Number(r.amount || 0);
      const isVoided = String(r.status || "").toLowerCase() === "voided";
      const label = (r.contributor_name || "").trim() || "Anonymous";
      if (isVoided) {
        voidedTotal += amt;
      } else {
        postedTotal += amt;
        postedCount += 1;
        const prev = groupedMap.get(label) || {
          contributor_name: label,
          gifts_count: 0,
          total_amount: 0,
          last_date: r.transaction_date || "",
        };
        prev.gifts_count += 1;
        prev.total_amount += amt;
        if ((r.transaction_date || "") > prev.last_date) {
          prev.last_date = r.transaction_date || "";
        }
        groupedMap.set(label, prev);
      }
    }

    const groupedRows = Array.from(groupedMap.values()).sort(
      (a, b) => b.total_amount - a.total_amount
    );

    return {
      postedTotal,
      voidedTotal,
      postedCount,
      totalRows: rows.length,
      uniqueGifterCount: groupedRows.length,
      groupedRows,
    };
  }, [causeContributions]);

  function handleExportPdf() {
    if (!contributorsCause) return;
    if (typeof onExportCausePdf === "function") {
      onExportCausePdf(contributorsCause, causeContributions);
      return;
    }

    const curr = getCauseCurrency(contributorsCause, getBranchCurrency);
    const branchLabel = contributorsCause.branch_id
      ? branchNameById?.[String(contributorsCause.branch_id)] || "Main Branch"
      : "Main Branch";

    const rowsHtml = groupByContributor
      ? contributorStats.groupedRows
          .map(
            (g) => `
          <tr>
            <td>${escapeHtml(g.contributor_name)}</td>
            <td>${escapeHtml(g.last_date || "—")}</td>
            <td>${escapeHtml(`${g.gifts_count} gift(s)`)}</td>
            <td>POSTED</td>
            <td style="text-align:right;">${escapeHtml(formatMoney(g.total_amount, curr))}</td>
          </tr>`
          )
          .join("")
      : causeContributions
          .map((r) => {
            const name = (r.contributor_name || "").trim() || "Anonymous";
            const status = String(r.status || "posted").toUpperCase();
            return `
          <tr class="${status === "VOIDED" ? "voided" : ""}">
            <td>${escapeHtml(name)}</td>
            <td>${escapeHtml(r.transaction_date || "—")}</td>
            <td>${escapeHtml(r.payment_method || "—")}</td>
            <td>${escapeHtml(status)}</td>
            <td style="text-align:right;">${escapeHtml(formatMoney(r.amount, curr))}</td>
          </tr>`;
          })
          .join("");

    const printWindow = window.open("", "_blank", "width=860,height=700");
    if (!printWindow) {
      window.print();
      return;
    }

    printWindow.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(contributorsCause.title)} - Contributors Report</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; margin: 28px; color: #0f172a; }
      h1 { font-size: 20px; margin: 0 0 4px; }
      .meta { font-size: 12px; color: #475569; margin-bottom: 18px; }
      .summary { display: flex; gap: 16px; margin-bottom: 18px; }
      .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 14px; min-width: 140px; }
      .label { font-size: 11px; text-transform: uppercase; color: #64748b; }
      .val { font-size: 16px; font-weight: 700; margin-top: 2px; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 6px; text-align: left; }
      th { background: #f8fafc; font-weight: 600; }
      tr.voided { color: #94a3b8; text-decoration: line-through; }
      @media print { body { margin: 12px; } }
    </style>
  </head>
  <body>
    <h1>${escapeHtml(contributorsCause.title)} — Contributions Report</h1>
    <div class="meta">
      Department: ${escapeHtml(workspaceDeptObj?.name || contributorsCause.department_name || "Department")} •
      Branch: ${escapeHtml(branchLabel)} •
      Generated: ${escapeHtml(new Date().toLocaleString())}
    </div>
    <div class="summary">
      <div class="card"><div class="label">Posted Total</div><div class="val">${escapeHtml(
        formatMoney(contributorStats.postedTotal, curr)
      )}</div></div>
      <div class="card"><div class="label">Voided Total</div><div class="val">${escapeHtml(
        formatMoney(contributorStats.voidedTotal, curr)
      )}</div></div>
      <div class="card"><div class="label">Unique Gifters</div><div class="val">${escapeHtml(
        String(contributorStats.uniqueGifterCount)
      )}</div></div>
    </div>
    <table>
      <thead>
        <tr>
          <th>Contributor / Gifter</th>
          <th>Date</th>
          <th>${groupByContributor ? "Gifts" : "Method"}</th>
          <th>Status</th>
          <th style="text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>${rowsHtml || '<tr><td colspan="5">No contributions recorded.</td></tr>'}</tbody>
    </table>
    <script>window.onload = function() { window.print(); };</script>
  </body>
</html>`);
    printWindow.document.close();
  }

  useEffect(() => {
    if (!contributorsCause) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") handleCloseContributorsModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [contributorsCause]);

  async function handleDeptContributionSubmit(e) {
    e.preventDefault();
    if (!workspaceDeptObj || !activeCauseForContrib || !contribAmount) return;
    if (typeof onRecordDeptContribution !== "function") return;
    setSubmittingContrib(true);
    try {
      await onRecordDeptContribution({
        branch_id: workspaceDeptObj.branch_id,
        department_id: workspaceDeptObj.id,
        cause_id: activeCauseForContrib.id,
        member_id: contribMemberId || null,
        amount: Number(contribAmount),
        payment_method: contribMethod,
        transaction_date: contribDate || getTodayIsoDate(),
        notes: contribNotes.trim() || null,
      });
      setContribAmount("");
      setContribNotes("");
      setContribCauseId("");
      if (contributorsCause && String(contributorsCause.id) === String(activeCauseForContrib.id)) {
        await fetchContributionsForCause(contributorsCause);
      }
    } finally {
      setSubmittingContrib(false);
    }
  }

  function handleSelectDeptEvent(evId) {
    if (typeof onSelectDeptEvent === "function") {
      onSelectDeptEvent(evId, workspaceDeptObj?.id);
    } else if (typeof eventsTabProps?.onSelectEvent === "function") {
      eventsTabProps.onSelectEvent(evId);
    }
  }

  return (
    <section className="space-y-6">
      {workspaceDeptObj ? (
        <>
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold uppercase text-emerald-700">
                Department Workspace
              </span>
              <h2 className="text-xl font-bold text-slate-900">{workspaceDeptObj.name}</h2>
              <p className="text-sm text-slate-600">
                {workspaceDeptObj.description ||
                  "Manage department members, events, announcements, welfare care, and projects."}
                {workspaceDeptObj.branch_id && branchNameById?.[String(workspaceDeptObj.branch_id)]
                  ? ` • Branch: ${branchNameById[String(workspaceDeptObj.branch_id)]}`
                  : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeSubView !== "hub" && (
                <button
                  type="button"
                  onClick={() => setActiveSubView("hub")}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                >
                  ← Workspace Overview
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveSubView("hub");
                  onExitWorkspace?.();
                }}
                className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
              >
                ← All Departments
              </button>
            </div>
          </div>

          {formattedDeptMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-words">
              {formattedDeptMsg}
            </div>
          )}

          {/* Enlarged Clickable Metric Gateways */}
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              canManageCurrentWorkspace ? "lg:grid-cols-5" : "lg:grid-cols-4"
            } gap-4`}
          >
            {[
              {
                key: "members",
                label: "Members",
                count: workspaceMembers.length,
                hint: "View roster & HOD roles",
                show: true,
              },
              {
                key: "events",
                label: "Department Events",
                count: workspaceEvents.length,
                hint: "Camera, QR & manual check-in",
                show: true,
              },
              {
                key: "announcements",
                label: "Announcements",
                count: workspaceAnnouncements.length,
                hint: "Department updates & fliers",
                show: true,
              },
              {
                key: "projects",
                label: "Projects / Causes",
                count: workspaceCauses.length,
                hint: "Targets & gifts",
                show: true,
              },
              {
                key: "welfare",
                label: "Welfare Reports",
                count: workspaceWelfare.length,
                hint: "Member care cases",
                show: canManageCurrentWorkspace,
              },
            ]
              .filter((card) => card.show)
              .map((card) => {
                const isActive = activeSubView === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => setActiveSubView(card.key)}
                    className={`min-h-[124px] text-left rounded-2xl border p-5 flex flex-col justify-between transition shadow-2xs cursor-pointer ${
                      isActive
                        ? "bg-emerald-50/70 border-emerald-500 ring-2 ring-emerald-500/20"
                        : "bg-white border-slate-200/80 hover:border-emerald-300 hover:bg-slate-50/60"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {card.label}
                      </span>
                      <span className="text-xs font-semibold text-emerald-700">Open →</span>
                    </div>
                    <div className="my-2">
                      <div className="text-3xl font-bold tabular-nums text-slate-900">
                        {card.count}
                      </div>
                    </div>
                    <div className="text-xs text-slate-600">{card.hint}</div>
                  </button>
                );
              })}
          </div>

          {/* Hub Quick Actions */}
          {activeSubView === "hub" && (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Quick Actions</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Select any metric card above to open its dedicated page, or create a new item
                  directly.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canManageCurrentWorkspace && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreateEventModal?.(
                          String(workspaceDeptObj.id),
                          workspaceDeptObj.branch_id ? String(workspaceDeptObj.branch_id) : ""
                        )
                      }
                      className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                    >
                      + Create Event
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCreateAnnouncementModal?.(
                          String(workspaceDeptObj.id),
                          workspaceDeptObj.branch_id ? String(workspaceDeptObj.branch_id) : ""
                        )
                      }
                      className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                    >
                      + Post Announcement
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeProjectDeptId?.(String(workspaceDeptObj.id));
                        if (!isBranchScopedUser && workspaceDeptObj.branch_id) {
                          onChangeProjectBranchId?.(String(workspaceDeptObj.branch_id));
                        }
                        onOpenDeptModal?.("project");
                      }}
                      className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                    >
                      + New Project
                    </button>
                  </>
                )}
                {canAssignDeptRoles && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeAssignDeptId?.(String(workspaceDeptObj.id));
                      onOpenDeptModal?.("assign");
                    }}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                  >
                    Assign Member / HOD
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Sub-Page 1: Department Members */}
          {activeSubView === "members" && (
            <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 border-b border-slate-200/80 bg-slate-50 flex items-center justify-between">
                <h3 className="font-semibold text-sm text-slate-900">
                  Department Members ({workspaceMembers.length})
                </h3>
                {canAssignDeptRoles && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeAssignDeptId?.(String(workspaceDeptObj.id));
                      onOpenDeptModal?.("assign");
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    + Assign Role
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-100 text-sm">
                {workspaceMembers.length === 0 ? (
                  <div className="p-5 text-slate-500 text-xs">
                    No members assigned to this department yet.
                  </div>
                ) : (
                  workspaceMembers.map((m) => {
                    const mId = String(m.member_id || m.id || "");
                    const modalPayload = {
                      ...m,
                      department_id: workspaceDeptObj.id,
                      department_name: workspaceDeptObj.name,
                    };
                    return (
                      <div
                        key={`${mId}-${m.role}`}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          {canViewMemberDetails && typeof onOpenMemberDetails === "function" ? (
                            <button
                              type="button"
                              onClick={() => onOpenMemberDetails(modalPayload)}
                              className="font-medium text-slate-900 hover:text-emerald-700 underline-offset-2 hover:underline text-left"
                            >
                              {m.full_name}
                            </button>
                          ) : (
                            <span className="font-medium text-slate-900">{m.full_name}</span>
                          )}
                          {(m.phone || m.email) && (
                            <span className="text-xs text-slate-500 ml-2">
                              {m.phone || m.email}
                            </span>
                          )}
                        </div>
                        {canViewMemberDetails && typeof onOpenMemberDetails === "function" && (
                          <button
                            type="button"
                            onClick={() => onOpenMemberDetails(modalPayload)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                          >
                            Details
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Sub-Page 2: Department-Scoped Events */}
          {activeSubView === "events" && (
            <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs">
              <EventsTab
                {...(eventsTabProps || {})}
                events={workspaceEvents}
                eventsViewMode={deptEventsViewMode}
                pastEventsCount={deptPastEventsCount}
                onChangeEventsViewMode={setDeptEventsViewMode}
                includeExpiredEvents={deptIncludeExpiredEvents}
                onToggleIncludeExpiredEvents={setDeptIncludeExpiredEvents}
                members={workspaceMemberSelectList}
                manualMemberId={
                  eventsTabProps?.manualMemberId ||
                  (workspaceMemberSelectList[0] ? String(workspaceMemberSelectList[0].id) : "")
                }
                isStaffCheckInOperator={canManageCurrentWorkspace}
                isGlobalAdmin={false}
                isAnyDeptLeader={true}
                leaderDeptIds={new Set([String(workspaceDeptObj.id)])}
                assignedDeptIds={new Set([String(workspaceDeptObj.id)])}
                canWriteEvents={canManageCurrentWorkspace}
                isBranchScopedUser={Boolean(workspaceDeptObj.branch_id)}
                scopedBranchId={
                  workspaceDeptObj.branch_id ? String(workspaceDeptObj.branch_id) : ""
                }
                branches={branches}
                branchNameById={branchNameById}
                attendanceMsg={formatDeptMsg(deptMsg) || eventsTabProps?.attendanceMsg || ""}
                selectedEventId={selectedDeptEventId}
                selectedEventObj={selectedDeptEventObj}
                onSelectEvent={handleSelectDeptEvent}
                onOpenCreateEventModal={() =>
                  onOpenCreateEventModal?.(
                    String(workspaceDeptObj.id),
                    workspaceDeptObj.branch_id ? String(workspaceDeptObj.branch_id) : ""
                  )
                }
                onCopyUsherCheckInLink={onCopyUsherCheckInLink}
                hasDepartmentBackTarget={false}
                onClearOpenAttendanceSheet={() => {}}
              />
            </div>
          )}

          {/* Sub-Page 3: Department Announcements */}
          {activeSubView === "announcements" && (
            <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 border-b border-slate-200/80 bg-slate-50 flex items-center justify-between">
                <h3 className="font-semibold text-sm text-slate-900">
                  Department Announcements ({workspaceAnnouncements.length})
                </h3>
                {canManageCurrentWorkspace && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCreateAnnouncementModal?.(
                        String(workspaceDeptObj.id),
                        workspaceDeptObj.branch_id ? String(workspaceDeptObj.branch_id) : ""
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    + Post Announcement
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-100 text-sm">
                {workspaceAnnouncements.length === 0 ? (
                  <div className="p-5 text-slate-500 text-xs">
                    No announcements posted for this department yet.
                  </div>
                ) : (
                  workspaceAnnouncements.map((post) => (
                    <div key={post.id} className="p-4 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{post.title}</span>
                        <span className="text-[11px] uppercase font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                          {post.category || "announcement"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 whitespace-pre-line">{post.body}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Sub-Page 4: Department Projects / Causes */}
          {activeSubView === "projects" && (
            <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-sm text-slate-900">
                  Department Projects / Causes ({workspaceCauses.length})
                </h3>
                {canManageCurrentWorkspace && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeProjectDeptId?.(String(workspaceDeptObj.id));
                      if (!isBranchScopedUser && workspaceDeptObj.branch_id) {
                        onChangeProjectBranchId?.(String(workspaceDeptObj.branch_id));
                      }
                      onOpenDeptModal?.("project");
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    + New Project
                  </button>
                )}
              </div>

              {workspaceCauses.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No projects or causes created for this department yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {workspaceCauses.map((c) => {
                    const curr = getCauseCurrency(c, getBranchCurrency);
                    const collected = Number(c.collected_amount || 0);
                    const target = Number(c.target_amount || 0);
                    return (
                      <div
                        key={c.id}
                        className="rounded-xl border border-slate-200/80 p-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-semibold text-sm text-slate-900">{c.title}</div>
                          {c.description && (
                            <div className="text-xs text-slate-600 mt-0.5">{c.description}</div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="text-right text-xs font-semibold text-slate-900">
                            <div>
                              Raised: {formatMoney(collected, curr)}
                              {target > 0 ? ` / ${formatMoney(target, curr)}` : ""}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenContributorsModal(c)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                          >
                            Contributors
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {typeof onRecordDeptContribution === "function" && (
                    <form
                      onSubmit={handleDeptContributionSubmit}
                      className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-6 gap-2"
                    >
                      <select
                        value={activeCauseForContrib?.id || ""}
                        onChange={(e) => setContribCauseId(e.target.value)}
                        className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-900"
                      >
                        {workspaceCauses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                      <select
                        value={contribMemberId}
                        onChange={(e) => setContribMemberId(e.target.value)}
                        className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-900"
                      >
                        <option value="">Anonymous / Dept Gift</option>
                        {(members || []).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.first_name} {m.last_name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={contribAmount}
                        onChange={(e) => setContribAmount(e.target.value)}
                        placeholder="Amount"
                        className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                      />
                      <select
                        value={contribMethod}
                        onChange={(e) => setContribMethod(e.target.value)}
                        className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-900"
                      >
                        <option value="cash">Cash</option>
                        <option value="mobile_money">Mobile Money</option>
                        <option value="bank_transfer">Bank Transfer</option>
                      </select>
                      <input
                        type="date"
                        required
                        value={contribDate}
                        onChange={(e) => setContribDate(e.target.value)}
                        aria-label="Contribution date"
                        className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-900"
                      />
                      <button
                        type="submit"
                        disabled={submittingContrib}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {submittingContrib ? "Saving..." : "Record Gift"}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Sub-Page 5: Department Welfare & Care */}
          {activeSubView === "welfare" && canManageCurrentWorkspace && (
            <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden shadow-2xs">
              <div className="px-4 py-3 border-b border-slate-200/80 bg-slate-50 flex items-center justify-between">
                <h3 className="font-semibold text-sm text-slate-900">
                  Department Welfare & Care ({workspaceWelfare.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-100 text-sm">
                {workspaceWelfare.length === 0 ? (
                  <div className="p-5 text-slate-500 text-xs">
                    No welfare reports for this department.
                  </div>
                ) : (
                  workspaceWelfare.map((w) => (
                    <div
                      key={w.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-medium text-slate-900">{w.summary}</div>
                        {w.details && (
                          <div className="text-xs text-slate-600 mt-0.5">{w.details}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                          {w.wellbeing_status || "needs_support"}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 font-medium">
                          {w.status || w.stage || "open"}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Departments & Projects</h2>
              <p className="text-sm text-slate-600">
                Select a department to open its workspace, manage members and HOD roles, and track
                departmental events and projects.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canAssignDeptRoles && (
                <button
                  type="button"
                  onClick={() => onOpenDeptModal?.("assign")}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                >
                  Assign Member / HOD
                </button>
              )}
              {canWriteDepartments && (
                <button
                  type="button"
                  onClick={() => onOpenDeptModal?.("create")}
                  className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  + New Department
                </button>
              )}
            </div>
          </div>

          {lockedBranchId && (
            <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-2.5 flex items-center justify-between text-xs shadow-2xs">
              <span className="text-slate-600 font-medium">Scoped Branch</span>
              <input
                type="text"
                readOnly
                aria-readonly="true"
                value={lockedBranchDisplayName}
                className="border border-slate-200 bg-slate-50 text-slate-900 rounded-lg px-2.5 py-1 text-xs font-medium cursor-not-allowed"
              />
            </div>
          )}

          {formattedDeptMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-words">
              {formattedDeptMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(departments || []).length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200/80 p-6 text-sm text-slate-500 col-span-full shadow-2xs">
                No departments available.
              </div>
            ) : (
              (departments || []).map((dept) => {
                const isLeader = leaderDeptIds.has(String(dept.id));
                const branchLabel = dept.branch_id
                  ? branchNameById?.[String(dept.branch_id)] || ""
                  : "";
                return (
                  <div
                    key={dept.id}
                    className="bg-white rounded-xl border border-slate-200/80 p-4 flex flex-col justify-between gap-3 shadow-2xs"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-base text-slate-900">{dept.name}</h3>
                        {isLeader && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Dept Lead
                          </span>
                        )}
                      </div>
                      {branchLabel && (
                        <div className="text-xs text-slate-500 mt-0.5">{branchLabel}</div>
                      )}
                      {dept.description && (
                        <p className="text-xs text-slate-600 mt-1.5">{dept.description}</p>
                      )}
                    </div>
                    <div className="flex justify-end pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSubView("hub");
                          onEnterWorkspace?.(dept);
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                      >
                        Open Workspace →
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* Contributors / Gifters Modal */}
      {contributorsCause && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-3xl w-full p-5 sm:p-6 space-y-4 max-h-[88vh] flex flex-col">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-base text-slate-900">
                  {contributorsCause.title} — Contributors & Gifters
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Posted gifts count toward project totals; voided entries are preserved for audit.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGroupByContributor((v) => !v)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                >
                  {groupByContributor ? "Show All Gifts" : "Group by Gifter"}
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={loadingContributors}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                >
                  Export PDF
                </button>
                <button
                  type="button"
                  onClick={handleCloseContributorsModal}
                  className="px-2.5 py-1.5 text-xs text-slate-600 underline"
                >
                  Close
                </button>
              </div>
            </div>

            {(() => {
              const curr = getCauseCurrency(contributorsCause, getBranchCurrency);
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-2.5">
                    <div className="text-[11px] uppercase font-semibold text-slate-500">
                      Posted Total
                    </div>
                    <div className="text-base font-bold text-slate-900 mt-0.5">
                      {formatMoney(contributorStats.postedTotal, curr)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-2.5">
                    <div className="text-[11px] uppercase font-semibold text-slate-500">
                      Voided Total
                    </div>
                    <div className="text-base font-bold text-slate-700 mt-0.5">
                      {formatMoney(contributorStats.voidedTotal, curr)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200/80 bg-slate-50 px-3.5 py-2.5">
                    <div className="text-[11px] uppercase font-semibold text-slate-500">
                      Unique Gifters
                    </div>
                    <div className="text-base font-bold text-slate-900 mt-0.5">
                      {contributorStats.uniqueGifterCount}{" "}
                      <span className="text-xs font-normal text-slate-500">
                        ({contributorStats.postedCount} posted)
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {contributorsError && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                {contributorsError}
              </div>
            )}

            <div className="overflow-auto border border-slate-200/80 rounded-lg flex-1">
              {loadingContributors && causeContributions.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Loading contributors...
                </div>
              ) : groupByContributor ? (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-700 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Contributor / Gifter</th>
                      <th className="py-2.5 px-3">Last Gift</th>
                      <th className="py-2.5 px-3">Gifts</th>
                      <th className="py-2.5 px-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {contributorStats.groupedRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 px-3 text-center text-slate-500">
                          No posted gifts found for this project.
                        </td>
                      </tr>
                    ) : (
                      contributorStats.groupedRows.map((g) => (
                        <tr key={g.contributor_name}>
                          <td className="py-2.5 px-3 font-medium text-slate-900">
                            {g.contributor_name}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{g.last_date || "—"}</td>
                          <td className="py-2.5 px-3 text-slate-600">{g.gifts_count}</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                            {formatMoney(
                              g.total_amount,
                              getCauseCurrency(contributorsCause, getBranchCurrency)
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-700 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Contributor / Gifter</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Method</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      {canManageCurrentWorkspace && typeof onVoidDeptContribution === "function" && (
                        <th className="py-2.5 px-3 text-right">Action</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {causeContributions.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 px-3 text-center text-slate-500">
                          No contributions recorded for this project yet.
                        </td>
                      </tr>
                    ) : (
                      causeContributions.map((r) => {
                        const isVoided = String(r.status || "").toLowerCase() === "voided";
                        return (
                          <tr key={r.id} className={isVoided ? "bg-slate-50/70" : ""}>
                            <td
                              className={`py-2.5 px-3 font-medium ${
                                isVoided ? "line-through text-slate-400" : "text-slate-900"
                              }`}
                            >
                              {(r.contributor_name || "").trim() || "Anonymous"}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600">
                              {r.transaction_date || "—"}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 capitalize">
                              {r.payment_method || "—"}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                                  isVoided
                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                    : "bg-emerald-50 text-emerald-800 border-emerald-200"
                                }`}
                              >
                                {r.status || "posted"}
                              </span>
                              {r.void_reason && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {r.void_reason}
                                </div>
                              )}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right font-semibold ${
                                isVoided ? "line-through text-slate-400" : "text-slate-900"
                              }`}
                            >
                              {formatMoney(
                                r.amount,
                                getCauseCurrency(contributorsCause, getBranchCurrency)
                              )}
                            </td>
                            {canManageCurrentWorkspace &&
                              typeof onVoidDeptContribution === "function" && (
                                <td className="py-2.5 px-3 text-right">
                                  {!isVoided && (
                                    <button
                                      type="button"
                                      disabled={voidingId === String(r.id)}
                                      onClick={() => handleVoidRow(r)}
                                      className="px-2 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                    >
                                      {voidingId === String(r.id) ? "Voiding..." : "Void"}
                                    </button>
                                  )}
                                </td>
                              )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals for Create Department, Assign Role, Create Project */}
      {deptModalMode === "create" && canWriteDepartments && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onCreateDepartment}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">Create Department</h3>
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="text-xs text-slate-600 underline"
              >
                Cancel
              </button>
            </div>

            {lockedBranchId ? (
              <div>
                <label className="block text-xs font-medium text-slate-700">Branch</label>
                <input
                  type="text"
                  readOnly
                  aria-readonly="true"
                  value={lockedBranchDisplayName}
                  className="mt-1 w-full border border-slate-200 bg-slate-50 text-slate-900 rounded-lg px-3 py-2 text-sm cursor-not-allowed"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700">Branch</label>
                <select
                  required
                  value={newDeptBranchId}
                  onChange={(e) => onChangeNewDeptBranchId?.(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {(branches || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700">Department Name</label>
              <input
                type="text"
                required
                value={newDeptName}
                onChange={(e) => onChangeNewDeptName?.(e.target.value)}
                placeholder="e.g., Music Department"
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={newDeptDesc}
                onChange={(e) => onChangeNewDeptDesc?.(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {deptModalMode === "assign" && canAssignDeptRoles && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onAssignDeptRole}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">
                Assign Member / Department Role
              </h3>
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="text-xs text-slate-600 underline"
              >
                Cancel
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Department</label>
              <select
                required
                value={assignDeptId}
                onChange={(e) => onChangeAssignDeptId?.(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                {(departments || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Member</label>
              <select
                required
                value={assignMemberId}
                onChange={(e) => onChangeAssignMemberId?.(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                {(members || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.first_name} {m.last_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Department Role</label>
              <select
                value={assignDeptRole}
                onChange={(e) => onChangeAssignDeptRole?.(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="hod">Head of Department (hod)</option>
                <option value="assistant_hod">Assistant HOD (assistant_hod)</option>
                <option value="coordinator">Coordinator (coordinator)</option>
                <option value="member">Member (member)</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={Boolean(assignPrimary)}
                onChange={(e) => onChangeAssignPrimary?.(e.target.checked)}
              />
              <span>Set as primary department</span>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Save Assignment
              </button>
            </div>
          </form>
        </div>
      )}

      {deptModalMode === "project" && canManageCurrentWorkspace && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onCreateDepartmentProject}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">
                New Department Project / Cause
              </h3>
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="text-xs text-slate-600 underline"
              >
                Cancel
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Project Title</label>
              <input
                type="text"
                required
                value={projectTitle}
                onChange={(e) => onChangeProjectTitle?.(e.target.value)}
                placeholder="e.g., Sound System Upgrade"
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Target Amount</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={projectTarget}
                onChange={(e) => onChangeProjectTarget?.(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={projectDesc}
                onChange={(e) => onChangeProjectDesc?.(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Create Project
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}