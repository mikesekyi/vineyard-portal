import React, { useCallback, useEffect, useMemo, useState } from "react";

const EMPTY_LINE = {
  line_type: "revenue",
  contribution_category_id: "",
  expense_category_id: "",
  budgeted_amount: "",
  notes: "",
};

function formatMoney(value, currency = "GHS") {
  const num = Number(value ?? 0);
  const formatted = Number.isFinite(num)
    ? num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "0.00";
  return `${currency} ${formatted}`;
}

function formatPct(pct) {
  if (pct === null || pct === undefined || Number.isNaN(Number(pct))) return "—";
  return `${Number(pct).toFixed(1)}%`;
}

function statusBadge(status, isRevenue = false) {
  if (isRevenue) {
    return status === "ahead"
      ? { label: "Target Met", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" }
      : { label: "In Progress", cls: "bg-slate-100 text-slate-700 border-slate-200" };
  }
  if (status === "over_budget") {
    return { label: "Over Budget", cls: "bg-rose-50 text-rose-700 border-rose-200" };
  }
  if (status === "near_limit") {
    return { label: "Near Limit (≥85%)", cls: "bg-amber-50 text-amber-700 border-amber-200" };
  }
  return { label: "On Track", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
}

export default function BudgetTab({
  apiFetch,
  branches = [],
  selectedBranchId = "",
  canWrite = false,
  onBackToFinance,
}) {
  const [budgets, setBudgets] = useState([]);
  const [revenueCategories, setRevenueCategories] = useState([]);
  const [expenseCategories, setExpenseCategories] = useState([]);
  const [selectedBudgetId, setSelectedBudgetId] = useState("");
  const [variance, setVariance] = useState(null);
  const [varianceTab, setVarianceTab] = useState("revenue"); // "revenue" | "expense"
  const [asOfDate, setAsOfDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [loading, setLoading] = useState(false);
  const [varianceLoading, setVarianceLoading] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Create budget form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState("");
  const [branchId, setBranchId] = useState(selectedBranchId || "");
  const [periodType, setPeriodType] = useState("monthly");
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
  });
  const [budgetStatus, setBudgetStatus] = useState("active");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState([{ ...EMPTY_LINE }]);
  const [saving, setSaving] = useState(false);

  const requestJson = useCallback(
    async (path, options = {}) => {
      if (typeof apiFetch === "function") {
        return apiFetch(path, options);
      }
      const token = localStorage.getItem("access_token");
      const res = await fetch(path, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(options.headers || {}),
        },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `Request failed (${res.status})`);
      }
      return res.json();
    },
    [apiFetch]
  );

  const loadCategories = useCallback(async () => {
    const [revCats, expCats] = await Promise.all([
      requestJson("/api/budgets/revenue-categories"),
      requestJson("/api/expenses/categories"),
    ]);
    setRevenueCategories(Array.isArray(revCats) ? revCats : []);
    setExpenseCategories(Array.isArray(expCats) ? expCats : []);
  }, [requestJson]);

  const loadBudgets = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (selectedBranchId) params.set("branch_id", selectedBranchId);
      if (statusFilter) params.set("status", statusFilter);
      const query = params.toString() ? `?${params.toString()}` : "";
      const list = await requestJson(`/api/budgets${query}`);
      const rows = Array.isArray(list) ? list : [];
      setBudgets(rows);
      setSelectedBudgetId((prev) => {
        if (prev && rows.some((b) => b.id === prev)) return prev;
        return rows[0]?.id || "";
      });
    } catch (err) {
      setError(err.message || "Failed to load budgets");
    } finally {
      setLoading(false);
    }
  }, [requestJson, selectedBranchId, statusFilter]);

  const loadVariance = useCallback(
    async (budgetId, overrideAsOf = asOfDate) => {
      if (!budgetId) {
        setVariance(null);
        return;
      }
      setVarianceLoading(true);
      setError("");
      try {
        const query = overrideAsOf ? `?as_of_date=${encodeURIComponent(overrideAsOf)}` : "";
        const data = await requestJson(`/api/budgets/${budgetId}/variance${query}`);
        setVariance(data);
      } catch (err) {
        setError(err.message || "Failed to load budget variance");
      } finally {
        setVarianceLoading(false);
      }
    },
    [requestJson, asOfDate]
  );

  useEffect(() => {
    loadCategories().catch(() => {});
  }, [loadCategories]);

  useEffect(() => {
    loadBudgets();
  }, [loadBudgets]);

  useEffect(() => {
    setBranchId(selectedBranchId || "");
  }, [selectedBranchId]);

  useEffect(() => {
    loadVariance(selectedBudgetId, asOfDate);
  }, [selectedBudgetId, asOfDate, loadVariance]);

  const updateLine = (idx, patch) => {
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== idx) return line;
        const next = { ...line, ...patch };
        if (patch.line_type === "revenue") {
          next.expense_category_id = "";
        } else if (patch.line_type === "expense") {
          next.contribution_category_id = "";
        }
        return next;
      })
    );
  };

  const handleCreateBudget = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const normalizedLines = lines
        .filter((l) => Number(l.budgeted_amount) > 0)
        .map((l) => ({
          line_type: l.line_type,
          contribution_category_id:
            l.line_type === "revenue" ? l.contribution_category_id || null : null,
          expense_category_id:
            l.line_type === "expense" ? l.expense_category_id || null : null,
          budgeted_amount: Number(l.budgeted_amount).toFixed(2),
          notes: l.notes?.trim() || null,
        }));

      const created = await requestJson("/api/budgets", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          branch_id: branchId || null,
          period_type: periodType,
          start_date: startDate,
          end_date: endDate,
          status: budgetStatus,
          notes: notes.trim() || null,
          lines: normalizedLines,
        }),
      });

      setShowCreateForm(false);
      setName("");
      setNotes("");
      setLines([{ ...EMPTY_LINE }]);
      setNotice(`Budget "${created.name}" created.`);
      await loadBudgets();
      setSelectedBudgetId(created.id);
    } catch (err) {
      setError(err.message || "Could not create budget");
    } finally {
      setSaving(false);
    }
  };

  const handleBudgetStatusChange = async (nextStatus) => {
    if (!selectedBudgetId) return;
    setStatusSaving(true);
    setError("");
    setNotice("");
    try {
      await requestJson(`/api/budgets/${selectedBudgetId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setVariance((prev) =>
        prev?.budget ? { ...prev, budget: { ...prev.budget, status: nextStatus } } : prev
      );
      setBudgets((prev) =>
        prev.map((b) => (b.id === selectedBudgetId ? { ...b, status: nextStatus } : b))
      );
      setNotice(`Budget marked as ${nextStatus}.`);
      await loadBudgets();
      await loadVariance(selectedBudgetId, asOfDate);
    } catch (err) {
      setError(err.message || "Failed to update budget status");
    } finally {
      setStatusSaving(false);
    }
  };

  const currency = variance?.budget?.currency || "GHS";
  const overview = variance?.overview;
  const revenueLines = variance?.revenue_lines || [];
  const expenseLines = variance?.expense_lines || [];

  const selectedBudgetStatus = useMemo(() => {
    if (variance?.budget?.status) return variance.budget.status;
    const match = budgets.find((b) => b.id === selectedBudgetId);
    return match?.status || "active";
  }, [variance, budgets, selectedBudgetId]);

  const draftTotals = useMemo(() => {
    return lines.reduce(
      (acc, l) => {
        const amt = Number(l.budgeted_amount) || 0;
        if (l.line_type === "revenue") acc.rev += amt;
        else acc.exp += amt;
        return acc;
      },
      { rev: 0, exp: 0 }
    );
  }, [lines]);

  return (
    <div className="space-y-6">
      {/* Header & Finance Gateway Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <div className="flex items-center gap-2">
            {onBackToFinance && (
              <button
                type="button"
                onClick={onBackToFinance}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                ← Finance Overview
              </button>
            )}
            <h2 className="text-lg font-semibold text-slate-900">Budgets & Variance Analysis</h2>
          </div>
          <p className="text-sm text-slate-500">
            Compare budgeted revenue (contribution categories) and expenses against actuals mid-period or at period close.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="draft">Draft</option>
            <option value="closed">Closed</option>
          </select>

          {canWrite && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              {showCreateForm ? "Close Builder" : "+ New Period Budget"}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* Create Budget Builder */}
      {showCreateForm && canWrite && (
        <form
          onSubmit={handleCreateBudget}
          className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-5"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">Create Period Budget</h3>
            <div className="text-xs text-slate-600">
              Planned Net: <strong>{formatMoney(draftTotals.rev - draftTotals.exp, currency)}</strong>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              required
              placeholder="Budget Name (e.g., Dec 2026 Operating)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Church-Wide (All Branches)</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
              <option value="custom">Custom</option>
            </select>
            <select
              value={budgetStatus}
              onChange={(e) => setBudgetStatus(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="active">Active</option>
              <option value="draft">Draft</option>
              <option value="closed">Closed</option>
            </select>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <input
              type="date"
              required
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm sm:col-span-2"
            />
          </div>

          {/* Line Items */}
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              Budget Lines (Revenue & Expenditure)
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-12">
                <select
                  value={line.line_type}
                  onChange={(e) => updateLine(idx, { line_type: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm sm:col-span-2"
                >
                  <option value="revenue">Revenue</option>
                  <option value="expense">Expense</option>
                </select>

                {line.line_type === "revenue" ? (
                  <select
                    required
                    value={line.contribution_category_id}
                    onChange={(e) => updateLine(idx, { contribution_category_id: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm sm:col-span-4"
                  >
                    <option value="">Select Contribution Category...</option>
                    {revenueCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    required
                    value={line.expense_category_id}
                    onChange={(e) => updateLine(idx, { expense_category_id: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm sm:col-span-4"
                  >
                    <option value="">Select Expense Category...</option>
                    {expenseCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}

                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="Budgeted Amount"
                  value={line.budgeted_amount}
                  onChange={(e) => updateLine(idx, { budgeted_amount: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm sm:col-span-2"
                />

                <input
                  type="text"
                  placeholder="Line note"
                  value={line.notes}
                  onChange={(e) => updateLine(idx, { notes: e.target.value })}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm sm:col-span-3"
                />

                <button
                  type="button"
                  disabled={lines.length === 1}
                  onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-40 sm:col-span-1"
                >
                  Remove
                </button>
              </div>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLines((prev) => [...prev, { ...EMPTY_LINE }])}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                + Add Line
              </button>

              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Budget"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Budget Selector + Snapshot Date Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-[220px] flex-1">
            <label className="block text-xs font-medium text-slate-500">Active Period Budget</label>
            <select
              value={selectedBudgetId}
              onChange={(e) => setSelectedBudgetId(e.target.value)}
              disabled={loading || budgets.length === 0}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {budgets.length === 0 ? (
                <option value="">No budgets found</option>
              ) : (
                budgets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.start_date} → {b.end_date}) · {b.branch_name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500">
              As-Of Date (Mid / End Period)
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              {asOfDate && (
                <button
                  type="button"
                  onClick={() => setAsOfDate("")}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50"
                >
                  Full Period
                </button>
              )}
            </div>
          </div>

          {canWrite && selectedBudgetId && (
            <div>
              <label className="block text-xs font-medium text-slate-500">Period Status</label>
              <select
                value={selectedBudgetStatus}
                disabled={statusSaving || varianceLoading}
                onChange={(e) => handleBudgetStatusChange(e.target.value)}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="draft">Draft</option>
                <option value="active">Active</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Overview Analysis Cards */}
      {varianceLoading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Calculating budget variance...
        </div>
      ) : overview ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Revenue Usage</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">
                {formatPct(overview.revenue_usage_pct)}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                {formatMoney(overview.actual_revenue, currency)} /{" "}
                {formatMoney(overview.budgeted_revenue, currency)}
              </div>
              <div className="mt-1 text-xs font-medium text-slate-700">
                Variance: {formatMoney(overview.revenue_variance, currency)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Expense Usage</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">
                {formatPct(overview.expense_usage_pct)}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                {formatMoney(overview.actual_expense, currency)} /{" "}
                {formatMoney(overview.budgeted_expense, currency)}
              </div>
              <div className="mt-1 text-xs font-medium text-slate-700">
                Remaining / Variance: {formatMoney(overview.expense_variance, currency)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Actual Net Position</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">
                {formatMoney(overview.actual_net, currency)}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Budgeted Net: {formatMoney(overview.budgeted_net, currency)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-medium text-slate-500">Net Variance vs. Plan</div>
              <div
                className={`mt-1 text-2xl font-bold ${
                  Number(overview.net_variance) >= 0 ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                {formatMoney(overview.net_variance, currency)}
              </div>
              <div className="mt-1 text-xs text-slate-600">
                Snapshot through {variance.budget.effective_end_date}{" "}
                {variance.budget.is_period_completed ? "(Period Complete)" : "(In Period)"}
              </div>
            </div>
          </div>

          {/* Tabbed Variance Breakdown */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => setVarianceTab("revenue")}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    varianceTab === "revenue"
                      ? "bg-[#044729] text-white"
                      : "text-slate-700 hover:bg-white"
                  }`}
                >
                  <span>Revenue Variance</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                      varianceTab === "revenue"
                        ? "bg-white/20 text-white"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {revenueLines.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setVarianceTab("expense")}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                    varianceTab === "expense"
                      ? "bg-emerald-700 text-white"
                      : "text-slate-700 hover:bg-white"
                  }`}
                >
                  <span>Expenditure Variance</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                      varianceTab === "expense"
                        ? "bg-white/20 text-white"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {expenseLines.length}
                  </span>
                </button>
              </div>

              <span className="text-xs text-slate-500">
                {varianceTab === "revenue"
                  ? "Contribution categories"
                  : "Expense categories"}
              </span>
            </div>

            <div className="overflow-x-auto">
              {varianceTab === "revenue" ? (
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5 text-right">Budgeted</th>
                      <th className="px-4 py-2.5 text-right">Actual</th>
                      <th className="px-4 py-2.5 text-right">Variance (Actual - Budget)</th>
                      <th className="px-4 py-2.5 text-right">Usage %</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {revenueLines.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-4 text-center text-slate-500">
                          No revenue budget lines configured.
                        </td>
                      </tr>
                    ) : (
                      revenueLines.map((row) => {
                        const badge = statusBadge(row.status, true);
                        return (
                          <tr key={row.line_id}>
                            <td className="px-4 py-2.5 font-medium text-slate-900">
                              {row.category_name}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {formatMoney(row.budgeted, currency)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {formatMoney(row.actual, currency)}
                            </td>
                            <td
                              className={`px-4 py-2.5 text-right font-medium ${
                                Number(row.variance) >= 0 ? "text-emerald-700" : "text-slate-700"
                              }`}
                            >
                              {formatMoney(row.variance, currency)}
                            </td>
                            <td className="px-4 py-2.5 text-right">{formatPct(row.usage_pct)}</td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5 text-right">Budgeted</th>
                      <th className="px-4 py-2.5 text-right">Actual</th>
                      <th className="px-4 py-2.5 text-right">Variance (Budget - Actual)</th>
                      <th className="px-4 py-2.5 text-right">Usage %</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {expenseLines.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-4 text-center text-slate-500">
                          No expense budget lines configured.
                        </td>
                      </tr>
                    ) : (
                      expenseLines.map((row) => {
                        const badge = statusBadge(row.status, false);
                        return (
                          <tr key={row.line_id}>
                            <td className="px-4 py-2.5 font-medium text-slate-900">
                              {row.category_name}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {formatMoney(row.budgeted, currency)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              {formatMoney(row.actual, currency)}
                            </td>
                            <td
                              className={`px-4 py-2.5 text-right font-medium ${
                                Number(row.variance) < 0 ? "text-rose-700" : "text-emerald-700"
                              }`}
                            >
                              {formatMoney(row.variance, currency)}
                            </td>
                            <td className="px-4 py-2.5 text-right">{formatPct(row.usage_pct)}</td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}