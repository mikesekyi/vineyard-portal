import React, { useMemo, useState } from "react";
import { formatMoney } from "./FinanceTab";

const WELLBEING_LABELS = {
  okay: "Doing Well",
  needs_support: "Needs Support",
  urgent: "Urgent Care",
};

const STAGE_LABELS = {
  hod: "With Department HOD",
  welfare_admin: "Routed to Welfare Officer",
  church_admin: "Escalated to Church Admin",
  resolved: "Resolved",
};

function formatWellbeingLabel(val) {
  const key = String(val || "").trim().toLowerCase();
  if (!key) return "—";
  return WELLBEING_LABELS[key] || key.replace(/_/g, " ");
}

function formatStageOrStatusLabel(stageVal, statusVal) {
  const stageKey = String(stageVal || "").trim().toLowerCase();
  if (STAGE_LABELS[stageKey]) return STAGE_LABELS[stageKey];
  if (stageKey) return stageKey.replace(/_/g, " ");
  const statusKey = String(statusVal || "open").trim().toLowerCase();
  return statusKey.replace(/_/g, " ");
}

export default function DepartmentsTab({
  departments = [],
  deptCauses = [],
  announcements = [],
  deptWorkspace = null,
  workspaceDeptId = "",
  activeWorkspaceDept = null,
  leaderDeptIds = new Set(),
  assignedDeptIds = new Set(),
  isGlobalAdmin = false,
  isAnyDeptLeader = false,
  isBranchScopedUser = false,
  scopedBranchId = "",
  canWriteDepartments = false,
  canAssignDeptRoles = false,
  canManageDeptWorkspace = () => false,
  branches = [],
  members = [],
  branchNameById = {},
  getBranchCurrency,
  deptMsg = "",
  onEnterWorkspace,
  onExitWorkspace,
  onOpenCreateEventModal,
  onOpenCreateAnnouncementModal,
  onOpenEventInAttendance,
  onCopyUsherCheckInLink,
  onRecordDeptContribution,
  deptModalMode = null,
  onOpenDeptModal,
  onCloseDeptModal,
  newDeptBranchId = "",
  onChangeNewDeptBranchId,
  newDeptName = "",
  onChangeNewDeptName,
  newDeptDesc = "",
  onChangeNewDeptDesc,
  onCreateDepartment,
  assignMemberId = "",
  onChangeAssignMemberId,
  assignDeptId = "",
  onChangeAssignDeptId,
  assignDeptRole = "hod",
  onChangeAssignDeptRole,
  assignPrimary = true,
  onChangeAssignPrimary,
  onAssignDeptRole,
  projectBranchId = "",
  onChangeProjectBranchId,
  projectDeptId = "",
  onChangeProjectDeptId,
  projectTitle = "",
  onChangeProjectTitle,
  projectTarget = "0.00",
  onChangeProjectTarget,
  projectDesc = "",
  onChangeProjectDesc,
  onCreateDepartmentProject,
}) {
  const [contribModalCause, setContribModalCause] = useState(null);
  const [contribMemberId, setContribMemberId] = useState("");
  const [contribName, setContribName] = useState("");
  const [contribAmount, setContribAmount] = useState("");
  const [contribMethod, setContribMethod] = useState("cash");
  const [contribDate, setContribDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [contribRef, setContribRef] = useState("");
  const [contribNotes, setContribNotes] = useState("");
  const [submittingContrib, setSubmittingContrib] = useState(false);

  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const lockedBranchDisplayName = lockedBranchId
    ? branchNameById?.[lockedBranchId] ||
      (branches || []).find((b) => String(b.id) === lockedBranchId)?.name ||
      lockedBranchId
    : "";

  const wsDept = activeWorkspaceDept || deptWorkspace?.department || null;
  const isCurrentDeptLeader = wsDept
    ? Boolean(leaderDeptIds?.has?.(String(wsDept.id)))
    : false;
  const canManageActiveWs = wsDept
    ? Boolean(canManageDeptWorkspace(wsDept.id)) || isCurrentDeptLeader
    : false;
  const canViewMemberContacts = Boolean(
    isGlobalAdmin || isCurrentDeptLeader || canManageActiveWs
  );

  const wsMembers = useMemo(
    () => (Array.isArray(deptWorkspace?.members) ? deptWorkspace.members : []),
    [deptWorkspace]
  );

  const wsMemberIdSet = useMemo(() => {
    const set = new Set();
    for (const m of wsMembers) {
      if (m.member_id) set.add(String(m.member_id));
      if (m.id) set.add(String(m.id));
    }
    return set;
  }, [wsMembers]);

  const wsEvents = useMemo(
    () => (Array.isArray(deptWorkspace?.events) ? deptWorkspace.events : []),
    [deptWorkspace]
  );

  const wsWelfare = useMemo(() => {
    if (!wsDept?.id) return [];
    const targetDeptId = String(wsDept.id);
    const rawList = Array.isArray(deptWorkspace?.welfare_reports)
      ? deptWorkspace.welfare_reports
      : [];
    return rawList.filter((w) => {
      if (w.department_id && String(w.department_id) !== targetDeptId) {
        return false;
      }
      if (w.member_id && wsMemberIdSet.size > 0) {
        return wsMemberIdSet.has(String(w.member_id));
      }
      return true;
    });
  }, [wsDept, deptWorkspace, wsMemberIdSet]);

  const wsAnnouncements = useMemo(() => {
    if (!wsDept?.id) return [];
    const targetId = String(wsDept.id);
    const mergedById = new Map();
    if (Array.isArray(deptWorkspace?.announcements)) {
      for (const a of deptWorkspace.announcements) {
        if (a?.id) mergedById.set(String(a.id), a);
      }
    }
    for (const a of announcements || []) {
      if (String(a?.department_id || "") === targetId && a?.id) {
        mergedById.set(String(a.id), a);
      }
    }
    return Array.from(mergedById.values());
  }, [wsDept, deptWorkspace, announcements]);

  const wsCauses = useMemo(() => {
    if (!wsDept?.id) return [];
    const targetId = String(wsDept.id);
    if (Array.isArray(deptWorkspace?.causes) && deptWorkspace.causes.length > 0) {
      return deptWorkspace.causes;
    }
    return (deptCauses || []).filter(
      (c) => String(c.department_id) === targetId
    );
  }, [wsDept, deptWorkspace, deptCauses]);

  const wsHods = useMemo(() => {
    if (Array.isArray(deptWorkspace?.hods) && deptWorkspace.hods.length > 0) {
      return deptWorkspace.hods;
    }
    return wsMembers.filter((m) =>
      ["hod", "assistant_hod"].includes(String(m.role || "").toLowerCase())
    );
  }, [deptWorkspace, wsMembers]);

  function openContributeModal(cause) {
    setContribModalCause(cause);
    setContribMemberId("");
    setContribName("");
    setContribAmount("");
    setContribMethod("cash");
    setContribDate(new Date().toISOString().slice(0, 10));
    setContribRef("");
    setContribNotes("");
  }

  async function handleSubmitCauseContribution(e) {
    e.preventDefault();
    if (!contribModalCause || typeof onRecordDeptContribution !== "function") return;
    setSubmittingContrib(true);
    try {
      await onRecordDeptContribution({
        cause_id: contribModalCause.id,
        department_id: contribModalCause.department_id || wsDept?.id,
        member_id: contribMemberId || null,
        contributor_name: contribName.trim() || null,
        amount: Number(contribAmount),
        payment_method: contribMethod,
        transaction_date: contribDate,
        reference_number: contribRef.trim() || null,
        notes: contribNotes.trim() || null,
      });
      setContribModalCause(null);
    } finally {
      setSubmittingContrib(false);
    }
  }

  function triggerDeptAnnouncementModal() {
    if (!wsDept?.id || typeof onOpenCreateAnnouncementModal !== "function") return;
    onOpenCreateAnnouncementModal(
      String(wsDept.id),
      lockedBranchId || (wsDept.branch_id ? String(wsDept.branch_id) : "")
    );
  }

  // Dedicated Department Workspace View
  if (workspaceDeptId && wsDept) {
    const branchLabel = wsDept.branch_id
      ? branchNameById?.[String(wsDept.branch_id)] || ""
      : "";
    const wsCurrency =
      typeof getBranchCurrency === "function"
        ? getBranchCurrency(wsDept.branch_id)
        : "GHS";

    return (
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Department Workspace
            </span>
            <h2 className="text-xl font-bold text-emerald-950">{wsDept.name}</h2>
            <p className="text-sm text-emerald-800/80">
              {wsDept.description ||
                "Manage department members, events, announcements, welfare care, and projects."}
              {branchLabel ? ` • Branch: ${branchLabel}` : ""}
              {wsHods.length > 0
                ? ` • Lead: ${wsHods.map((h) => h.full_name).join(", ")}`
                : ""}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
            {canManageActiveWs && typeof onOpenCreateAnnouncementModal === "function" && (
              <button
                type="button"
                onClick={triggerDeptAnnouncementModal}
                className="w-full sm:w-auto px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
              >
                Post Announcement
              </button>
            )}

            {canManageActiveWs && (
              <button
                type="button"
                onClick={() =>
                  onOpenCreateEventModal?.(
                    String(wsDept.id),
                    lockedBranchId || wsDept.branch_id || ""
                  )
                }
                className="w-full sm:w-auto px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Create Department Event
              </button>
            )}

            {canAssignDeptRoles && (
              <button
                type="button"
                onClick={() => {
                  onChangeAssignDeptId?.(String(wsDept.id));
                  onOpenDeptModal?.("assign");
                }}
                className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-950 text-xs font-medium hover:bg-emerald-50"
              >
                Assign Member / Role
              </button>
            )}

            {canManageActiveWs && (
              <button
                type="button"
                onClick={() => {
                  onChangeProjectDeptId?.(String(wsDept.id));
                  const targetBr = lockedBranchId || (wsDept.branch_id ? String(wsDept.branch_id) : "");
                  if (targetBr) {
                    onChangeProjectBranchId?.(targetBr);
                  }
                  onOpenDeptModal?.("project");
                }}
                className="w-full sm:w-auto px-3.5 py-2 rounded-lg bg-emerald-800 text-white text-xs font-medium hover:bg-emerald-900"
              >
                New Project / Cause
              </button>
            )}

            <button
              type="button"
              onClick={() => onExitWorkspace?.()}
              className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
            >
              ← All Departments
            </button>
          </div>
        </div>

        {deptMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
            {deptMsg}
          </div>
        )}

        {/* Workspace Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="bg-white rounded-xl border border-emerald-100 p-3.5">
            <div className="text-xs text-emerald-700">Members</div>
            <div className="text-lg font-bold text-emerald-950">{wsMembers.length}</div>
          </div>
          <div className="bg-white rounded-xl border border-emerald-100 p-3.5">
            <div className="text-xs text-emerald-700">Department Events</div>
            <div className="text-lg font-bold text-emerald-950">{wsEvents.length}</div>
          </div>
          <div className="bg-white rounded-xl border border-emerald-100 p-3.5">
            <div className="text-xs text-emerald-700">Announcements</div>
            <div className="text-lg font-bold text-emerald-950">
              {wsAnnouncements.length}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-emerald-100 p-3.5">
            <div className="text-xs text-emerald-700">Projects / Causes</div>
            <div className="text-lg font-bold text-emerald-950">{wsCauses.length}</div>
          </div>
          <div className="col-span-2 sm:col-span-1 bg-white rounded-xl border border-emerald-100 p-3.5">
            <div className="text-xs text-emerald-700">Welfare Reports</div>
            <div className="text-lg font-bold text-emerald-950">{wsWelfare.length}</div>
          </div>
        </div>

        {/* Members + Events Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">
                Department Members ({wsMembers.length})
              </h3>
            </div>

            {wsMembers.length === 0 ? (
              <p className="text-sm text-emerald-800/70">
                No members assigned to this department yet.
              </p>
            ) : (
              <>
                <div className="md:hidden divide-y divide-emerald-100">
                  {wsMembers.map((m, i) => {
                    const roleTag = m.role || "member";
                    const isLeader = ["hod", "assistant_hod"].includes(
                      String(roleTag).toLowerCase()
                    );
                    const contactText = canViewMemberContacts
                      ? [m.phone, m.email].filter(Boolean).join(" • ") || "No contact info"
                      : "Visible to HOD & Admin";

                    return (
                      <div key={m.member_id || m.id || i} className="py-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-sm text-emerald-950">
                            {m.full_name}
                          </span>
                          <span
                            className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                              isLeader
                                ? "bg-emerald-100 text-emerald-950 border border-emerald-200"
                                : "bg-emerald-50 text-emerald-800"
                            }`}
                          >
                            {roleTag}
                            {m.is_primary ? " • Primary" : ""}
                          </span>
                        </div>
                        <div className="text-xs text-emerald-800 break-all">{contactText}</div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-emerald-100 text-[11px] font-semibold uppercase text-emerald-700">
                        <th className="py-2 pr-3">Member</th>
                        <th className="py-2 px-3">Contact</th>
                        <th className="py-2 pl-3 text-right">Role</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-50">
                      {wsMembers.map((m, i) => {
                        const roleTag = m.role || "member";
                        const isLeader = ["hod", "assistant_hod"].includes(
                          String(roleTag).toLowerCase()
                        );
                        const contactText = canViewMemberContacts
                          ? [m.phone, m.email].filter(Boolean).join(" • ") || "No contact info"
                          : "Visible to HOD & Admin";

                        return (
                          <tr key={m.member_id || m.id || i}>
                            <td className="py-2.5 pr-3 font-medium text-emerald-950">
                              {m.full_name}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-emerald-800">
                              {contactText}
                            </td>
                            <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                              <span
                                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                                  isLeader
                                    ? "bg-emerald-100 text-emerald-950 border border-emerald-200"
                                    : "bg-emerald-50 text-emerald-800"
                                }`}
                              >
                                {roleTag}
                                {m.is_primary ? " • Primary" : ""}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">
                Department Events ({wsEvents.length})
              </h3>
            </div>

            {wsEvents.length === 0 ? (
              <p className="text-sm text-emerald-800/70">
                No events scheduled for this department yet.
              </p>
            ) : (
              <>
                <div className="md:hidden divide-y divide-emerald-100">
                  {wsEvents.map((ev) => (
                    <div key={ev.id} className="py-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-medium text-sm text-emerald-950">{ev.title}</div>
                          <div className="text-xs text-emerald-700 mt-0.5">
                            {ev.event_date}
                            {ev.start_time ? ` • ${ev.start_time}` : ""}
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-emerald-900 shrink-0">
                          {ev.attendance_count ?? 0} checked in
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {typeof onCopyUsherCheckInLink === "function" && ev.qr_token && (
                          <button
                            type="button"
                            onClick={() => onCopyUsherCheckInLink(ev)}
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                          >
                            Copy Link
                          </button>
                        )}
                        {typeof onOpenEventInAttendance === "function" && (
                          <button
                            type="button"
                            onClick={() => onOpenEventInAttendance(ev)}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                          >
                            Attendance
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-emerald-100 text-[11px] font-semibold uppercase text-emerald-700">
                        <th className="py-2 pr-3">Event</th>
                        <th className="py-2 px-3">Schedule</th>
                        <th className="py-2 pl-3 text-right">Attendance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-emerald-50">
                      {wsEvents.map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-2.5 pr-3 font-medium text-emerald-950">
                            {ev.title}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-emerald-700">
                            {ev.event_date}
                            {ev.start_time ? ` • ${ev.start_time}` : ""}
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <span className="text-xs font-semibold text-emerald-900">
                                {ev.attendance_count ?? 0} checked in
                              </span>
                              {typeof onCopyUsherCheckInLink === "function" && ev.qr_token && (
                                <button
                                  type="button"
                                  onClick={() => onCopyUsherCheckInLink(ev)}
                                  className="px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                                >
                                  Copy Link
                                </button>
                              )}
                              {typeof onOpenEventInAttendance === "function" && (
                                <button
                                  type="button"
                                  onClick={() => onOpenEventInAttendance(ev)}
                                  className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                                >
                                  Attendance
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Department Announcements Card */}
        <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-emerald-950">
              Department Announcements ({wsAnnouncements.length})
            </h3>
            {canManageActiveWs && typeof onOpenCreateAnnouncementModal === "function" && (
              <button
                type="button"
                onClick={triggerDeptAnnouncementModal}
                className="w-full sm:w-auto px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                + Post Announcement
              </button>
            )}
          </div>

          {wsAnnouncements.length === 0 ? (
            <p className="text-sm text-emerald-800/70">
              No announcements posted for this department yet.
            </p>
          ) : (
            <div className="divide-y divide-emerald-50 text-sm">
              {wsAnnouncements.map((post) => (
                <div key={post.id} className="py-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-emerald-950">
                      {post.title}
                    </div>
                    <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 capitalize">
                      {post.category || "announcement"}
                    </span>
                  </div>
                  {(post.scripture_reference || post.scripture_text) && (
                    <div className="text-xs italic text-emerald-800 bg-emerald-50/50 border-l-2 border-emerald-500 pl-2.5 py-1 rounded-r">
                      {post.scripture_reference && (
                        <span className="font-semibold not-italic mr-1.5">
                          {post.scripture_reference}:
                        </span>
                      )}
                      {post.scripture_text}
                    </div>
                  )}
                  <p className="text-xs text-emerald-900/90 whitespace-pre-line">
                    {post.body}
                  </p>
                  <div className="text-[11px] text-emerald-700/80">
                    {post.author_name ? `By ${post.author_name}` : ""}
                    {post.created_at
                      ? ` • ${String(post.created_at).slice(0, 10)}`
                      : ""}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Projects / Causes Card */}
        <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-emerald-950">
              Department Projects / Causes ({wsCauses.length})
            </h3>
            {canManageActiveWs && (
              <button
                type="button"
                onClick={() => {
                  onChangeProjectDeptId?.(String(wsDept.id));
                  const targetBr = lockedBranchId || (wsDept.branch_id ? String(wsDept.branch_id) : "");
                  if (targetBr) {
                    onChangeProjectBranchId?.(targetBr);
                  }
                  onOpenDeptModal?.("project");
                }}
                className="w-full sm:w-auto px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                + New Project / Cause
              </button>
            )}
          </div>

          {wsCauses.length === 0 ? (
            <p className="text-sm text-emerald-800/70">
              No projects for this department yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {wsCauses.map((cause) => {
                const collected = Number(cause.collected_amount || 0);
                const target = Number(cause.target_amount || 0);
                const pct =
                  target > 0
                    ? Math.min(100, Math.round((collected / target) * 100))
                    : collected > 0
                    ? 100
                    : 0;
                const curr = cause.currency || wsCurrency;

                return (
                  <div
                    key={cause.id}
                    className="rounded-xl border border-emerald-100 p-4 space-y-2.5 bg-emerald-50/15"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-emerald-950">
                          {cause.title}
                        </div>
                        {cause.description && (
                          <p className="text-xs text-emerald-800/80 mt-0.5">
                            {cause.description}
                          </p>
                        )}
                      </div>
                      {canManageActiveWs &&
                        typeof onRecordDeptContribution === "function" && (
                          <button
                            type="button"
                            onClick={() => openContributeModal(cause)}
                            className="w-full sm:w-auto px-2.5 py-1.5 sm:py-1 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 shrink-0"
                          >
                            Record Gift
                          </button>
                        )}
                    </div>

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-medium text-emerald-900">
                        <span>Collected: {formatMoney(collected, curr)}</span>
                        <span>
                          {target > 0
                            ? `Target: ${formatMoney(target, curr)} (${pct}%)`
                            : "Open target"}
                        </span>
                      </div>
                      {target > 0 && (
                        <div className="h-2 w-full rounded-full bg-emerald-100 overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Department Welfare Reports Card */}
        <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-base text-emerald-950">
              Department Welfare & Care ({wsWelfare.length})
            </h3>
          </div>

          {wsWelfare.length === 0 ? (
            <p className="text-sm text-emerald-800/70">
              No welfare reports logged for this department yet.
            </p>
          ) : (
            <>
              <div className="md:hidden divide-y divide-emerald-100">
                {wsWelfare.map((w) => (
                  <div key={w.id} className="py-3 space-y-1.5">
                    <div className="font-medium text-sm text-emerald-950">{w.summary}</div>
                    {w.details && (
                      <p className="text-xs text-emerald-800/85">{w.details}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                        {formatWellbeingLabel(w.wellbeing_status)}
                      </span>
                      <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-900">
                        {formatStageOrStatusLabel(w.stage, w.status)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-emerald-100 text-[11px] font-semibold uppercase text-emerald-700">
                      <th className="py-2 pr-3">Report</th>
                      <th className="py-2 px-3">Notes</th>
                      <th className="py-2 px-3">Wellbeing</th>
                      <th className="py-2 pl-3 text-right">Care Stage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-50">
                    {wsWelfare.map((w) => (
                      <tr key={w.id}>
                        <td className="py-2.5 pr-3 font-medium text-emerald-950">
                          {w.summary}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-emerald-800/85">
                          {w.details || "—"}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                            {formatWellbeingLabel(w.wellbeing_status)}
                          </span>
                        </td>
                        <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                          <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-900">
                            {formatStageOrStatusLabel(w.stage, w.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Assign Member / Role Modal */}
        {deptModalMode === "assign" && canAssignDeptRoles && (
          <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
            <form
              onSubmit={onAssignDeptRole}
              className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-base text-emerald-950">
                  Assign Member to Department
                </h3>
                <button
                  type="button"
                  onClick={() => onCloseDeptModal?.()}
                  className="text-xs text-emerald-700 underline"
                >
                  Cancel
                </button>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Member
                </label>
                <select
                  value={assignMemberId}
                  onChange={(e) => onChangeAssignMemberId?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.first_name} {m.last_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Department
                </label>
                <select
                  value={assignDeptId}
                  onChange={(e) => onChangeAssignDeptId?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-800">
                    Role
                  </label>
                  <select
                    value={assignDeptRole}
                    onChange={(e) => onChangeAssignDeptRole?.(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="hod">HOD</option>
                    <option value="assistant_hod">Assistant HOD</option>
                    <option value="coordinator">Coordinator</option>
                    <option value="member">Member</option>
                  </select>
                </div>
                <div className="flex items-end pb-1 sm:pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-emerald-900">
                    <input
                      type="checkbox"
                      checked={Boolean(assignPrimary)}
                      onChange={(e) => onChangeAssignPrimary?.(e.target.checked)}
                    />
                    Primary department
                  </label>
                </div>
              </div>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onCloseDeptModal?.()}
                  className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  Save Assignment
                </button>
              </div>
            </form>
          </div>
        )}

        {/* New Project / Cause Modal */}
        {deptModalMode === "project" && canManageActiveWs && (
          <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
            <form
              onSubmit={onCreateDepartmentProject}
              className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-base text-emerald-950">
                  New Department Project / Cause
                </h3>
                <button
                  type="button"
                  onClick={() => onCloseDeptModal?.()}
                  className="text-xs text-emerald-700 underline"
                >
                  Cancel
                </button>
              </div>
              {lockedBranchId && (
                <div>
                  <label className="block text-xs font-medium text-emerald-800">
                    Branch
                  </label>
                  <input
                    type="text"
                    readOnly
                    aria-readonly="true"
                    value={lockedBranchDisplayName}
                    className="mt-1 w-full border border-emerald-200 bg-emerald-50/70 text-emerald-950 rounded-lg px-3 py-2 text-sm cursor-not-allowed"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Title
                </label>
                <input
                  type="text"
                  required
                  value={projectTitle}
                  onChange={(e) => onChangeProjectTitle?.(e.target.value)}
                  placeholder="e.g., Sound Equipment Fund"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Target Amount ({wsCurrency})
                </label>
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
                <input
                  type="text"
                  value={projectDesc}
                  onChange={(e) => onChangeProjectDesc?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onCloseDeptModal?.()}
                  className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  Create Project
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Record Department Contribution Modal */}
        {contribModalCause && (
          <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
            <form
              onSubmit={handleSubmitCauseContribution}
              className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-base text-emerald-950">
                  Record Gift • {contribModalCause.title}
                </h3>
                <button
                  type="button"
                  onClick={() => setContribModalCause(null)}
                  className="text-xs text-emerald-700 underline"
                >
                  Cancel
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Member (Optional)
                </label>
                <select
                  value={contribMemberId}
                  onChange={(e) => setContribMemberId(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">Anonymous / Custom Name</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.first_name} {m.last_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Contributor Name (Optional)
                </label>
                <input
                  type="text"
                  value={contribName}
                  onChange={(e) => setContribName(e.target.value)}
                  placeholder="Leave blank to use selected member"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-800">
                    Amount ({contribModalCause.currency || wsCurrency})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={contribAmount}
                    onChange={(e) => setContribAmount(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-800">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={contribDate}
                    onChange={(e) => setContribDate(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-emerald-800">
                    Payment Method
                  </label>
                  <select
                    value={contribMethod}
                    onChange={(e) => setContribMethod(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="cash">Cash</option>
                    <option value="mobile_money">Mobile Money</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-800">
                    Reference (Optional)
                  </label>
                  <input
                    type="text"
                    value={contribRef}
                    onChange={(e) => setContribRef(e.target.value)}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={contribNotes}
                  onChange={(e) => setContribNotes(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setContribModalCause(null)}
                  className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingContrib}
                  className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                >
                  {submittingContrib ? "Saving..." : "Save Contribution"}
                </button>
              </div>
            </form>
          </div>
        )}
      </section>
    );
  }

  // Departments List View
  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">
            Departments & Projects
          </h2>
          <p className="text-sm text-emerald-800/80">
            {isGlobalAdmin || isAnyDeptLeader
              ? "Open a department workspace to manage members, events, announcements, welfare care, and projects."
              : "Your assigned ministry departments."}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          {canAssignDeptRoles && departments.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenDeptModal?.("assign")}
              className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-950 text-xs sm:text-sm font-medium hover:bg-emerald-50"
            >
              Assign Member / Role
            </button>
          )}
          {canWriteDepartments && (
            <button
              type="button"
              onClick={() => {
                if (lockedBranchId) {
                  onChangeNewDeptBranchId?.(lockedBranchId);
                } else if (!newDeptBranchId && branches[0]) {
                  onChangeNewDeptBranchId?.(String(branches[0].id));
                }
                onOpenDeptModal?.("create");
              }}
              className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs sm:text-sm font-medium hover:bg-emerald-700 shrink-0"
            >
              Create Department
            </button>
          )}
        </div>
      </div>

      {deptMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {deptMsg}
        </div>
      )}

      {departments.length === 0 ? (
        <div className="bg-white rounded-xl border border-emerald-100 p-6 text-sm text-emerald-800/70">
          No departments available yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {departments.map((dept) => {
            const idStr = String(dept.id);
            const isLeader = leaderDeptIds?.has?.(idStr);
            const isAssigned = assignedDeptIds?.has?.(idStr);
            const canOpen =
              isGlobalAdmin || isLeader || isAssigned || canManageDeptWorkspace(dept.id);

            return (
              <div
                key={dept.id}
                className="bg-white rounded-xl border border-emerald-100 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-base text-emerald-950">
                      {dept.name}
                    </h3>
                    {isLeader && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900">
                        HOD
                      </span>
                    )}
                  </div>
                  {dept.description && (
                    <p className="text-xs text-emerald-800/80">{dept.description}</p>
                  )}
                  {dept.branch_id && branchNameById?.[String(dept.branch_id)] && (
                    <p className="text-[11px] text-emerald-700">
                      Branch: {branchNameById[String(dept.branch_id)]}
                    </p>
                  )}
                </div>

                {canOpen && (
                  <button
                    type="button"
                    onClick={() => onEnterWorkspace?.(dept)}
                    className="w-full py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    Open Workspace
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Department Modal */}
      {deptModalMode === "create" && canWriteDepartments && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={onCreateDepartment}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">
                Create Department
              </h3>
              <button
                type="button"
                onClick={() => onCloseDeptModal?.()}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>
            {lockedBranchId ? (
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Branch
                </label>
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
                <label className="block text-xs font-medium text-emerald-800">
                  Branch
                </label>
                <select
                  required
                  value={newDeptBranchId}
                  onChange={(e) => onChangeNewDeptBranchId?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Department Name
              </label>
              <input
                type="text"
                required
                value={newDeptName}
                onChange={(e) => onChangeNewDeptName?.(e.target.value)}
                placeholder="e.g., Choir, Ushering, Media"
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Description (Optional)
              </label>
              <input
                type="text"
                value={newDeptDesc}
                onChange={(e) => onChangeNewDeptDesc?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => onCloseDeptModal?.()}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Create Department
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assign Member / Role Modal */}
      {deptModalMode === "assign" && canAssignDeptRoles && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={onAssignDeptRole}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">
                Assign Member to Department
              </h3>
              <button
                type="button"
                onClick={() => onCloseDeptModal?.()}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Member
              </label>
              <select
                value={assignMemberId}
                onChange={(e) => onChangeAssignMemberId?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.first_name} {m.last_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Department
              </label>
              <select
                value={assignDeptId}
                onChange={(e) => onChangeAssignDeptId?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Role
                </label>
                <select
                  value={assignDeptRole}
                  onChange={(e) => onChangeAssignDeptRole?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="hod">HOD</option>
                  <option value="assistant_hod">Assistant HOD</option>
                  <option value="coordinator">Coordinator</option>
                  <option value="member">Member</option>
                </select>
              </div>
              <div className="flex items-end pb-1 sm:pb-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-emerald-900">
                  <input
                    type="checkbox"
                    checked={Boolean(assignPrimary)}
                    onChange={(e) => onChangeAssignPrimary?.(e.target.checked)}
                  />
                  Primary department
                </label>
              </div>
            </div>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => onCloseDeptModal?.()}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Save Assignment
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}