import React, { useMemo, useState } from "react";
import { formatMoney } from "./FinanceTab";
import { hasEventElapsed, sortEventsNewestFirst } from "../utils/formatters";
import { filterVisibleEvents } from "../utils/eventFilters";

function getRoleBadgeStyle(role) {
  const r = (role || "member").toLowerCase();
  if (r === "hod") return "bg-emerald-100 text-emerald-900 border-emerald-200";
  if (r === "assistant_hod") return "bg-teal-100 text-teal-900 border-teal-200";
  if (r === "coordinator") return "bg-amber-100 text-amber-900 border-amber-200";
  return "bg-emerald-50 text-emerald-800 border-emerald-200";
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
  onEnterWorkspace,
  onExitWorkspace,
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
}) {
  const [contribCauseId, setContribCauseId] = useState("");
  const [contribMemberId, setContribMemberId] = useState("");
  const [contribAmount, setContribAmount] = useState("");
  const [contribMethod, setContribMethod] = useState("cash");
  const [contribNotes, setContribNotes] = useState("");
  const [submittingContrib, setSubmittingContrib] = useState(false);

  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const lockedBranchDisplayName = lockedBranchId
    ? branchNameById?.[lockedBranchId] ||
      (branches || []).find((b) => String(b.id) === lockedBranchId)?.name ||
      lockedBranchId
    : "";

  const memberNameById = useMemo(() => {
    const map = {};
    for (const m of members || []) {
      map[String(m.id)] = `${m.first_name || ""} ${m.last_name || ""}`.trim() || m.phone || "Member";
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
      includeExpiredOverOneMonth: false,
    });
    return sortEventsNewestFirst(visibleDeptEvents);
  }, [workspaceDeptObj, deptWorkspace, assignedDeptIds, leaderDeptIds]);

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
      return workspaceCauses.find((c) => String(c.id) === String(contribCauseId)) || workspaceCauses[0];
    }
    return workspaceCauses[0];
  }, [workspaceCauses, contribCauseId]);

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
        notes: contribNotes.trim() || null,
      });
      setContribAmount("");
      setContribNotes("");
      setContribCauseId("");
    } finally {
      setSubmittingContrib(false);
    }
  }

  return (
    <section className="space-y-6">
      {workspaceDeptObj ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold uppercase text-emerald-700">
                Department Workspace
              </span>
              <h2 className="text-xl font-bold text-emerald-950">{workspaceDeptObj.name}</h2>
              <p className="text-sm text-emerald-800/80">
                {workspaceDeptObj.description ||
                  "Manage department members, events, announcements, welfare care, and projects."}
                {workspaceDeptObj.branch_id && branchNameById?.[String(workspaceDeptObj.branch_id)]
                  ? ` • Branch: ${branchNameById[String(workspaceDeptObj.branch_id)]}`
                  : ""}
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
                    + Create Department Event
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCreateAnnouncementModal?.(
                        String(workspaceDeptObj.id),
                        workspaceDeptObj.branch_id ? String(workspaceDeptObj.branch_id) : ""
                      )
                    }
                    className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                  >
                    + Post Announcement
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
                  className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                >
                  Assign Member / HOD
                </button>
              )}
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
                  className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                >
                  New Department Project
                </button>
              )}
              <button
                type="button"
                onClick={onExitWorkspace}
                className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
              >
                ← All Departments
              </button>
            </div>
          </div>

          {deptMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-all">
              {deptMsg}
            </div>
          )}

          <div
            className={`grid grid-cols-2 ${
              canManageCurrentWorkspace ? "sm:grid-cols-5" : "sm:grid-cols-4"
            } gap-3`}
          >
            <div className="bg-white rounded-xl border border-emerald-100 p-4">
              <div className="text-xs font-medium text-emerald-700">Members</div>
              <div className="text-2xl font-bold text-emerald-950 mt-1">
                {workspaceMembers.length}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-emerald-100 p-4">
              <div className="text-xs font-medium text-emerald-700">Department Events</div>
              <div className="text-2xl font-bold text-emerald-950 mt-1">
                {workspaceEvents.length}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-emerald-100 p-4">
              <div className="text-xs font-medium text-emerald-700">Announcements</div>
              <div className="text-2xl font-bold text-emerald-950 mt-1">
                {workspaceAnnouncements.length}
              </div>
            </div>
            <div className="bg-white rounded-xl border border-emerald-100 p-4">
              <div className="text-xs font-medium text-emerald-700">Projects / Causes</div>
              <div className="text-2xl font-bold text-emerald-950 mt-1">
                {workspaceCauses.length}
              </div>
            </div>
            {canManageCurrentWorkspace && (
              <div className="bg-white rounded-xl border border-emerald-100 p-4">
                <div className="text-xs font-medium text-emerald-700">Welfare Reports</div>
                <div className="text-2xl font-bold text-emerald-950 mt-1">
                  {workspaceWelfare.length}
                </div>
              </div>
            )}
          </div>

          {/* Department Members & Roles */}
          <div className="bg-white rounded-xl border border-emerald-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-emerald-100 bg-emerald-50/50 flex items-center justify-between">
              <h3 className="font-semibold text-sm text-emerald-950">
                Department Members ({workspaceMembers.length})
              </h3>
              {canAssignDeptRoles && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeAssignDeptId?.(String(workspaceDeptObj.id));
                    onOpenDeptModal?.("assign");
                  }}
                  className="text-xs font-medium text-emerald-700 underline"
                >
                  + Assign Role
                </button>
              )}
            </div>
            <div className="divide-y divide-emerald-50 text-sm">
              {workspaceMembers.length === 0 ? (
                <div className="p-4 text-emerald-800/70 text-xs">
                  No members assigned to this department yet.
                </div>
              ) : (
                workspaceMembers.map((m) => (
                  <div
                    key={`${m.member_id}-${m.role}`}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-medium text-emerald-950">{m.full_name}</span>
                      {(m.phone || m.email) && (
                        <span className="text-xs text-emerald-700 ml-2">
                          {m.phone || m.email}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${getRoleBadgeStyle(
                          m.role
                        )}`}
                      >
                        {m.role}
                      </span>
                      {m.is_primary && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                          Primary
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Department Events */}
          <div className="bg-white rounded-xl border border-emerald-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-emerald-100 bg-emerald-50/50 flex items-center justify-between">
              <h3 className="font-semibold text-sm text-emerald-950">
                Department Events ({workspaceEvents.length})
              </h3>
              {canManageCurrentWorkspace && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenCreateEventModal?.(
                      String(workspaceDeptObj.id),
                      workspaceDeptObj.branch_id ? String(workspaceDeptObj.branch_id) : ""
                    )
                  }
                  className="text-xs font-medium text-emerald-700 underline"
                >
                  + Create Event
                </button>
              )}
            </div>
            <div className="divide-y divide-emerald-50 text-sm">
              {workspaceEvents.length === 0 ? (
                <div className="p-4 text-emerald-800/70 text-xs">
                  No events scheduled for this department yet.
                </div>
              ) : (
                workspaceEvents.map((ev) => {
                  const elapsed = hasEventElapsed(ev);
                  return (
                    <div
                      key={ev.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-medium text-emerald-950">{ev.title}</span>
                        <span className="text-xs text-emerald-800 ml-2">
                          {ev.event_date}
                          {ev.start_time ? ` • ${ev.start_time}` : ""}
                        </span>
                        {elapsed && (
                          <span className="ml-2 text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                            Elapsed
                          </span>
                        )}
                      </div>
                      {canManageCurrentWorkspace && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-emerald-900">
                            {ev.attendance_count ?? 0} checked in
                          </span>
                          {ev.qr_token && typeof onCopyUsherCheckInLink === "function" && (
                            <button
                              type="button"
                              onClick={() => onCopyUsherCheckInLink(ev)}
                              className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                            >
                              Copy Link
                            </button>
                          )}
                          {typeof onOpenEventInAttendance === "function" && (
                            <button
                              type="button"
                              onClick={() => onOpenEventInAttendance(ev)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                            >
                              Attendance
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Department Announcements */}
          <div className="bg-white rounded-xl border border-emerald-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-emerald-100 bg-emerald-50/50 flex items-center justify-between">
              <h3 className="font-semibold text-sm text-emerald-950">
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
                  className="text-xs font-medium text-emerald-700 underline"
                >
                  + Post Announcement
                </button>
              )}
            </div>
            <div className="divide-y divide-emerald-50 text-sm">
              {workspaceAnnouncements.length === 0 ? (
                <div className="p-4 text-emerald-800/70 text-xs">
                  No announcements posted for this department yet.
                </div>
              ) : (
                workspaceAnnouncements.map((post) => (
                  <div key={post.id} className="p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-950">{post.title}</span>
                      <span className="text-[11px] uppercase font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {post.category || "announcement"}
                      </span>
                    </div>
                    <p className="text-xs text-emerald-900 whitespace-pre-line">{post.body}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Department Projects / Causes */}
          <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-sm text-emerald-950">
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
                  className="text-xs font-medium text-emerald-700 underline"
                >
                  + New Project
                </button>
              )}
            </div>

            {workspaceCauses.length === 0 ? (
              <p className="text-xs text-emerald-800/70">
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
                      className="rounded-xl border border-emerald-100 p-3.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-sm text-emerald-950">{c.title}</div>
                        {c.description && (
                          <div className="text-xs text-emerald-800/80 mt-0.5">{c.description}</div>
                        )}
                      </div>
                      <div className="text-right text-xs font-semibold text-emerald-950">
                        <div>
                          Raised: {formatMoney(collected, curr)}
                          {target > 0 ? ` / ${formatMoney(target, curr)}` : ""}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {typeof onRecordDeptContribution === "function" && (
                  <form
                    onSubmit={handleDeptContributionSubmit}
                    className="pt-3 border-t border-emerald-100 grid grid-cols-1 sm:grid-cols-5 gap-2"
                  >
                    <select
                      value={activeCauseForContrib?.id || ""}
                      onChange={(e) => setContribCauseId(e.target.value)}
                      className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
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
                      className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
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
                      className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    />
                    <select
                      value={contribMethod}
                      onChange={(e) => setContribMethod(e.target.value)}
                      className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    >
                      <option value="cash">Cash</option>
                      <option value="mobile_money">Mobile Money</option>
                      <option value="bank_transfer">Bank Transfer</option>
                    </select>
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

          {/* Department Welfare & Care — restricted to department leaders and admins */}
          {canManageCurrentWorkspace && (
            <div className="bg-white rounded-xl border border-emerald-100 overflow-hidden">
              <div className="px-4 py-3 border-b border-emerald-100 bg-emerald-50/50 flex items-center justify-between">
                <h3 className="font-semibold text-sm text-emerald-950">
                  Department Welfare & Care ({workspaceWelfare.length})
                </h3>
              </div>
              <div className="divide-y divide-emerald-50 text-sm">
                {workspaceWelfare.length === 0 ? (
                  <div className="p-4 text-emerald-800/70 text-xs">
                    No welfare reports for this department.
                  </div>
                ) : (
                  workspaceWelfare.map((w) => (
                    <div
                      key={w.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-medium text-emerald-950">{w.summary}</div>
                        {w.details && (
                          <div className="text-xs text-emerald-800/80 mt-0.5">{w.details}</div>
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
              <h2 className="text-xl font-bold text-emerald-950">Departments & Projects</h2>
              <p className="text-sm text-emerald-800/80">
                Select a department to open its workspace, manage members and HOD roles, and track
                departmental events and projects.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canAssignDeptRoles && (
                <button
                  type="button"
                  onClick={() => onOpenDeptModal?.("assign")}
                  className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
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
            <div className="bg-white rounded-xl border border-emerald-100 px-4 py-2.5 flex items-center justify-between text-xs">
              <span className="text-emerald-800 font-medium">Scoped Branch</span>
              <input
                type="text"
                readOnly
                aria-readonly="true"
                value={lockedBranchDisplayName}
                className="border border-emerald-200 bg-emerald-50/70 text-emerald-950 rounded-lg px-2.5 py-1 text-xs font-medium cursor-not-allowed"
              />
            </div>
          )}

          {deptMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-all">
              {deptMsg}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(departments || []).length === 0 ? (
              <div className="bg-white rounded-xl border border-emerald-100 p-6 text-sm text-emerald-800/70 col-span-full">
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
                    className="bg-white rounded-xl border border-emerald-100 p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-base text-emerald-950">{dept.name}</h3>
                        {isLeader && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                            Dept Lead
                          </span>
                        )}
                      </div>
                      {branchLabel && (
                        <div className="text-xs text-emerald-700 mt-0.5">{branchLabel}</div>
                      )}
                      {dept.description && (
                        <p className="text-xs text-emerald-800/80 mt-1.5">{dept.description}</p>
                      )}
                    </div>
                    <div className="flex justify-end pt-2 border-t border-emerald-50">
                      <button
                        type="button"
                        onClick={() => onEnterWorkspace?.(dept)}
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

      {/* Modals for Create Department, Assign Role, Create Project */}
      {deptModalMode === "create" && canWriteDepartments && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onCreateDepartment}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">Create Department</h3>
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>

            {lockedBranchId ? (
              <div>
                <label className="block text-xs font-medium text-emerald-800">Branch</label>
                <input
                  type="text"
                  readOnly
                  aria-readonly="true"
                  value={lockedBranchDisplayName}
                  className="mt-1 w-full border border-emerald-200 bg-emerald-50/70 text-emerald-950 rounded-lg px-3 py-2 text-sm cursor-not-allowed"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-emerald-800">Branch</label>
                <select
                  required
                  value={newDeptBranchId}
                  onChange={(e) => onChangeNewDeptBranchId?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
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
              <label className="block text-xs font-medium text-emerald-800">Department Name</label>
              <input
                type="text"
                required
                value={newDeptName}
                onChange={(e) => onChangeNewDeptName?.(e.target.value)}
                placeholder="e.g., Music Department"
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={newDeptDesc}
                onChange={(e) => onChangeNewDeptDesc?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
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
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onAssignDeptRole}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">
                Assign Member / Department Role
              </h3>
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">Department</label>
              <select
                required
                value={assignDeptId}
                onChange={(e) => onChangeAssignDeptId?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                {(departments || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">Member</label>
              <select
                required
                value={assignMemberId}
                onChange={(e) => onChangeAssignMemberId?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                {(members || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.first_name} {m.last_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">Department Role</label>
              <select
                value={assignDeptRole}
                onChange={(e) => onChangeAssignDeptRole?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="hod">Head of Department (hod)</option>
                <option value="assistant_hod">Assistant HOD (assistant_hod)</option>
                <option value="coordinator">Coordinator (coordinator)</option>
                <option value="member">Member (member)</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs text-emerald-900">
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
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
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
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onCreateDepartmentProject}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">
                New Department Project / Cause
              </h3>
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">Project Title</label>
              <input
                type="text"
                required
                value={projectTitle}
                onChange={(e) => onChangeProjectTitle?.(e.target.value)}
                placeholder="e.g., Sound System Upgrade"
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">Target Amount</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={projectTarget}
                onChange={(e) => onChangeProjectTarget?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={projectDesc}
                onChange={(e) => onChangeProjectDesc?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseDeptModal}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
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