import React from "react";

export default function MembersTab({
  members,
  branches,
  users,
  branchNameById,
  canWriteMembers,
  canViewAllContributions,
  memberSearch,
  onChangeMemberSearch,
  memberBranchFilter,
  onChangeMemberBranchFilter,
  memberStatusFilter,
  onChangeMemberStatusFilter,
  onSearchMembers,
  memberMsg,
  latestCreatedInvite,
  onDismissLatestInvite,
  memberInviteLinks,
  inactiveReasons,
  viewedMember,
  viewedMemberDepts,
  onViewMemberDetails,
  onCloseViewedMember,
  onViewMemberContributions,
  onPrintMemberPass,
  onGenerateInviteLink,
  onCopyText,
  onCopyMemberSignupLink,
  inactiveTargetMember,
  inactiveReasonInput,
  inactiveError,
  onOpenMarkInactiveModal,
  onChangeInactiveReasonInput,
  onCloseMarkInactiveModal,
  onConfirmMarkInactive,
  memberModalMode,
  memberForm,
  onChangeMemberForm,
  onOpenCreateMember,
  onStartEditMember,
  onCloseMemberModal,
  onSaveMember,
}) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Members & Directory</h2>
          <p className="text-sm text-emerald-800/80">
            Sheet-style member directory (A–Z) with single-line rows; click View for full details
            and actions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          {canWriteMembers && (
            <>
              <button
                type="button"
                onClick={() => onCopyMemberSignupLink(memberBranchFilter)}
                className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-sm font-medium hover:bg-emerald-50"
              >
                Copy Member Signup Link
              </button>
              <button
                type="button"
                onClick={onOpenCreateMember}
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
              >
                Create Member
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row flex-wrap gap-2">
        <input
          type="text"
          value={memberSearch}
          onChange={(e) => onChangeMemberSearch(e.target.value)}
          placeholder="Search name, phone, email..."
          className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
        />
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <select
            value={memberBranchFilter}
            onChange={(e) => onChangeMemberBranchFilter(e.target.value)}
            className="w-full sm:w-auto border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
          >
            <option value="">All Branches</option>
            {(branches || []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select
            value={memberStatusFilter}
            onChange={(e) => onChangeMemberStatusFilter(e.target.value)}
            className="w-full sm:w-auto border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <button
            type="button"
            onClick={onSearchMembers}
            className="w-full sm:w-auto px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800 shrink-0"
          >
            Search
          </button>
        </div>
      </div>

      {memberMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-all">
          {memberMsg}
        </div>
      )}

      {latestCreatedInvite && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="min-w-0 flex-1">
            <span className="font-semibold text-emerald-950">
              Member Login Link ({latestCreatedInvite.memberName}):{" "}
            </span>
            <a
              href={latestCreatedInvite.inviteUrl}
              target="_blank"
              rel="noreferrer"
              className="underline text-emerald-800 break-all"
            >
              {latestCreatedInvite.inviteUrl}
            </a>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onCopyText(latestCreatedInvite.inviteUrl, "Invite link")}
              className="px-2.5 py-1 rounded border border-emerald-300 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-100"
            >
              Copy Link
            </button>
            <button
              type="button"
              onClick={onDismissLatestInvite}
              className="text-xs text-emerald-800 underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Sheet-Style One-Line Member Table */}
      <div className="bg-white rounded-xl border border-emerald-200 overflow-x-auto">
        <table className="w-full text-left text-sm border-collapse">
          <thead className="bg-emerald-50 border-b border-emerald-200 text-xs font-semibold text-emerald-950">
            <tr>
              <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">Name</th>
              <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">Phone</th>
              <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">Email</th>
              <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">
                Branch
              </th>
              <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">
                Address
              </th>
              <th className="py-2.5 px-3.5 border-r border-emerald-100 whitespace-nowrap">
                Status
              </th>
              <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-emerald-100">
            {(members || []).length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 px-4 text-center text-emerald-800/70">
                  No members found.
                </td>
              </tr>
            ) : (
              members.map((m) => {
                const fullName = `${m.first_name || ""} ${m.last_name || ""}`.trim();
                return (
                  <tr key={m.id} className="hover:bg-emerald-50/40">
                    <td className="py-2 px-3.5 border-r border-emerald-50 font-medium whitespace-nowrap max-w-[200px] truncate">
                      {fullName}
                    </td>
                    <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap">
                      {m.phone || "—"}
                    </td>
                    <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap max-w-[210px] truncate">
                      {m.email || "—"}
                    </td>
                    <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap">
                      {branchNameById[String(m.branch_id)] || "—"}
                    </td>
                    <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap max-w-[220px] truncate">
                      {m.address || "—"}
                    </td>
                    <td className="py-2 px-3.5 border-r border-emerald-50 whitespace-nowrap">
                      <span
                        className={`inline-block text-xs font-medium px-2 py-0.5 rounded ${
                          m.membership_status === "inactive"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {m.membership_status}
                      </span>
                    </td>
                    <td className="py-2 px-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onViewMemberDetails(m)}
                        className="px-2.5 py-1 rounded border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Member Details Modal */}
      {viewedMember && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-emerald-950">
                  {viewedMember.first_name} {viewedMember.last_name}
                </h3>
                <p className="text-xs text-emerald-700">Member Details & Vital Information</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {canViewAllContributions && (
                  <button
                    type="button"
                    onClick={() => onViewMemberContributions(viewedMember)}
                    className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                  >
                    View Contributions
                  </button>
                )}
                {(viewedMember.qr_payload || viewedMember.qr_token) && (
                  <button
                    type="button"
                    onClick={() => onPrintMemberPass(viewedMember)}
                    className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                  >
                    Print QR Pass
                  </button>
                )}
                {canWriteMembers && (
                  <button
                    type="button"
                    onClick={() => onGenerateInviteLink(viewedMember)}
                    className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                  >
                    Resend Invite Link
                  </button>
                )}
                {canWriteMembers && viewedMember.membership_status !== "inactive" && (
                  <button
                    type="button"
                    onClick={() => onOpenMarkInactiveModal(viewedMember)}
                    className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-medium hover:bg-amber-200"
                  >
                    Mark Inactive
                  </button>
                )}
                {canWriteMembers && (
                  <button
                    type="button"
                    onClick={() => onStartEditMember(viewedMember)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    Edit Member
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCloseViewedMember}
                  className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-sm pt-3 border-t border-emerald-100">
              <div>
                <span className="text-xs text-emerald-700 block">Branch</span>
                <span className="font-medium">
                  {branchNameById[String(viewedMember.branch_id)] ||
                    viewedMember.branch_id ||
                    "—"}
                </span>
              </div>
              <div>
                <span className="text-xs text-emerald-700 block">Phone</span>
                <span className="font-medium">{viewedMember.phone || "—"}</span>
              </div>
              <div>
                <span className="text-xs text-emerald-700 block">Email</span>
                <span className="font-medium">{viewedMember.email || "—"}</span>
              </div>
              <div>
                <span className="text-xs text-emerald-700 block">Gender</span>
                <span className="font-medium">{viewedMember.gender || "—"}</span>
              </div>
              <div>
                <span className="text-xs text-emerald-700 block">Date of Birth</span>
                <span className="font-medium">{viewedMember.date_of_birth || "—"}</span>
              </div>
              <div>
                <span className="text-xs text-emerald-700 block">Membership Status</span>
                <span className="font-medium">{viewedMember.membership_status || "active"}</span>
              </div>
              {(viewedMember.inactive_reason || inactiveReasons?.[String(viewedMember.id)]) && (
                <div className="sm:col-span-2 md:col-span-3">
                  <span className="text-xs text-emerald-700 block">Inactive Reason</span>
                  <span className="font-medium text-amber-800">
                    {viewedMember.inactive_reason || inactiveReasons[String(viewedMember.id)]}
                  </span>
                </div>
              )}
              <div className="sm:col-span-2 md:col-span-3">
                <span className="text-xs text-emerald-700 block">Address</span>
                <span className="font-medium">{viewedMember.address || "—"}</span>
              </div>
              <div className="sm:col-span-2 md:col-span-3">
                <span className="text-xs text-emerald-700 block">Departments</span>
                <span className="font-medium">
                  {(viewedMemberDepts || []).length > 0
                    ? viewedMemberDepts
                        .map(
                          (d) =>
                            `${d.department_name}${d.role ? ` (${d.role})` : ""}${
                              d.is_primary ? " • Primary" : ""
                            }`
                        )
                        .join(", ")
                    : "No departments assigned"}
                </span>
              </div>

              <div className="sm:col-span-2 md:col-span-3 pt-2 border-t border-emerald-100 flex flex-col sm:flex-row items-start sm:items-center gap-4">
                {(viewedMember.qr_payload || viewedMember.qr_token) && (
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(
                      viewedMember.qr_payload ||
                        `VY-MEM:${viewedMember.id}:${viewedMember.qr_token}`
                    )}`}
                    alt={`QR pass for ${viewedMember.first_name} ${viewedMember.last_name}`}
                    className="w-36 h-36 rounded-lg border border-emerald-200 bg-white p-1.5 shrink-0"
                  />
                )}
                <div className="space-y-2 flex-1 min-w-0">
                  <div>
                    <span className="text-xs text-emerald-700 block">Member QR Pass Payload</span>
                    <code className="text-xs bg-emerald-50 text-emerald-950 px-2 py-1 rounded inline-block mt-0.5 break-all">
                      {viewedMember.qr_payload ||
                        (viewedMember.qr_token
                          ? `VY-MEM:${viewedMember.id}:${viewedMember.qr_token}`
                          : "—")}
                    </code>
                  </div>
                  {(viewedMember.invite_url || memberInviteLinks?.[String(viewedMember.id)]) && (
                    <div>
                      <span className="text-xs text-emerald-700 block">
                        Member Invite / Set-Password Link
                      </span>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <a
                          href={
                            viewedMember.invite_url || memberInviteLinks[String(viewedMember.id)]
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-emerald-700 underline break-all"
                        >
                          {viewedMember.invite_url || memberInviteLinks[String(viewedMember.id)]}
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            onCopyText(
                              viewedMember.invite_url ||
                                memberInviteLinks[String(viewedMember.id)],
                              "Invite link"
                            )
                          }
                          className="px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                        >
                          Copy Link
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mark Inactive Modal */}
      {inactiveTargetMember && canWriteMembers && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onConfirmMarkInactive}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-emerald-950">Mark Member as Inactive</h3>
              <p className="text-xs text-emerald-800 mt-1">
                Member:{" "}
                <span className="font-semibold">
                  {inactiveTargetMember.first_name} {inactiveTargetMember.last_name}
                </span>
              </p>
            </div>

            {inactiveError && <p className="text-xs text-rose-600">{inactiveError}</p>}

            <div>
              <label className="block text-xs font-medium text-emerald-900">
                Reason for Marking Inactive (Required)
              </label>
              <textarea
                rows={3}
                required
                value={inactiveReasonInput}
                onChange={(e) => onChangeInactiveReasonInput(e.target.value)}
                placeholder="e.g., Relocated to another city, requested transfer, or extended absence..."
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseMarkInactiveModal}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-medium hover:bg-amber-700"
              >
                Confirm Inactive
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Member Modal */}
      {memberModalMode && canWriteMembers && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onSaveMember}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">
                {memberModalMode === "edit" ? "Edit Member Information" : "Create New Member"}
              </h3>
              <button
                type="button"
                onClick={onCloseMemberModal}
                className="px-3 py-1 rounded-lg border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">First Name</label>
                <input
                  type="text"
                  required
                  value={memberForm.first_name}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, first_name: e.target.value }))
                  }
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Last Name</label>
                <input
                  type="text"
                  required
                  value={memberForm.last_name}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, last_name: e.target.value }))
                  }
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Branch</label>
                <select
                  required
                  value={memberForm.branch_id}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, branch_id: e.target.value }))
                  }
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  {(branches || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Phone</label>
                <input
                  type="text"
                  required
                  value={memberForm.phone}
                  onChange={(e) => onChangeMemberForm((p) => ({ ...p, phone: e.target.value }))}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Email</label>
                <input
                  type="email"
                  value={memberForm.email}
                  onChange={(e) => onChangeMemberForm((p) => ({ ...p, email: e.target.value }))}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Membership Status
                </label>
                <select
                  value={memberForm.membership_status}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, membership_status: e.target.value }))
                  }
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            {memberForm.membership_status === "inactive" && (
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Inactive Reason
                </label>
                <input
                  type="text"
                  value={memberForm.inactive_reason}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, inactive_reason: e.target.value }))
                  }
                  placeholder="Reason for inactive status"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Gender</label>
                <select
                  value={memberForm.gender}
                  onChange={(e) => onChangeMemberForm((p) => ({ ...p, gender: e.target.value }))}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Select gender</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Date of Birth</label>
                <input
                  type="date"
                  value={memberForm.date_of_birth}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, date_of_birth: e.target.value }))
                  }
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Link User Account (Optional)
                </label>
                <select
                  value={memberForm.user_id}
                  onChange={(e) => onChangeMemberForm((p) => ({ ...p, user_id: e.target.value }))}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">No linked user account</option>
                  {(users || []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.email || u.phone || "user"})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Residential Address
              </label>
              <input
                type="text"
                value={memberForm.address}
                onChange={(e) => onChangeMemberForm((p) => ({ ...p, address: e.target.value }))}
                placeholder="Street, house/GPS, suburb, city"
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onCloseMemberModal}
                className="px-4 py-2 rounded-lg border border-emerald-200 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
              >
                {memberModalMode === "edit" ? "Save Member Changes" : "Create Member"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}