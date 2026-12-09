import React, { useMemo } from "react";
import { sortEventsNewestFirst, sortMembersAlphabetically } from "../utils/formatters";

export default function DepartmentsTab({
  departments,
  deptCauses,
  deptWorkspace,
  workspaceDeptId,
  activeWorkspaceDept,
  leaderDeptIds,
  assignedDeptIds,
  isGlobalAdmin,
  isAnyDeptLeader,
  canWriteDepartments,
  canAssignDeptRoles,
  canManageDeptWorkspace,
  branches,
  members,
  branchNameById,
  getBranchCurrency,
  deptMsg,
  onEnterWorkspace,
  onExitWorkspace,
  onOpenCreateEventModal,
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
  const sortedWorkspaceMembers = useMemo(
    () => sortMembersAlphabetically(deptWorkspace?.members || []),
    [deptWorkspace]
  );

  const sortedWorkspaceEvents = useMemo(
    () => sortEventsNewestFirst(deptWorkspace?.events || []),
    [deptWorkspace]
  );

  const manageableDepts = useMemo(
    () => (departments || []).filter((d) => isGlobalAdmin || leaderDeptIds?.has(String(d.id))),
    [departments, isGlobalAdmin, leaderDeptIds]
  );

  const canManageDept = (deptId) => {
    if (typeof canManageDeptWorkspace === "function") {
      return Boolean(canManageDeptWorkspace(deptId));
    }
    return Boolean(isGlobalAdmin || leaderDeptIds?.has(String(deptId)));
  };

  const formatCurrency = (branchId, fallbackCurrency) => {
    if (typeof getBranchCurrency === "function") {
      return getBranchCurrency(branchId, fallbackCurrency);
    }
    return fallbackCurrency || "GHS";
  };

  const handleOpenWorkspaceClick = (dept) => {
    if (typeof onEnterWorkspace === "function") {
      onEnterWorkspace(dept);
    }
  };

  const handleExitWorkspaceClick = () => {
    if (typeof onExitWorkspace === "function") {
      onExitWorkspace();
    }
  };

  const handleCloseModalClick = () => {
    if (typeof onCloseDeptModal === "function") {
      onCloseDeptModal();
    }
  };

  const workspaceCanManage = activeWorkspaceDept
    ? canManageDept(activeWorkspaceDept.id)
    : false;

  return (
    <section className="space-y-6">
      {workspaceDeptId && activeWorkspaceDept ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold uppercase text-emerald-700">
                {workspaceCanManage
                  ? "Department Workspace"
                  : "Department Workspace (View Only)"}
              </span>
              <h2 className="text-xl font-bold text-emerald-950">{activeWorkspaceDept.name}</h2>
              <p className="text-sm text-emerald-800/80">
                {activeWorkspaceDept.description ||
                  (workspaceCanManage
                    ? "Manage department members, events, and projects."
                    : "View department members, events, and projects.")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {workspaceCanManage && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      typeof onOpenCreateEventModal === "function" &&
                      onOpenCreateEventModal(
                        String(activeWorkspaceDept.id),
                        String(activeWorkspaceDept.branch_id || "")
                      )
                    }
                    className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    Create Department Event
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof onChangeAssignDeptId === "function") {
                        onChangeAssignDeptId(String(activeWorkspaceDept.id));
                      }
                      if (typeof onOpenDeptModal === "function") {
                        onOpenDeptModal("assign");
                      }
                    }}
                    className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                  >
                    Assign Member / Role
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof onChangeProjectDeptId === "function") {
                        onChangeProjectDeptId(String(activeWorkspaceDept.id));
                      }
                      if (
                        activeWorkspaceDept.branch_id &&
                        typeof onChangeProjectBranchId === "function"
                      ) {
                        onChangeProjectBranchId(String(activeWorkspaceDept.branch_id));
                      }
                      if (typeof onOpenDeptModal === "function") {
                        onOpenDeptModal("project");
                      }
                    }}
                    className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                  >
                    New Project / Cause
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleExitWorkspaceClick}
                className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
              <h3 className="font-semibold text-base text-emerald-950">
                Department Members ({sortedWorkspaceMembers.length})
              </h3>
              {sortedWorkspaceMembers.length === 0 ? (
                <p className="text-sm text-emerald-800/70">No members assigned yet.</p>
              ) : (
                <div className="divide-y divide-emerald-50 text-sm">
                  {sortedWorkspaceMembers.map((dm) => (
                    <div
                      key={dm.member_id}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-medium text-emerald-950">{dm.full_name}</div>
                        <div className="text-xs text-emerald-700">{dm.phone || "—"}</div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-xs font-medium">
                        {dm.role}
                        {dm.is_primary ? " • Primary" : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
              <h3 className="font-semibold text-base text-emerald-950">
                Department Events ({sortedWorkspaceEvents.length})
              </h3>
              {sortedWorkspaceEvents.length === 0 ? (
                <p className="text-sm text-emerald-800/70">No events for this department yet.</p>
              ) : (
                <div className="divide-y divide-emerald-50 text-sm">
                  {sortedWorkspaceEvents.map((ev) => (
                    <div key={ev.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-emerald-950">{ev.title}</div>
                        <div className="text-xs text-emerald-700">
                          {ev.event_date}
                          {ev.start_time ? ` • ${ev.start_time}` : ""} • {ev.event_type}
                        </div>
                      </div>
                      {workspaceCanManage && (
                        <span className="text-xs font-semibold text-emerald-900">
                          {ev.attendance_count ?? 0} checked in
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
            <h3 className="font-semibold text-base text-emerald-950">Department Projects / Causes</h3>
            {(deptCauses || []).filter(
              (c) => String(c.department_id) === String(activeWorkspaceDept.id)
            ).length === 0 ? (
              <p className="text-sm text-emerald-800/70">No projects for this department yet.</p>
            ) : (
              <div className="divide-y divide-emerald-50 text-sm">
                {(deptCauses || [])
                  .filter((c) => String(c.department_id) === String(activeWorkspaceDept.id))
                  .map((c) => {
                    const projCurr = formatCurrency(c.branch_id, c.currency);
                    return (
                      <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-emerald-950">{c.title}</div>
                          {c.description && (
                            <div className="text-xs text-emerald-700">{c.description}</div>
                          )}
                        </div>
                        <span className="text-xs font-semibold text-emerald-900">
                          {projCurr} {c.collected_amount ?? "0.00"} / {c.target_amount ?? "0.00"}
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-emerald-950">Departments & Projects</h2>
              <p className="text-sm text-emerald-800/80">
                {isAnyDeptLeader || canWriteDepartments
                  ? "View existing departments, open department workspaces, assign roles, and track departmental projects."
                  : "View your assigned department workspace, members, events, and projects."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canWriteDepartments && (
                <button
                  type="button"
                  onClick={() => typeof onOpenDeptModal === "function" && onOpenDeptModal("create")}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  Create Department
                </button>
              )}
              {canAssignDeptRoles && (
                <button
                  type="button"
                  onClick={() => typeof onOpenDeptModal === "function" && onOpenDeptModal("assign")}
                  className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                >
                  Assign Role
                </button>
              )}
              {(canWriteDepartments || isAnyDeptLeader) && (
                <button
                  type="button"
                  onClick={() => typeof onOpenDeptModal === "function" && onOpenDeptModal("project")}
                  className="px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                >
                  New Project / Cause
                </button>
              )}
            </div>
          </div>

          {deptMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
              {deptMsg}
            </div>
          )}

          <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
                <tr>
                  <th className="py-3 px-4 whitespace-nowrap">Department</th>
                  <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                  <th className="py-3 px-4 whitespace-nowrap">Description</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-50">
                {(departments || []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 px-4 text-center text-emerald-800/70">
                      No departments available yet.
                    </td>
                  </tr>
                ) : (
                  departments.map((d) => (
                    <tr key={d.id} className="hover:bg-emerald-50/40">
                      <td className="py-3 px-4 font-medium whitespace-nowrap">
                        <span>{d.name}</span>
                        {leaderDeptIds?.has(String(d.id)) ? (
                          <span className="ml-2 text-xs px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            Department Leader
                          </span>
                        ) : (
                          !isGlobalAdmin && (
                            <span className="ml-2 text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                              View Only
                            </span>
                          )
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {branchNameById?.[String(d.branch_id)] || "—"}
                      </td>
                      <td className="py-3 px-4">{d.description || "—"}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenWorkspaceClick(d)}
                          className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                        >
                          Open Workspace
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {(deptCauses || []).length > 0 && (
            <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
              <h3 className="font-semibold text-base text-emerald-950">
                Department Projects & Causes
              </h3>
              <div className="divide-y divide-emerald-50 text-sm">
                {deptCauses
                  .filter(
                    (c) => isGlobalAdmin || assignedDeptIds?.has(String(c.department_id))
                  )
                  .map((c) => {
                    const projCurr = formatCurrency(c.branch_id, c.currency);
                    return (
                      <div
                        key={c.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <span className="font-medium text-emerald-950">{c.title}</span>
                          <span className="text-xs text-emerald-700 ml-2">
                            {c.department_name ||
                              branchNameById?.[String(c.department_id)] ||
                              "Department"}
                          </span>
                          {c.description && (
                            <p className="text-xs text-emerald-800/75 mt-0.5">{c.description}</p>
                          )}
                        </div>
                        <div className="text-right text-xs">
                          <span className="font-semibold text-emerald-900">
                            {projCurr} {c.collected_amount ?? "0.00"} / {c.target_amount ?? "0.00"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </>
      )}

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
                onClick={handleCloseModalClick}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">Branch</label>
              <select
                required
                value={newDeptBranchId}
                onChange={(e) => onChangeNewDeptBranchId?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              >
                {(branches || []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">Department Name</label>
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
              <label className="block text-xs font-medium text-emerald-800">Description</label>
              <input
                type="text"
                value={newDeptDesc}
                onChange={(e) => onChangeNewDeptDesc?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleCloseModalClick}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Create Department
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
              <h3 className="font-semibold text-base text-emerald-950">Assign Department Role</h3>
              <button
                type="button"
                onClick={handleCloseModalClick}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">Member</label>
              <select
                value={assignMemberId}
                onChange={(e) => onChangeAssignMemberId?.(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              >
                {(members || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.first_name} {m.last_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Department</label>
                <select
                  value={assignDeptId}
                  onChange={(e) => onChangeAssignDeptId?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  {manageableDepts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Role</label>
                <select
                  value={assignDeptRole}
                  onChange={(e) => onChangeAssignDeptRole?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="hod">HOD</option>
                  <option value="assistant_hod">Assistant HOD</option>
                  <option value="coordinator">Coordinator</option>
                  <option value="member">Member</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-emerald-900">
              <input
                type="checkbox"
                checked={assignPrimary}
                onChange={(e) => onChangeAssignPrimary?.(e.target.checked)}
              />
              <span>Set as primary department</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleCloseModalClick}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
              >
                Save Assignment
              </button>
            </div>
          </form>
        </div>
      )}

      {deptModalMode === "project" && (canWriteDepartments || isAnyDeptLeader) && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onCreateDepartmentProject}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">Create Department Project</h3>
              <button
                type="button"
                onClick={handleCloseModalClick}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Branch</label>
                <select
                  required
                  value={projectBranchId}
                  onChange={(e) => onChangeProjectBranchId?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  {(branches || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Department</label>
                <select
                  required
                  value={projectDeptId}
                  onChange={(e) => onChangeProjectDeptId?.(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  {manageableDepts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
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
              <label className="block text-xs font-medium text-emerald-800">
                Target Amount ({formatCurrency(projectBranchId)})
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
              <label className="block text-xs font-medium text-emerald-800">Description</label>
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
                onClick={handleCloseModalClick}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Save Project
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}