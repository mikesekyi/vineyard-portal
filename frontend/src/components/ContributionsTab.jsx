import React, { useEffect, useMemo, useRef, useState } from "react";
import { formatMoney } from "./FinanceTab";

export default function ContributionsTab({
  contributions,
  categories,
  members,
  branches,
  church,
  branchNameById,
  categoryNameById,
  getBranchCurrency,
  isBranchScopedUser = false,
  scopedBranchId = "",
  canManageCategories,
  canWriteContributions,
  canVoidContributions,
  hasReceiptsView,
  hasPermission,
  contribMemberFilter,
  onChangeContribMemberFilter,
  contribCategoryFilter,
  onChangeContribCategoryFilter,
  contribMsg,
  contribModalMode,
  onOpenModalMode,
  onCloseModalMode,
  onOpenAddCategoryModal,
  onCloseContribModal,
  onOpenRecordContributionModal,
  onCreateCategory,
  onStartEditCategory,
  onUpdateCategory,
  editingCategoryId,
  newCategoryName,
  onChangeNewCategoryName,
  newCategoryDesc,
  onChangeNewCategoryDesc,
  newCategoryShowOnMemberDashboard,
  onChangeNewCategoryShowOnMemberDashboard,
  onCreateContribution,
  contribBranchId,
  onChangeContribBranchId,
  contribCategoryId,
  onChangeContribCategoryId,
  contribMemberId,
  onChangeContribMemberId,
  contributorName,
  onChangeContributorName,
  contribAmount,
  onChangeContribAmount,
  paymentMethod,
  onChangePaymentMethod,
  transactionDate,
  onChangeTransactionDate,
  referenceNumber,
  onChangeReferenceNumber,
  contribNotes,
  onChangeContribNotes,
  onOpenPrintableReceipt,
  onVoidContribution,
}) {
  const [memberDropdownOpen, setMemberDropdownOpen] = useState(false);
  const [memberDropdownSearch, setMemberDropdownSearch] = useState("");
  const [localShowOnMemberDashboard, setLocalShowOnMemberDashboard] = useState(true);
  const memberDropdownRef = useRef(null);

  const effectiveShowOnMemberDashboard =
    newCategoryShowOnMemberDashboard !== undefined
      ? Boolean(newCategoryShowOnMemberDashboard)
      : localShowOnMemberDashboard;

  const handleToggleShowOnMemberDashboard = (checked) => {
    setLocalShowOnMemberDashboard(checked);
    onChangeNewCategoryShowOnMemberDashboard?.(checked);
  };

  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const lockedBranchObj = useMemo(
    () => (branches || []).find((b) => String(b.id) === lockedBranchId) || null,
    [branches, lockedBranchId]
  );
  const lockedBranchDisplayName = lockedBranchId
    ? `${
        branchNameById?.[lockedBranchId] ||
        lockedBranchObj?.name ||
        lockedBranchId
      } (${lockedBranchObj?.currency || church?.currency || "GHS"})`
    : "";

  const canViewReceipts =
    typeof hasReceiptsView === "boolean"
      ? hasReceiptsView
      : typeof hasPermission === "function"
      ? hasPermission("receipts.view")
      : true;

  const triggerOpenCategoryModal = () => {
    if (typeof onOpenModalMode === "function") {
      onOpenModalMode("category");
    } else if (typeof onOpenAddCategoryModal === "function") {
      onOpenAddCategoryModal();
    }
  };

  const triggerCloseModal = () => {
    setMemberDropdownOpen(false);
    if (typeof onCloseModalMode === "function") {
      onCloseModalMode();
    } else if (typeof onCloseContribModal === "function") {
      onCloseContribModal();
    }
  };

  useEffect(() => {
    function handleOutsideClick(e) {
      if (memberDropdownRef.current && !memberDropdownRef.current.contains(e.target)) {
        setMemberDropdownOpen(false);
      }
    }
    if (memberDropdownOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [memberDropdownOpen]);

  const selectedContribMember = useMemo(
    () => (members || []).find((m) => String(m.id) === String(contribMemberId)) || null,
    [members, contribMemberId]
  );

  const filteredDropdownMembers = useMemo(() => {
    const q = memberDropdownSearch.trim().toLowerCase();
    if (!q) return members || [];
    return (members || []).filter((m) => {
      const fullName = `${m.first_name || ""} ${m.last_name || ""}`.toLowerCase();
      const phone = (m.phone || "").toLowerCase();
      const email = (m.email || "").toLowerCase();
      return fullName.includes(q) || phone.includes(q) || email.includes(q);
    });
  }, [members, memberDropdownSearch]);

  const selectedFilterCategoryObj = useMemo(
    () =>
      (categories || []).find((cat) => String(cat.id) === String(contribCategoryFilter)) || null,
    [categories, contribCategoryFilter]
  );

  const isEditingCategory = contribModalMode === "edit_category" || Boolean(editingCategoryId);
  const handleCategoryFormSubmit = isEditingCategory
    ? onUpdateCategory || onCreateCategory
    : onCreateCategory;

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Contributions & Categories</h2>
          <p className="text-sm text-slate-600">
            Filter by member or category, manage giving categories, and record entries in a modal.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          {canManageCategories && (
            <button
              type="button"
              onClick={triggerOpenCategoryModal}
              className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
            >
              Add Category
            </button>
          )}
          {canWriteContributions && (
            <button
              type="button"
              onClick={() => {
                setMemberDropdownSearch("");
                setMemberDropdownOpen(false);
                onOpenRecordContributionModal?.();
              }}
              className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
            >
              Record Contribution
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 bg-white rounded-xl border border-slate-200/80 p-3 shadow-2xs">
        <select
          value={contribMemberFilter}
          onChange={(e) => onChangeContribMemberFilter(e.target.value)}
          className="w-full sm:w-auto border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white text-slate-900"
        >
          <option value="">All Members</option>
          {(members || []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.first_name} {m.last_name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={contribCategoryFilter}
            onChange={(e) => onChangeContribCategoryFilter(e.target.value)}
            className="flex-1 sm:w-auto border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white text-slate-900"
          >
            <option value="">All Categories</option>
            {(categories || []).map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          {canManageCategories &&
            selectedFilterCategoryObj &&
            typeof onStartEditCategory === "function" && (
              <button
                type="button"
                onClick={() => onStartEditCategory(selectedFilterCategoryObj)}
                className="px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100 shrink-0"
              >
                Edit {selectedFilterCategoryObj.name}
              </button>
            )}
        </div>

        {(contribMemberFilter || contribCategoryFilter) && (
          <button
            type="button"
            onClick={() => {
              onChangeContribMemberFilter("");
              onChangeContribCategoryFilter("");
            }}
            className="w-full sm:w-auto px-2.5 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
          >
            Clear Filters
          </button>
        )}
      </div>

      {canManageCategories &&
        typeof onStartEditCategory === "function" &&
        (categories || []).length > 0 && (
          <div className="bg-white rounded-xl border border-slate-200/80 p-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs shadow-2xs">
            <span className="font-semibold text-slate-700">Categories:</span>
            {(categories || []).map((cat) => (
              <div key={cat.id} className="inline-flex items-center gap-1.5 text-slate-900">
                <span>{cat.name}</span>
                <button
                  type="button"
                  onClick={() => onStartEditCategory(cat)}
                  className="text-emerald-700 font-medium underline hover:text-emerald-900"
                >
                  Edit
                </button>
              </div>
            ))}
          </div>
        )}

      {contribMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {contribMsg}
        </div>
      )}

      {/* Mobile Contribution Cards */}
      <div className="md:hidden space-y-2.5">
        {(contributions || []).length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200/80 p-6 text-center text-sm text-slate-500 shadow-2xs">
            No contributions match the current filter.
          </div>
        ) : (
          contributions.map((c) => {
            const currCode = getBranchCurrency(c.branch_id, c.currency);
            const contributorLabel = c.contributor_name || c.member_name || "Whole Church";
            const branchLabel = branchNameById[String(c.branch_id)] || "—";
            const categoryLabel =
              c.category_name || categoryNameById[String(c.category_id)] || "—";
            const isVoided = c.status === "voided";

            return (
              <div
                key={c.id}
                className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2.5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900">
                      {contributorLabel}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {c.transaction_date} • {categoryLabel}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-sm text-slate-900">
                      {formatMoney(c.amount, currCode)}
                    </div>
                    <span
                      className={`inline-block mt-1 text-[11px] font-medium px-2 py-0.5 rounded capitalize ${
                        isVoided
                          ? "bg-rose-50 text-rose-700 border border-rose-200"
                          : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                </div>

                <div className="text-xs text-slate-600 pt-1 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5">
                  <span>Branch: {branchLabel}</span>
                  <span className="capitalize">Method: {c.payment_method}</span>
                </div>

                {(canViewReceipts || (canVoidContributions && !isVoided)) && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    {canViewReceipts && (
                      <button
                        type="button"
                        onClick={() => onOpenPrintableReceipt(c, c.receipt || null)}
                        className="flex-1 py-2 px-3 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                      >
                        View Receipt
                      </button>
                    )}
                    {canVoidContributions && !isVoided && (
                      <button
                        type="button"
                        onClick={() => onVoidContribution(c)}
                        className="flex-1 py-2 px-3 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-medium hover:bg-rose-100"
                      >
                        Void Entry
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Contributions Table */}
      <div className="hidden md:block bg-white rounded-xl border border-slate-200/80 overflow-x-auto shadow-2xs">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200/80 text-xs text-slate-700">
            <tr>
              <th className="py-3 px-4 whitespace-nowrap">Date</th>
              <th className="py-3 px-4 whitespace-nowrap">Contributor</th>
              <th className="py-3 px-4 whitespace-nowrap">Branch</th>
              <th className="py-3 px-4 whitespace-nowrap">Category</th>
              <th className="py-3 px-4 whitespace-nowrap">Method</th>
              <th className="py-3 px-4 whitespace-nowrap">Amount</th>
              <th className="py-3 px-4 whitespace-nowrap">Status</th>
              <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(contributions || []).length === 0 ? (
              <tr>
                <td colSpan={8} className="py-6 px-4 text-center text-slate-500">
                  No contributions match the current filter.
                </td>
              </tr>
            ) : (
              contributions.map((c) => {
                const currCode = getBranchCurrency(c.branch_id, c.currency);
                const isVoided = c.status === "voided";
                return (
                  <tr key={c.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {c.transaction_date}
                    </td>
                    <td className="py-3 px-4 text-slate-900 whitespace-nowrap">
                      {c.contributor_name || c.member_name || "Whole Church"}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {branchNameById[String(c.branch_id)] || "—"}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {c.category_name || categoryNameById[String(c.category_id)] || "—"}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {c.payment_method}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {formatMoney(c.amount, currCode)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium px-2 py-0.5 rounded capitalize ${
                          isVoided
                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                            : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      {canViewReceipts && (
                        <button
                          type="button"
                          onClick={() => onOpenPrintableReceipt(c, c.receipt || null)}
                          className="px-2.5 py-1 rounded border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50"
                        >
                          Receipt
                        </button>
                      )}
                      {!isVoided && canVoidContributions && (
                        <button
                          type="button"
                          onClick={() => onVoidContribution(c)}
                          className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200 text-xs font-medium hover:bg-rose-100"
                        >
                          Void
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {contribModalMode === "record" && canWriteContributions && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={onCreateContribution}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-2xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">Record Contribution</h3>
              <button
                type="button"
                onClick={triggerCloseModal}
                className="text-xs text-slate-600 underline"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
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
                    value={contribBranchId}
                    onChange={(e) => onChangeContribBranchId(e.target.value)}
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    {(branches || []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.currency || church?.currency || "GHS"})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700">Category</label>
                <select
                  required
                  value={contribCategoryId}
                  onChange={(e) => onChangeContribCategoryId(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {(categories || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div ref={memberDropdownRef} className="relative">
                <label className="block text-xs font-medium text-slate-700">
                  Member / Whole Church
                </label>
                <button
                  type="button"
                  onClick={() => setMemberDropdownOpen((open) => !open)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white text-left flex items-center justify-between gap-2"
                >
                  <span className="truncate">
                    {selectedContribMember
                      ? `${selectedContribMember.first_name} ${selectedContribMember.last_name}`
                      : "Whole Church"}
                  </span>
                  <span className="text-xs text-slate-500">▾</span>
                </button>

                {memberDropdownOpen && (
                  <div className="absolute z-30 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-lg p-2 space-y-1.5">
                    <input
                      type="text"
                      value={memberDropdownSearch}
                      onChange={(e) => setMemberDropdownSearch(e.target.value)}
                      placeholder="Type to search member..."
                      autoFocus
                      className="w-full border border-slate-200 rounded-md px-2.5 py-1.5 text-xs focus:outline-none focus:border-emerald-500"
                    />
                    <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          onChangeContribMemberId("");
                          setMemberDropdownOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded font-medium hover:bg-slate-50 ${
                          !contribMemberId ? "bg-emerald-50 text-emerald-900" : "text-slate-900"
                        }`}
                      >
                        Whole Church
                      </button>
                      {filteredDropdownMembers.length === 0 ? (
                        <div className="px-2.5 py-2 text-slate-500">No matching members</div>
                      ) : (
                        filteredDropdownMembers.map((m) => {
                          const isSelected = String(m.id) === String(contribMemberId);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                onChangeContribMemberId(String(m.id));
                                setMemberDropdownOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-1.5 rounded hover:bg-slate-50 ${
                                isSelected
                                  ? "bg-emerald-50 font-semibold text-emerald-900"
                                  : "text-slate-900"
                              }`}
                            >
                              <div>
                                {m.first_name} {m.last_name}
                              </div>
                              {m.phone && (
                                <div className="text-[11px] text-slate-500">{m.phone}</div>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Contributor Label
                </label>
                <input
                  type="text"
                  value={contributorName}
                  onChange={(e) => onChangeContributorName(e.target.value)}
                  placeholder={contribMemberId ? "Optional override" : "Defaults to Whole Church"}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Amount ({getBranchCurrency(lockedBranchId || contribBranchId)})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={contribAmount}
                  onChange={(e) => onChangeContribAmount(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => onChangePaymentMethod(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="mobile_money">Mobile Money</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="card">Card</option>
                  <option value="cheque">Cheque</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Date</label>
                <input
                  type="date"
                  required
                  value={transactionDate}
                  onChange={(e) => onChangeTransactionDate(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Reference Number
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => onChangeReferenceNumber(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Notes</label>
                <input
                  type="text"
                  value={contribNotes}
                  onChange={(e) => onChangeContribNotes(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={triggerCloseModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Save Contribution
              </button>
            </div>
          </form>
        </div>
      )}

      {(contribModalMode === "category" || contribModalMode === "edit_category") &&
        canManageCategories && (
          <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
            <form
              onSubmit={handleCategoryFormSubmit}
              className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-4 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-base text-slate-900">
                  {isEditingCategory
                    ? "Edit Contribution Category"
                    : "Add Contribution Category"}
                </h3>
                <button
                  type="button"
                  onClick={triggerCloseModal}
                  className="text-xs text-slate-600 underline"
                >
                  Cancel
                </button>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Category Name</label>
                <input
                  type="text"
                  required
                  value={newCategoryName}
                  onChange={(e) => onChangeNewCategoryName(e.target.value)}
                  placeholder="e.g., Welfare Fund, Youth Ministry"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={newCategoryDesc}
                  onChange={(e) => onChangeNewCategoryDesc(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={effectiveShowOnMemberDashboard}
                  onChange={(e) => handleToggleShowOnMemberDashboard(e.target.checked)}
                />
                <span>Show this category on member dashboard</span>
              </label>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                <button
                  type="button"
                  onClick={triggerCloseModal}
                  className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  {isEditingCategory ? "Save Changes" : "Add Category"}
                </button>
              </div>
            </form>
          </div>
        )}
    </section>
  );
}