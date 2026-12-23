import React, { useMemo, useState } from "react";
import { formatMoney } from "./FinanceTab";

export default function ExpensesTab({
  expenses,
  financeSummary,
  branches,
  departments,
  expenseCategories = [],
  isBranchScopedUser = false,
  scopedBranchId = "",
  canWriteFinance,
  canVoidFinance,
  financeBranchFilter,
  financeStatusFilter,
  onChangeFinanceStatusFilter,
  financeMsg,
  onBackToFinance,
  expenseModalOpen,
  onOpenExpenseModal,
  onCloseExpenseModal,
  expenseCategoryModalOpen = false,
  onOpenExpenseCategoryModal,
  onCloseExpenseCategoryModal,
  newExpenseCategoryName = "",
  onChangeNewExpenseCategoryName,
  newExpenseCategoryDesc = "",
  onChangeNewExpenseCategoryDesc,
  onCreateExpenseCategory,
  expenseCategoryId = "",
  onChangeExpenseCategoryId,
  expenseBranchId,
  onChangeExpenseBranchId,
  expenseDepartmentId,
  onChangeExpenseDepartmentId,
  expenseTitle,
  onChangeExpenseTitle,
  expensePayeeName,
  onChangeExpensePayeeName,
  expenseAmount,
  onChangeExpenseAmount,
  expensePaymentMethod,
  onChangeExpensePaymentMethod,
  expenseDate,
  onChangeExpenseDate,
  expenseReference,
  onChangeExpenseReference,
  expenseNotes,
  onChangeExpenseNotes,
  onCreateExpense,
  onVoidExpense,
  getBranchCurrency,
}) {
  const [searchQuery, setSearchQuery] = useState("");

  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const lockedBranchDisplayName = lockedBranchId
    ? (branches || []).find((b) => String(b.id) === lockedBranchId)?.name || lockedBranchId
    : "";

  const categoryNameById = useMemo(() => {
    const map = {};
    for (const c of expenseCategories || []) {
      map[String(c.id)] = c.name;
    }
    return map;
  }, [expenseCategories]);

  const currency = useMemo(() => {
    if (financeSummary?.currency) return String(financeSummary.currency).toUpperCase();
    const effectiveBranch = lockedBranchId || financeBranchFilter;
    if (effectiveBranch && typeof getBranchCurrency === "function") {
      return getBranchCurrency(effectiveBranch);
    }
    return "GHS";
  }, [financeSummary, lockedBranchId, financeBranchFilter, getBranchCurrency]);

  const filteredExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (expenses || []).filter((exp) => {
      if (financeStatusFilter && financeStatusFilter !== "all" && exp.status !== financeStatusFilter) {
        return false;
      }
      if (!q) return true;
      const catLabel =
        exp.expense_category_name ||
        categoryNameById[String(exp.expense_category_id || "")] ||
        "";
      const haystack = [
        exp.title,
        exp.payee_name,
        exp.payment_method,
        exp.reference_number,
        exp.notes,
        exp.branch_name,
        exp.department_name,
        catLabel,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [expenses, financeStatusFilter, searchQuery, categoryNameById]);

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackToFinance}
            className="text-xs font-medium text-emerald-700 hover:underline"
          >
            ← Back to Finance
          </button>
          <h2 className="text-xl font-bold text-slate-900">Expenses</h2>
          <p className="text-sm text-slate-600">
            Record church and branch expenses, manage categories, filter by status, and void erroneous entries.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
          {canWriteFinance && (
            <>
              <button
                type="button"
                onClick={onOpenExpenseCategoryModal}
                className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 shrink-0"
              >
                Add Category
              </button>
              <button
                type="button"
                onClick={onOpenExpenseModal}
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 shrink-0"
              >
                Record Expense
              </button>
            </>
          )}
        </div>
      </div>

      {financeMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {financeMsg}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: "all", label: "All" },
            { key: "posted", label: "Posted" },
            { key: "voided", label: "Voided" },
          ].map((tab) => {
            const active = (financeStatusFilter || "all") === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => onChangeFinanceStatusFilter(tab.key)}
                className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-medium ${
                  active
                    ? "bg-emerald-700 text-white"
                    : "bg-slate-100 text-slate-800 hover:bg-slate-200/70"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search expense title, category, payee, method, or ref..."
          className="w-full sm:w-72 border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white text-slate-900"
        />
      </div>

      {/* Mobile Expense Cards */}
      <div className="md:hidden space-y-2.5">
        {filteredExpenses.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200/80 p-6 text-center text-sm text-slate-500 shadow-2xs">
            No expenses recorded yet.
          </div>
        ) : (
          filteredExpenses.map((exp) => {
            const rowCurr =
              typeof getBranchCurrency === "function"
                ? getBranchCurrency(exp.branch_id, currency)
                : currency;
            const isVoided = exp.status === "voided";
            const catLabel =
              exp.expense_category_name ||
              categoryNameById[String(exp.expense_category_id || "")] ||
              "";
            return (
              <div
                key={exp.id}
                className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2.5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900">{exp.title}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {exp.expense_date} •{" "}
                      <span className="capitalize">
                        {(exp.payment_method || "cash").replace(/_/g, " ")}
                      </span>
                      {catLabel ? ` • ${catLabel}` : ""}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-sm text-rose-900">
                      {formatMoney(exp.amount, rowCurr)}
                    </div>
                    <span
                      className={`inline-block mt-1 text-[11px] font-medium px-2 py-0.5 rounded ${
                        isVoided
                          ? "bg-rose-50 text-rose-700 border border-rose-200"
                          : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      }`}
                    >
                      {exp.status}
                    </span>
                  </div>
                </div>

                <div className="text-xs text-slate-700 space-y-0.5 pt-1 border-t border-slate-100">
                  <div>
                    <span className="text-slate-500">Scope: </span>
                    <span>
                      {exp.branch_name || "—"}
                      {exp.department_name ? ` • ${exp.department_name}` : ""}
                    </span>
                  </div>
                  {exp.payee_name && (
                    <div>
                      <span className="text-slate-500">Payee: </span>
                      <span>{exp.payee_name}</span>
                    </div>
                  )}
                  {exp.reference_number && (
                    <div>
                      <span className="text-slate-500">Ref: </span>
                      <span>{exp.reference_number}</span>
                    </div>
                  )}
                  {exp.notes && <div className="text-slate-600">{exp.notes}</div>}
                  {isVoided && exp.void_reason && (
                    <div className="text-rose-700 font-medium pt-0.5">
                      Void reason: {exp.void_reason}
                    </div>
                  )}
                </div>

                {canVoidFinance && !isVoided && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onVoidExpense(exp)}
                      className="w-full py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100"
                    >
                      Void Expense
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Expenses Table */}
      <div className="hidden md:block bg-white rounded-xl border border-slate-200/80 overflow-x-auto shadow-2xs">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200/80 text-xs text-slate-700">
            <tr>
              <th className="py-3 px-4 whitespace-nowrap">Date</th>
              <th className="py-3 px-4 whitespace-nowrap">Expense / Payee</th>
              <th className="py-3 px-4 whitespace-nowrap">Category</th>
              <th className="py-3 px-4 whitespace-nowrap">Method</th>
              <th className="py-3 px-4 whitespace-nowrap">Branch / Dept</th>
              <th className="py-3 px-4 whitespace-nowrap">Amount</th>
              <th className="py-3 px-4 whitespace-nowrap">Status</th>
              {canVoidFinance && <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredExpenses.length === 0 ? (
              <tr>
                <td
                  colSpan={canVoidFinance ? 8 : 7}
                  className="py-6 px-4 text-center text-slate-500"
                >
                  No expenses recorded yet.
                </td>
              </tr>
            ) : (
              filteredExpenses.map((exp) => {
                const rowCurr =
                  typeof getBranchCurrency === "function"
                    ? getBranchCurrency(exp.branch_id, currency)
                    : currency;
                const isVoided = exp.status === "voided";
                const catLabel =
                  exp.expense_category_name ||
                  categoryNameById[String(exp.expense_category_id || "")] ||
                  "—";
                return (
                  <tr key={exp.id} className="hover:bg-slate-50/80 align-top">
                    <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-600">
                      {exp.expense_date}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{exp.title}</div>
                      {(exp.payee_name || exp.reference_number || exp.notes) && (
                        <div className="text-xs text-slate-500 mt-0.5 space-y-0.5">
                          {exp.payee_name && <div>Payee: {exp.payee_name}</div>}
                          {exp.reference_number && <div>Ref: {exp.reference_number}</div>}
                          {exp.notes && <div>{exp.notes}</div>}
                        </div>
                      )}
                      {isVoided && exp.void_reason && (
                        <div className="text-xs text-rose-700 mt-1">
                          Void reason: {exp.void_reason}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-700">
                      {catLabel}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-600 capitalize">
                      {(exp.payment_method || "cash").replace(/_/g, " ")}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-700">
                      {exp.branch_name || "—"}
                      {exp.department_name ? ` • ${exp.department_name}` : ""}
                    </td>
                    <td className="py-3 px-4 font-semibold whitespace-nowrap text-rose-900">
                      {formatMoney(exp.amount, rowCurr)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium px-2 py-0.5 rounded ${
                          isVoided
                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                            : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                        }`}
                      >
                        {exp.status}
                      </span>
                    </td>
                    {canVoidFinance && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {!isVoided ? (
                          <button
                            type="button"
                            onClick={() => onVoidExpense(exp)}
                            className="px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100"
                          >
                            Void
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add Expense Category Modal */}
      {expenseCategoryModalOpen && canWriteFinance && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={onCreateExpenseCategory}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">Add Expense Category</h3>
              <button
                type="button"
                onClick={onCloseExpenseCategoryModal}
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
                value={newExpenseCategoryName}
                onChange={(e) => onChangeNewExpenseCategoryName?.(e.target.value)}
                placeholder="e.g., Utilities, Media & Sound, Welfare"
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={newExpenseCategoryDesc}
                onChange={(e) => onChangeNewExpenseCategoryDesc?.(e.target.value)}
                placeholder="Optional notes for budgeting and reporting..."
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={onCloseExpenseCategoryModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Save Category
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Expense Modal */}
      {expenseModalOpen && canWriteFinance && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={onCreateExpense}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">Record Expense</h3>
              <button
                type="button"
                onClick={onCloseExpenseModal}
                className="text-xs text-slate-600 underline"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Expense Title</label>
                <input
                  type="text"
                  required
                  value={expenseTitle}
                  onChange={(e) => onChangeExpenseTitle(e.target.value)}
                  placeholder="e.g., Utility Bill, Sound Equipment, Welfare Outreach"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={expenseAmount}
                  onChange={(e) => onChangeExpenseAmount(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Payment Method</label>
                <select
                  value={expensePaymentMethod}
                  onChange={(e) => onChangeExpensePaymentMethod(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="cash">Cash</option>
                  <option value="mobile_money">Mobile Money (MoMo)</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Expense Date</label>
                <input
                  type="date"
                  required
                  value={expenseDate}
                  onChange={(e) => onChangeExpenseDate(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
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
                    value={expenseBranchId}
                    onChange={(e) => onChangeExpenseBranchId(e.target.value)}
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Category (Optional)
                </label>
                <select
                  value={expenseCategoryId}
                  onChange={(e) => onChangeExpenseCategoryId?.(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">Uncategorized</option>
                  {(expenseCategories || []).map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Department (Optional)
                </label>
                <select
                  value={expenseDepartmentId}
                  onChange={(e) => onChangeExpenseDepartmentId(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">General / Church-Wide</option>
                  {(departments || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Payee / Vendor (Optional)
                </label>
                <input
                  type="text"
                  value={expensePayeeName}
                  onChange={(e) => onChangeExpensePayeeName(e.target.value)}
                  placeholder="Recipient or vendor"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Reference # (Optional)
                </label>
                <input
                  type="text"
                  value={expenseReference}
                  onChange={(e) => onChangeExpenseReference(e.target.value)}
                  placeholder="Receipt / Txn ID"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Notes (Optional)</label>
              <textarea
                rows={2}
                value={expenseNotes}
                onChange={(e) => onChangeExpenseNotes(e.target.value)}
                placeholder="Additional details about this expense..."
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={onCloseExpenseModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Save Expense
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}