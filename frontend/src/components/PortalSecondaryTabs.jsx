import React from "react";

export function MyProfileTab({ myProfile, branchNameById, onPrintMemberPass }) {
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">My Profile & QR Pass</h2>
          <p className="text-sm text-emerald-800/80">
            Your member profile and scannable QR code for event check-ins.
          </p>
        </div>
        {myProfile && (myProfile.qr_payload || myProfile.qr_token) && (
          <button
            type="button"
            onClick={() => onPrintMemberPass(myProfile)}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
          >
            Print QR Pass
          </button>
        )}
      </div>

      {!myProfile ? (
        <div className="bg-white rounded-xl border border-emerald-100 p-6 text-sm text-emerald-800/70">
          No member profile is linked to this account yet.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 pb-4 border-b border-emerald-100">
            {(myProfile.qr_payload || myProfile.qr_token) && (
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                  myProfile.qr_payload || `VY-MEM:${myProfile.id}:${myProfile.qr_token}`
                )}`}
                alt={`QR pass for ${myProfile.first_name} ${myProfile.last_name}`}
                className="w-40 h-40 rounded-xl border border-emerald-200 bg-white p-2 shrink-0"
              />
            )}
            <div className="space-y-2 min-w-0 flex-1">
              <h3 className="text-lg font-bold text-emerald-950">
                {myProfile.first_name} {myProfile.last_name}
              </h3>
              <p className="text-xs text-emerald-700">
                Branch: {branchNameById?.[String(myProfile.branch_id)] || "Main Branch"} • Status:{" "}
                {myProfile.membership_status || "active"}
              </p>
              <div>
                <span className="text-xs text-emerald-700 block">Check-In QR Payload</span>
                <code className="text-xs bg-emerald-50 text-emerald-950 px-2.5 py-1 rounded inline-block mt-1 break-all">
                  {myProfile.qr_payload ||
                    (myProfile.qr_token ? `VY-MEM:${myProfile.id}:${myProfile.qr_token}` : "—")}
                </code>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-sm">
            <div>
              <span className="text-xs text-emerald-700 block">Phone</span>
              <span className="font-medium">{myProfile.phone || "—"}</span>
            </div>
            <div>
              <span className="text-xs text-emerald-700 block">Email</span>
              <span className="font-medium">{myProfile.email || "—"}</span>
            </div>
            <div>
              <span className="text-xs text-emerald-700 block">Gender</span>
              <span className="font-medium">{myProfile.gender || "—"}</span>
            </div>
            <div>
              <span className="text-xs text-emerald-700 block">Date of Birth</span>
              <span className="font-medium">{myProfile.date_of_birth || "—"}</span>
            </div>
            <div className="sm:col-span-2">
              <span className="text-xs text-emerald-700 block">Address</span>
              <span className="font-medium">{myProfile.address || "—"}</span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function MyContributionsTab({
  myContributions,
  myReceipts,
  categoryNameById,
  getBranchCurrency,
  contribMsg,
  onOpenPrintableReceipt,
}) {
  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-emerald-950">My Contributions</h2>
        <p className="text-sm text-emerald-800/80">Your personal giving history and receipts.</p>
      </div>

      {contribMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {contribMsg}
        </div>
      )}

      <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
            <tr>
              <th className="py-3 px-4 whitespace-nowrap">Date</th>
              <th className="py-3 px-4 whitespace-nowrap">Category</th>
              <th className="py-3 px-4 whitespace-nowrap">Method</th>
              <th className="py-3 px-4 whitespace-nowrap">Amount</th>
              <th className="py-3 px-4 whitespace-nowrap">Status</th>
              <th className="py-3 px-4 text-right whitespace-nowrap">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-emerald-50">
            {(myContributions || []).length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 px-4 text-center text-emerald-800/70">
                  No personal contributions found yet.
                </td>
              </tr>
            ) : (
              myContributions.map((c) => {
                const matchedReceipt =
                  c.receipt ||
                  (myReceipts || []).find((r) => String(r.contribution_id) === String(c.id));
                const currCode = getBranchCurrency(c.branch_id, c.currency);
                return (
                  <tr key={c.id} className="hover:bg-emerald-50/40">
                    <td className="py-3 px-4 whitespace-nowrap">{c.transaction_date}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {c.category_name || categoryNameById?.[String(c.category_id)] || "—"}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">{c.payment_method}</td>
                    <td className="py-3 px-4 font-medium whitespace-nowrap">
                      {currCode} {c.amount}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">{c.status}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {matchedReceipt ? (
                        <button
                          type="button"
                          onClick={() => onOpenPrintableReceipt(c, matchedReceipt)}
                          className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                        >
                          {matchedReceipt.receipt_number || "View Receipt"}
                        </button>
                      ) : (
                        <span className="text-xs text-emerald-700/70">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function WelfareTab({
  welfareReports,
  welfareMsg,
  welfareModalOpen,
  onOpenWelfareModal,
  onCloseWelfareModal,
  onCreateWelfareReport,
  branches,
  welfareBranchId,
  onChangeWelfareBranchId,
  members,
  welfareMemberId,
  onChangeWelfareMemberId,
  wellbeingStatus,
  onChangeWellbeingStatus,
  welfareSummary,
  onChangeWelfareSummary,
  welfareDetails,
  onChangeWelfareDetails,
}) {
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Welfare & Care</h2>
          <p className="text-sm text-emerald-800/80">
            View existing welfare reports and follow-ups, or submit new care cases in a modal.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenWelfareModal}
          className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
        >
          New Welfare Report
        </button>
      </div>

      {welfareMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {welfareMsg}
        </div>
      )}

      <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
        {(welfareReports || []).length === 0 ? (
          <p className="text-sm text-emerald-800/70">No welfare reports recorded yet.</p>
        ) : (
          <div className="divide-y divide-emerald-50 text-sm">
            {welfareReports.map((w) => (
              <div
                key={w.id}
                className="py-3 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="font-medium text-emerald-950">{w.summary}</div>
                  {(w.member_name || w.department_name || w.category) && (
                    <div className="text-xs text-emerald-700">
                      {[w.member_name, w.department_name, w.category]
                        .filter(Boolean)
                        .join(" • ")}
                    </div>
                  )}
                  {w.details && (
                    <p className="text-xs text-emerald-800/75 mt-0.5">{w.details}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {w.stage && (
                    <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">
                      {w.stage}
                    </span>
                  )}
                  <span className="text-xs font-medium px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                    {w.wellbeing_status || w.status || "open"}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {welfareModalOpen && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onCreateWelfareReport}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-xl w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">Submit Welfare Report</h3>
              <button
                type="button"
                onClick={onCloseWelfareModal}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Branch</label>
                <select
                  required
                  value={welfareBranchId}
                  onChange={(e) => onChangeWelfareBranchId(e.target.value)}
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
                <label className="block text-xs font-medium text-emerald-800">
                  Member (Optional)
                </label>
                <select
                  value={welfareMemberId}
                  onChange={(e) => onChangeWelfareMemberId(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">General / Unlinked</option>
                  {(members || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.first_name} {m.last_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Wellbeing Status
                </label>
                <select
                  value={wellbeingStatus}
                  onChange={(e) => onChangeWellbeingStatus(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="needs_support">Needs Support</option>
                  <option value="okay">Okay</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">Summary</label>
              <input
                type="text"
                required
                value={welfareSummary}
                onChange={(e) => onChangeWelfareSummary(e.target.value)}
                placeholder="Brief summary of welfare need or update"
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Details (Optional)
              </label>
              <textarea
                rows={2}
                value={welfareDetails}
                onChange={(e) => onChangeWelfareDetails(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseWelfareModal}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Save Welfare Report
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

export function BranchesTab({
  church,
  branches,
  branchSettingsMsg,
  planNameInput,
  onChangePlanNameInput,
  billingStatusInput,
  onChangeBillingStatusInput,
  onSaveBillingAndExemption,
  churchNameInput,
  onChangeChurchNameInput,
  churchCurrencyInput,
  onChangeChurchCurrencyInput,
  churchTimezoneInput,
  onChangeChurchTimezoneInput,
  churchAddressInput,
  onChangeChurchAddressInput,
  churchPhoneInput,
  onChangeChurchPhoneInput,
  onSaveChurchSettings,
  newBranchName,
  onChangeNewBranchName,
  newBranchAddress,
  onChangeNewBranchAddress,
  newBranchPhone,
  onChangeNewBranchPhone,
  newBranchCurrency,
  onChangeNewBranchCurrency,
  newBranchIsMain,
  onChangeNewBranchIsMain,
  onCreateBranch,
  editingBranchId,
  onStartEditBranchCurrency,
  onCancelEditBranchCurrency,
  editBranchCurrency,
  onChangeEditBranchCurrency,
  onUpdateBranchCurrency,
}) {
  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-emerald-950">Branches, Subscription & Settings</h2>
        <p className="text-sm text-emerald-800/80">
          Manage church branches and branch currencies, subscription status, and organization
          profile.
        </p>
      </div>

      {branchSettingsMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {branchSettingsMsg}
        </div>
      )}

      <form
        onSubmit={onSaveBillingAndExemption}
        className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-base text-emerald-950">Organization Subscription</h3>
            <p className="text-xs text-emerald-800/80">
              Current status:{" "}
              <span className="font-semibold uppercase">
                {church?.is_exempt ? "Exempt" : church?.billing_status || "active"}
              </span>{" "}
              • Plan: <span className="font-semibold">{church?.plan_name || "pilot"}</span>
            </p>
          </div>
          {church?.is_exempt && (
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900">
              Exempt
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-emerald-800">Plan Tier</label>
            <select
              value={planNameInput}
              onChange={(e) => onChangePlanNameInput(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
            >
              <option value="pilot">Pilot</option>
              <option value="growth">Growth</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-emerald-800">Billing Status</label>
            <select
              disabled={Boolean(church?.is_exempt)}
              value={billingStatusInput}
              onChange={(e) => onChangeBillingStatusInput(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-emerald-50"
            >
              <option value="active">Active</option>
              <option value="trialing">Trialing</option>
              <option value="past_due">Past Due</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
        >
          Save Subscription Settings
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form
          onSubmit={onSaveChurchSettings}
          className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3"
        >
          <h3 className="font-semibold text-base text-emerald-950">Organization Settings</h3>
          <div>
            <label className="block text-xs font-medium text-emerald-800">Church Name</label>
            <input
              type="text"
              required
              value={churchNameInput}
              onChange={(e) => onChangeChurchNameInput(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Default Currency
              </label>
              <input
                type="text"
                required
                value={churchCurrencyInput}
                onChange={(e) => onChangeChurchCurrencyInput(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">Timezone</label>
              <input
                type="text"
                value={churchTimezoneInput}
                onChange={(e) => onChangeChurchTimezoneInput(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-emerald-800">Address</label>
            <input
              type="text"
              value={churchAddressInput}
              onChange={(e) => onChangeChurchAddressInput(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-emerald-800">Phone</label>
            <input
              type="text"
              value={churchPhoneInput}
              onChange={(e) => onChangeChurchPhoneInput(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
          >
            Save Organization Settings
          </button>
        </form>

        <form
          onSubmit={onCreateBranch}
          className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3"
        >
          <h3 className="font-semibold text-base text-emerald-950">Create Branch</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-emerald-800">Branch Name</label>
              <input
                type="text"
                required
                value={newBranchName}
                onChange={(e) => onChangeNewBranchName(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">Currency</label>
              <input
                type="text"
                required
                value={newBranchCurrency}
                onChange={(e) => onChangeNewBranchCurrency(e.target.value)}
                placeholder="GHS, USD, GBP"
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-emerald-800">Address</label>
            <input
              type="text"
              value={newBranchAddress}
              onChange={(e) => onChangeNewBranchAddress(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-emerald-800">Phone</label>
            <input
              type="text"
              value={newBranchPhone}
              onChange={(e) => onChangeNewBranchPhone(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-emerald-900">
            <input
              type="checkbox"
              checked={newBranchIsMain}
              onChange={(e) => onChangeNewBranchIsMain(e.target.checked)}
            />
            <span>Set as main branch</span>
          </label>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
          >
            Create Branch
          </button>
        </form>
      </div>

      <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
        <h3 className="font-semibold text-base text-emerald-950">Branches & Currencies</h3>
        <div className="divide-y divide-emerald-50 text-sm">
          {(branches || []).map((b) => {
            const bCurr = (b.currency || churchCurrencyInput || "GHS").toUpperCase();
            const isEditingCurr = String(editingBranchId) === String(b.id);
            return (
              <div
                key={b.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="font-medium">{b.name}</span>
                  <span className="ml-2 text-xs font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">
                    {bCurr}
                  </span>
                  {b.is_main && (
                    <span className="ml-2 text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                      Main Branch
                    </span>
                  )}
                  {b.address && <span className="block text-xs text-emerald-700">{b.address}</span>}
                </div>

                {isEditingCurr ? (
                  <form onSubmit={onUpdateBranchCurrency} className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      value={editBranchCurrency}
                      onChange={(e) => onChangeEditBranchCurrency(e.target.value)}
                      className="w-24 border border-emerald-200 rounded-lg px-2 py-1 text-xs uppercase"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={onCancelEditBranchCurrency}
                      className="px-2.5 py-1 rounded border border-emerald-200 text-xs"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-emerald-800">{b.status}</span>
                    <button
                      type="button"
                      onClick={() => onStartEditBranchCurrency(String(b.id), bCurr)}
                      className="px-2.5 py-1 rounded border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                    >
                      Edit Currency
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function ReportsTab({
  hasExportsDownload,
  hasReportsView,
  hasAuditView,
  canSwitchDashboardBranches,
  branches,
  church,
  reportBranchFilter,
  onChangeReportBranchFilter,
  reportType,
  onChangeReportType,
  reportResult,
  reportMsg,
  auditFilter,
  onChangeAuditFilter,
  onApplyAuditFilter,
  auditLogs,
  onDownloadCsv,
}) {
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Reports & Audits</h2>
          <p className="text-sm text-emerald-800/80">
            Run contribution reports by branch and period, download CSV exports, and inspect audit
            logs.
          </p>
        </div>
        {hasExportsDownload && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onDownloadCsv("/api/exports/contributions.csv", "contributions.csv")}
              className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium hover:bg-emerald-50"
            >
              Export Contributions CSV
            </button>
            <button
              type="button"
              onClick={() => onDownloadCsv("/api/exports/audit-logs.csv", "audit-logs.csv")}
              className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium hover:bg-emerald-50"
            >
              Export Audit Logs CSV
            </button>
          </div>
        )}
      </div>

      {reportMsg && (
        <div className="p-3 rounded-lg bg-rose-50 text-rose-700 text-sm">{reportMsg}</div>
      )}

      {hasReportsView && (
        <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-emerald-950">Contribution Report</h3>
            <div className="flex flex-wrap gap-2">
              {canSwitchDashboardBranches && (
                <select
                  value={reportBranchFilter}
                  onChange={(e) => onChangeReportBranchFilter(e.target.value)}
                  className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
                >
                  <option value="">All Branches</option>
                  {(branches || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.currency || church?.currency || "GHS"})
                    </option>
                  ))}
                </select>
              )}
              <select
                value={reportType}
                onChange={(e) => onChangeReportType(e.target.value)}
                className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly (Sun–Sat)</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
                <option value="categories">Summary & Branches</option>
                <option value="departments">By Department</option>
                <option value="voided">Voided Entries</option>
              </select>
            </div>
          </div>
          <pre className="bg-emerald-50/40 border border-emerald-100 rounded-lg p-3 text-xs overflow-x-auto">
            {JSON.stringify(reportResult, null, 2)}
          </pre>
        </div>
      )}

      {hasAuditView && (
        <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-emerald-950">Audit Logs</h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={auditFilter}
                onChange={(e) => onChangeAuditFilter(e.target.value)}
                placeholder="Filter by action (e.g., member.updated)"
                className="border border-emerald-200 rounded-lg px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={onApplyAuditFilter}
                className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
              >
                Apply
              </button>
            </div>
          </div>

          <div className="divide-y divide-emerald-50 text-xs">
            {(auditLogs || []).length === 0 ? (
              <p className="py-4 text-emerald-800/70">No audit log entries found.</p>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <span className="font-semibold text-emerald-950">{log.action}</span>
                    <span className="text-emerald-700 ml-2">
                      {log.table_name || "system"} • {log.created_at}
                    </span>
                  </div>
                  <span className="text-emerald-800/80 truncate max-w-md">
                    {log.new_value ? JSON.stringify(log.new_value) : ""}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function AnnouncementsTab({
  announcements,
  categoryFilter,
  onChangeCategoryFilter,
  canEditAnnouncements,
  feedMsg,
  postModalOpen,
  onOpenNewPostModal,
  onClosePostModal,
  editingPostId,
  onStartEditingPost,
  onDeleteAnnouncement,
  onSaveAnnouncement,
  postCategory,
  onChangePostCategory,
  postBranchId,
  onChangePostBranchId,
  branches,
  postTitle,
  onChangePostTitle,
  scriptureRef,
  onChangeScriptureRef,
  flierUrl,
  onChangeFlierUrl,
  onFlierFileChange,
  scriptureText,
  onChangeScriptureText,
  postBody,
  onChangePostBody,
  onToggleLike,
  commentDrafts,
  onChangeCommentDraft,
  onAddComment,
}) {
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Newsletter & Announcements</h2>
          <p className="text-sm text-emerald-800/80">
            Scriptures, church fliers, and updates for the congregation. Everyone can like and
            comment.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => onChangeCategoryFilter(e.target.value)}
            className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
          >
            <option value="all">All Posts</option>
            <option value="newsletter">Newsletter</option>
            <option value="scripture">Scriptures</option>
            <option value="flier">Fliers</option>
            <option value="announcement">Announcements</option>
          </select>
          {canEditAnnouncements && (
            <button
              type="button"
              onClick={onOpenNewPostModal}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
            >
              New Post
            </button>
          )}
        </div>
      </div>

      {feedMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {feedMsg}
        </div>
      )}

      {postModalOpen && canEditAnnouncements && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-4">
          <form
            onSubmit={onSaveAnnouncement}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">
                {editingPostId
                  ? "Edit Post / Flier / Scripture"
                  : "Post Scripture, Flier, or Newsletter"}
              </h3>
              <button
                type="button"
                onClick={onClosePostModal}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Post Type</label>
                <select
                  value={postCategory}
                  onChange={(e) => onChangePostCategory(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="announcement">Announcement</option>
                  <option value="newsletter">Newsletter</option>
                  <option value="scripture">Scripture of the Week</option>
                  <option value="flier">Event Flier</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Branch Scope (Optional)
                </label>
                <select
                  value={postBranchId}
                  onChange={(e) => onChangePostBranchId(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">All Branches (Church-Wide)</option>
                  {(branches || []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Title</label>
                <input
                  type="text"
                  required
                  value={postTitle}
                  onChange={(e) => onChangePostTitle(e.target.value)}
                  placeholder="e.g., Sunday Revival & Weekly Word"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Scripture Reference
                </label>
                <input
                  type="text"
                  value={scriptureRef}
                  onChange={(e) => onChangeScriptureRef(e.target.value)}
                  placeholder="e.g., Psalm 23:1-3"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Flier Image URL or Upload
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    value={flierUrl}
                    onChange={(e) => onChangeFlierUrl(e.target.value)}
                    placeholder="https://... or upload image"
                    className="flex-1 border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                  />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={onFlierFileChange}
                    className="text-xs w-40"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Scripture Passage (Optional)
              </label>
              <textarea
                rows={2}
                value={scriptureText}
                onChange={(e) => onChangeScriptureText(e.target.value)}
                placeholder="Paste scripture verse text..."
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Message / Newsletter Body
              </label>
              <textarea
                rows={3}
                required
                value={postBody}
                onChange={(e) => onChangePostBody(e.target.value)}
                placeholder="Write announcement or newsletter details..."
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClosePostModal}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                {editingPostId ? "Save Changes" : "Publish Post"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="space-y-4">
        {(announcements || []).length === 0 ? (
          <div className="bg-white rounded-xl border border-emerald-100 p-6 text-sm text-emerald-800/70">
            No announcements or newsletter posts yet.
          </div>
        ) : (
          announcements.map((post) => (
            <article
              key={post.id}
              className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-block text-xs uppercase font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                    {post.category}
                  </span>
                  <h3 className="text-lg font-bold mt-1 text-emerald-950">{post.title}</h3>
                  <p className="text-xs text-emerald-700">Posted by {post.author_name}</p>
                </div>
                {canEditAnnouncements && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => onStartEditingPost(post)}
                      className="px-3 py-1 rounded-lg border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAnnouncement(post)}
                      className="px-3 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>

              {(post.scripture_reference || post.scripture_text) && (
                <blockquote className="border-l-4 border-emerald-500 bg-emerald-50/50 p-3 rounded-r-lg">
                  {post.scripture_reference && (
                    <div className="text-xs font-bold text-emerald-800 mb-1">
                      {post.scripture_reference}
                    </div>
                  )}
                  {post.scripture_text && (
                    <p className="text-sm italic text-emerald-950">{post.scripture_text}</p>
                  )}
                </blockquote>
              )}

              {post.flier_url && (
                <div className="rounded-lg overflow-hidden border border-emerald-100 bg-emerald-50/30">
                  <img
                    src={post.flier_url}
                    alt={post.title}
                    className="max-h-96 w-full object-contain mx-auto"
                  />
                </div>
              )}

              <p className="text-sm text-emerald-950/90 whitespace-pre-line">{post.body}</p>

              <div className="pt-2 border-t border-emerald-100 flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => onToggleLike(post.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    post.liked_by_me
                      ? "bg-emerald-600 border-emerald-600 text-white"
                      : "bg-white border-emerald-200 text-emerald-900 hover:bg-emerald-50"
                  }`}
                >
                  {post.liked_by_me ? "Liked" : "Like"} ({post.likes_count})
                </button>
                <span className="text-xs text-emerald-700">
                  {post.comments?.length || 0} comments
                </span>
              </div>

              <div className="space-y-2 pt-2">
                {(post.comments || []).map((c) => (
                  <div key={c.id} className="bg-emerald-50/50 rounded-lg px-3 py-2 text-xs">
                    <span className="font-semibold text-emerald-950">{c.author_name}: </span>
                    <span className="text-emerald-900">{c.content}</span>
                  </div>
                ))}

                <form onSubmit={(e) => onAddComment(e, post.id)} className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={commentDrafts?.[post.id] || ""}
                    onChange={(e) => onChangeCommentDraft(post.id, e.target.value)}
                    placeholder="Write a comment..."
                    className="flex-1 border border-emerald-200 rounded-lg px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                  >
                    Comment
                  </button>
                </form>
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}

export function RolesTab({
  allPermissions,
  roleStatusMsg,
  users,
  roles,
  selectedUserId,
  onSelectUserToAssign,
  selectedUserRoleId,
  onChangeSelectedUserRoleId,
  onAssignUserRole,
  newRoleName,
  onChangeNewRoleName,
  newRoleDesc,
  onChangeNewRoleDesc,
  newRolePerms,
  onToggleNewRolePerm,
  onCreateCustomRole,
  selectedRoleId,
  onSelectRoleToEdit,
  editRoleDesc,
  onChangeEditRoleDesc,
  editRolePerms,
  onToggleEditRolePerm,
  onSaveRolePermissions,
}) {
  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-emerald-950">Roles & Permissions</h2>
        <p className="text-sm text-emerald-800/80">
          Assign system roles to users, create custom roles, and configure role permissions.
        </p>
      </div>

      {roleStatusMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {roleStatusMsg}
        </div>
      )}

      <form
        onSubmit={onAssignUserRole}
        className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
      >
        <h3 className="font-semibold text-base text-emerald-950">Assign System Role to User</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-emerald-800">Select User</label>
            <select
              value={selectedUserId}
              onChange={(e) => onSelectUserToAssign(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            >
              {(users || []).length === 0 ? (
                <option value="">No users loaded</option>
              ) : (
                users.map((u) => {
                  const currentRole = (roles || []).find(
                    (r) => String(r.id) === String(u.role_id)
                  );
                  return (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.email || u.phone || "no contact"})
                      {currentRole ? ` — ${currentRole.name}` : ""}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-emerald-800">Assign Role</label>
            <select
              value={selectedUserRoleId}
              onChange={(e) => onChangeSelectedUserRoleId(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            >
              {(roles || []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.is_system ? "(system)" : "(custom)"}
                </option>
              ))}
            </select>
          </div>

          <div>
            <button
              type="submit"
              disabled={!selectedUserId || !selectedUserRoleId}
              className="w-full px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
            >
              Assign User Role
            </button>
          </div>
        </div>
      </form>

      <form
        onSubmit={onCreateCustomRole}
        className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
      >
        <h3 className="font-semibold text-base text-emerald-950">Create Custom Role</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-emerald-800">Role Name</label>
            <input
              type="text"
              required
              value={newRoleName}
              onChange={(e) => onChangeNewRoleName(e.target.value)}
              placeholder="e.g., media_lead or welfare_officer"
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-emerald-800">Description</label>
            <input
              type="text"
              value={newRoleDesc}
              onChange={(e) => onChangeNewRoleDesc(e.target.value)}
              placeholder="What this role is responsible for"
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {(allPermissions || []).map((perm) => (
            <label
              key={perm}
              className="flex items-center gap-2 text-xs bg-emerald-50/50 p-2 rounded border border-emerald-100"
            >
              <input
                type="checkbox"
                checked={newRolePerms.includes(perm)}
                onChange={() => onToggleNewRolePerm(perm)}
              />
              <span>{perm}</span>
            </label>
          ))}
        </div>

        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
        >
          Create Role
        </button>
      </form>

      <form
        onSubmit={onSaveRolePermissions}
        className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4"
      >
        <h3 className="font-semibold text-base text-emerald-950">Configure Role Permissions</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-emerald-800">Select Role</label>
            <select
              value={selectedRoleId}
              onChange={(e) => onSelectRoleToEdit(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            >
              {(roles || []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.is_system ? "(system)" : "(custom)"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-emerald-800">Description</label>
            <input
              type="text"
              value={editRoleDesc}
              onChange={(e) => onChangeEditRoleDesc(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {(allPermissions || []).map((perm) => (
            <label
              key={perm}
              className="flex items-center gap-2 text-xs bg-emerald-50/50 p-2 rounded border border-emerald-100"
            >
              <input
                type="checkbox"
                checked={editRolePerms.includes(perm)}
                onChange={() => onToggleEditRolePerm(perm)}
              />
              <span>{perm}</span>
            </label>
          ))}
        </div>

        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
        >
          Save Role Permissions
        </button>
      </form>
    </section>
  );
}