import React, { useCallback, useEffect, useMemo, useState } from "react";
import { formatMoney } from "./FinanceTab";

const CONDITION_OPTIONS = [
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "needs_repair", label: "Needs Repair" },
  { value: "damaged", label: "Damaged" },
];

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "in_repair", label: "In Repair" },
  { value: "missing", label: "Missing" },
  { value: "retired", label: "Retired" },
  { value: "disposed", label: "Disposed" },
];

const LOG_ACTION_OPTIONS = [
  { value: "maintenance", label: "Maintenance / Repair" },
  { value: "transferred", label: "Transfer / Reassign Custody" },
  { value: "condition_updated", label: "Condition Check" },
  { value: "disposed", label: "Retire / Dispose" },
];

function formatEnumLabel(val, fallback = "—") {
  if (!val) return fallback;
  return String(val)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function statusBadgeStyle(status) {
  switch (String(status || "active").toLowerCase()) {
    case "active":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "in_repair":
      return "bg-amber-100 text-amber-800 border-amber-200";
    case "missing":
      return "bg-rose-100 text-rose-800 border-rose-200";
    case "retired":
    case "disposed":
      return "bg-slate-100 text-slate-700 border-slate-200";
    default:
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
  }
}

function conditionBadgeStyle(condition) {
  switch (String(condition || "good").toLowerCase()) {
    case "good":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "fair":
      return "bg-sky-50 text-sky-800 border-sky-200";
    case "needs_repair":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "damaged":
      return "bg-rose-50 text-rose-700 border-rose-200";
    default:
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
  }
}

export default function AssetsTab({
  apiFetch,
  authToken = "",
  apiBaseUrl = "",
  branches = [],
  departments = [],
  members = [],
  church = null,
  branchNameById = {},
  getBranchCurrency,
  isBranchScopedUser = false,
  scopedBranchId = "",
  activeBranchId = "",
  canWriteAssets = false,
}) {
  const [assets, setAssets] = useState([]);
  const [assetCategories, setAssetCategories] = useState([]);
  const [assetSummary, setAssetSummary] = useState(null);
  const [assetMsg, setAssetMsg] = useState("");
  const [loadingAssets, setLoadingAssets] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [conditionFilter, setConditionFilter] = useState("");

  // Category modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryDesc, setNewCategoryDesc] = useState("");
  const [submittingCategory, setSubmittingCategory] = useState(false);

  // Create / Edit asset modal state
  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const effectiveBranchFilter = lockedBranchId || String(activeBranchId || "").trim();

  const [assetModalMode, setAssetModalMode] = useState(null); // null | "create" | "edit"
  const [editingAssetId, setEditingAssetId] = useState(null);
  const [assetBranchId, setAssetBranchId] = useState(
    lockedBranchId || effectiveBranchFilter || (branches[0] ? String(branches[0].id) : "")
  );
  const [assetCategoryId, setAssetCategoryId] = useState("");
  const [assetDepartmentId, setAssetDepartmentId] = useState("");
  const [assetAssignedMemberId, setAssetAssignedMemberId] = useState("");
  const [assetName, setAssetName] = useState("");
  const [assetTag, setAssetTag] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [locationDetail, setLocationDetail] = useState("");
  const [assetCondition, setAssetCondition] = useState("good");
  const [assetStatus, setAssetStatus] = useState("active");
  const [assetQuantity, setAssetQuantity] = useState("1");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [purchaseCost, setPurchaseCost] = useState("");
  const [warrantyExpiry, setWarrantyExpiry] = useState("");
  const [assetNotes, setAssetNotes] = useState("");
  const [submittingAsset, setSubmittingAsset] = useState(false);

  // Asset detail & log modal state
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [assetLogs, setAssetLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logAction, setLogAction] = useState("maintenance");
  const [logConditionAfter, setLogConditionAfter] = useState("");
  const [logStatusAfter, setLogStatusAfter] = useState("");
  const [logToDeptId, setLogToDeptId] = useState("");
  const [logToMemberId, setLogToMemberId] = useState("");
  const [logCost, setLogCost] = useState("");
  const [logNotes, setLogNotes] = useState("");
  const [submittingLog, setSubmittingLog] = useState(false);

  const requestApi = useCallback(
    async (path, options = {}) => {
      if (typeof apiFetch === "function") {
        return apiFetch(path, options);
      }
      const base = String(apiBaseUrl || "").replace(/\/$/, "");
      const res = await fetch(`${base}${path}`, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          ...(options.headers || {}),
        },
      });
      if (res.status === 204) return null;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Request failed (${res.status})`);
      }
      return data;
    },
    [apiFetch, apiBaseUrl, authToken]
  );

  const loadAllAssetsData = useCallback(async () => {
    setLoadingAssets(true);
    try {
      const qs = effectiveBranchFilter
        ? `?branch_id=${encodeURIComponent(effectiveBranchFilter)}`
        : "";
      const [listRows, catRows, sumData] = await Promise.all([
        requestApi(`/api/assets${qs}`).catch(() => []),
        requestApi("/api/assets/categories").catch(() => []),
        requestApi(`/api/assets/summary${qs}`).catch(() => null),
      ]);
      setAssets(Array.isArray(listRows) ? listRows : []);
      setAssetCategories(Array.isArray(catRows) ? catRows : []);
      setAssetSummary(sumData || null);
    } finally {
      setLoadingAssets(false);
    }
  }, [effectiveBranchFilter, requestApi]);

  useEffect(() => {
    loadAllAssetsData();
  }, [loadAllAssetsData]);

  const lockedBranchDisplayName = lockedBranchId
    ? branchNameById?.[lockedBranchId] ||
      branches.find((b) => String(b.id) === lockedBranchId)?.name ||
      lockedBranchId
    : "";

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (Array.isArray(assets) ? assets : []).filter((item) => {
      if (categoryFilter && String(item.category_id || "") !== String(categoryFilter)) {
        return false;
      }
      if (departmentFilter && String(item.department_id || "") !== String(departmentFilter)) {
        return false;
      }
      if (statusFilter && String(item.status || "").toLowerCase() !== statusFilter.toLowerCase()) {
        return false;
      }
      if (
        conditionFilter &&
        String(item.condition || "").toLowerCase() !== conditionFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.name,
        item.asset_tag,
        item.serial_number,
        item.location_detail,
        item.category_name,
        item.department_name,
        item.assigned_member_name,
        item.branch_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [
    assets,
    categoryFilter,
    departmentFilter,
    statusFilter,
    conditionFilter,
    searchQuery,
  ]);

  const branchDepartments = useMemo(() => {
    const targetBr = lockedBranchId || assetBranchId;
    if (!targetBr) return departments || [];
    return (departments || []).filter(
      (d) => !d.branch_id || String(d.branch_id) === String(targetBr)
    );
  }, [departments, lockedBranchId, assetBranchId]);

  const branchMembers = useMemo(() => {
    const targetBr = lockedBranchId || assetBranchId;
    if (!targetBr) return members || [];
    return (members || []).filter(
      (m) => !m.branch_id || String(m.branch_id) === String(targetBr)
    );
  }, [members, lockedBranchId, assetBranchId]);

  const displayCurrency = useMemo(() => {
    if (typeof getBranchCurrency === "function") {
      return getBranchCurrency(lockedBranchId || effectiveBranchFilter || assetBranchId || "");
    }
    return (church?.currency || "GHS").toUpperCase();
  }, [getBranchCurrency, lockedBranchId, effectiveBranchFilter, assetBranchId, church]);

  function openCreateAssetModal() {
    const br =
      lockedBranchId || effectiveBranchFilter || (branches[0] ? String(branches[0].id) : "");
    setAssetMsg("");
    setAssetModalMode("create");
    setEditingAssetId(null);
    setAssetBranchId(br);
    setAssetCategoryId(assetCategories[0] ? String(assetCategories[0].id) : "");
    setAssetDepartmentId("");
    setAssetAssignedMemberId("");
    setAssetName("");
    setAssetTag("");
    setSerialNumber("");
    setLocationDetail("");
    setAssetCondition("good");
    setAssetStatus("active");
    setAssetQuantity("1");
    setPurchaseDate("");
    setPurchaseCost("");
    setWarrantyExpiry("");
    setAssetNotes("");
  }

  function openEditAssetModal(item) {
    setAssetMsg("");
    setAssetModalMode("edit");
    setEditingAssetId(item.id);
    setAssetBranchId(lockedBranchId || (item.branch_id ? String(item.branch_id) : ""));
    setAssetCategoryId(item.category_id ? String(item.category_id) : "");
    setAssetDepartmentId(item.department_id ? String(item.department_id) : "");
    setAssetAssignedMemberId(item.assigned_member_id ? String(item.assigned_member_id) : "");
    setAssetName(item.name || "");
    setAssetTag(item.asset_tag || "");
    setSerialNumber(item.serial_number || "");
    setLocationDetail(item.location_detail || "");
    setAssetCondition(item.condition || "good");
    setAssetStatus(item.status || "active");
    setAssetQuantity(String(item.quantity ?? 1));
    setPurchaseDate(item.purchase_date ? String(item.purchase_date).slice(0, 10) : "");
    setPurchaseCost(
      item.purchase_cost !== null && item.purchase_cost !== undefined
        ? String(item.purchase_cost)
        : ""
    );
    setWarrantyExpiry(item.warranty_expiry ? String(item.warranty_expiry).slice(0, 10) : "");
    setAssetNotes(item.notes || "");
  }

  async function handleSaveAssetSubmit(e) {
    e.preventDefault();
    setAssetMsg("");
    setSubmittingAsset(true);
    try {
      const targetBr = lockedBranchId || assetBranchId;
      const qtyNum = Math.max(1, parseInt(assetQuantity || "1", 10) || 1);
      const costNum =
        purchaseCost !== "" && !Number.isNaN(Number(purchaseCost))
          ? Number(purchaseCost)
          : null;
      const currCode =
        typeof getBranchCurrency === "function" ? getBranchCurrency(targetBr) : "GHS";

      if (assetModalMode === "edit" && editingAssetId) {
        const updated = await requestApi(`/api/assets/${editingAssetId}`, {
          method: "PATCH",
          body: JSON.stringify({
            category_id: assetCategoryId || null,
            department_id: assetDepartmentId || null,
            assigned_member_id: assetAssignedMemberId || null,
            name: assetName.trim(),
            asset_tag: assetTag.trim() || null,
            serial_number: serialNumber.trim() || null,
            location_detail: locationDetail.trim() || null,
            condition: assetCondition,
            status: assetStatus,
            quantity: qtyNum,
            purchase_date: purchaseDate || null,
            purchase_cost: costNum,
            currency: currCode,
            warranty_expiry: warrantyExpiry || null,
            notes: assetNotes.trim() || null,
          }),
        });
        if (updated && selectedAsset && String(selectedAsset.id) === String(editingAssetId)) {
          setSelectedAsset(updated);
        }
        setAssetMsg("Asset updated.");
      } else {
        await requestApi("/api/assets", {
          method: "POST",
          body: JSON.stringify({
            branch_id: targetBr,
            category_id: assetCategoryId || null,
            department_id: assetDepartmentId || null,
            assigned_member_id: assetAssignedMemberId || null,
            name: assetName.trim(),
            asset_tag: assetTag.trim() || null,
            serial_number: serialNumber.trim() || null,
            location_detail: locationDetail.trim() || null,
            condition: assetCondition,
            status: assetStatus,
            quantity: qtyNum,
            purchase_date: purchaseDate || null,
            purchase_cost: costNum,
            currency: currCode,
            warranty_expiry: warrantyExpiry || null,
            notes: assetNotes.trim() || null,
          }),
        });
        setAssetMsg("Asset registered.");
      }

      setAssetModalMode(null);
      setEditingAssetId(null);
      await loadAllAssetsData();
    } catch (err) {
      setAssetMsg(err.message);
    } finally {
      setSubmittingAsset(false);
    }
  }

  async function handleSaveCategorySubmit(e) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setAssetMsg("");
    setSubmittingCategory(true);
    try {
      await requestApi("/api/assets/categories", {
        method: "POST",
        body: JSON.stringify({
          name: newCategoryName.trim(),
          description: newCategoryDesc.trim() || null,
        }),
      });
      setNewCategoryName("");
      setNewCategoryDesc("");
      setCategoryModalOpen(false);
      setAssetMsg("Asset category added.");
      await loadAllAssetsData();
    } catch (err) {
      setAssetMsg(err.message);
    } finally {
      setSubmittingCategory(false);
    }
  }

  async function handleOpenAssetLogs(item) {
    setSelectedAsset(item);
    setAssetLogs([]);
    setLogAction("maintenance");
    setLogConditionAfter(item.condition || "good");
    setLogStatusAfter(item.status || "active");
    setLogToDeptId(item.department_id ? String(item.department_id) : "");
    setLogToMemberId(item.assigned_member_id ? String(item.assigned_member_id) : "");
    setLogCost("");
    setLogNotes("");

    setLoadingLogs(true);
    try {
      const rows = await requestApi(`/api/assets/${item.id}/logs`).catch(() => []);
      setAssetLogs(Array.isArray(rows) ? rows : []);
    } finally {
      setLoadingLogs(false);
    }
  }

  async function handleAddLogSubmit(e) {
    e.preventDefault();
    if (!selectedAsset) return;
    setAssetMsg("");
    setSubmittingLog(true);
    try {
      const costVal =
        logCost !== "" && !Number.isNaN(Number(logCost)) ? Number(logCost) : null;
      await requestApi(`/api/assets/${selectedAsset.id}/logs`, {
        method: "POST",
        body: JSON.stringify({
          action: logAction,
          condition_after: logConditionAfter || null,
          status_after: logStatusAfter || null,
          to_department_id: logToDeptId || null,
          to_member_id: logToMemberId || null,
          cost: costVal,
          notes: logNotes.trim() || null,
        }),
      });
      setLogCost("");
      setLogNotes("");
      setAssetMsg("Asset log recorded.");
      const rows = await requestApi(`/api/assets/${selectedAsset.id}/logs`).catch(() => []);
      setAssetLogs(Array.isArray(rows) ? rows : []);
      await loadAllAssetsData();
    } catch (err) {
      setAssetMsg(err.message);
    } finally {
      setSubmittingLog(false);
    }
  }

  const totalRecords = assetSummary?.total_records ?? filteredAssets.length;
  const totalUnits =
    assetSummary?.total_units ??
    filteredAssets.reduce((acc, item) => acc + (Number(item.quantity) || 1), 0);
  const needsAttentionCount =
    assetSummary?.needs_attention_count ??
    filteredAssets.filter(
      (item) =>
        item.status === "in_repair" ||
        item.condition === "needs_repair" ||
        item.condition === "damaged"
    ).length;
  const totalPurchaseValue =
    assetSummary?.total_purchase_value ??
    filteredAssets.reduce(
      (acc, item) => acc + (Number(item.purchase_cost) || 0) * (Number(item.quantity) || 1),
      0
    );

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Asset Registry</h2>
          <p className="text-sm text-emerald-800/80">
            Track church equipment, instruments, vehicles, property, department custody, and
            maintenance history.
          </p>
        </div>

        {canWriteAssets && (
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setCategoryModalOpen(true)}
              className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
            >
              + Add Category
            </button>
            <button
              type="button"
              onClick={openCreateAssetModal}
              className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
            >
              + Register Asset
            </button>
          </div>
        )}
      </div>

      {assetMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {assetMsg}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-emerald-100 p-4">
          <span className="text-xs text-emerald-700 block">Asset Records</span>
          <span className="text-xl font-bold text-emerald-950 mt-0.5 block">
            {totalRecords}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-emerald-100 p-4">
          <span className="text-xs text-emerald-700 block">Total Units</span>
          <span className="text-xl font-bold text-emerald-950 mt-0.5 block">{totalUnits}</span>
        </div>
        <div className="bg-white rounded-xl border border-emerald-100 p-4">
          <span className="text-xs text-emerald-700 block">Repair / Attention</span>
          <span className="text-xl font-bold text-amber-800 mt-0.5 block">
            {needsAttentionCount}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-emerald-100 p-4">
          <span className="text-xs text-emerald-700 block">Recorded Value</span>
          <span className="text-xl font-bold text-emerald-950 mt-0.5 block">
            {formatMoney(totalPurchaseValue, displayCurrency)}
          </span>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-emerald-100 p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search asset, tag, serial, location..."
          className="border border-emerald-200 rounded-lg px-3 py-1.5 text-xs bg-white lg:col-span-2"
        />

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
        >
          <option value="">All Categories</option>
          {(assetCategories || []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={departmentFilter}
          onChange={(e) => setDepartmentFilter(e.target.value)}
          className="border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
        >
          <option value="">All Departments</option>
          {(departments || []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>

        <div className="flex gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="flex-1 border border-emerald-200 rounded-lg px-2 py-1.5 text-xs bg-white"
          >
            <option value="">All Statuses</option>
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={conditionFilter}
            onChange={(e) => setConditionFilter(e.target.value)}
            className="flex-1 border border-emerald-200 rounded-lg px-2 py-1.5 text-xs bg-white"
          >
            <option value="">All Conditions</option>
            {CONDITION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loadingAssets && filteredAssets.length === 0 ? (
        <div className="bg-white rounded-xl border border-emerald-100 p-6 text-center text-sm text-emerald-800/70">
          Loading assets...
        </div>
      ) : (
        <>
          <div className="md:hidden space-y-2.5">
            {filteredAssets.length === 0 ? (
              <div className="bg-white rounded-xl border border-emerald-100 p-6 text-center text-sm text-emerald-800/70">
                No assets match your filter.
              </div>
            ) : (
              filteredAssets.map((item) => {
                const itemCurr =
                  typeof getBranchCurrency === "function"
                    ? getBranchCurrency(item.branch_id, item.currency)
                    : item.currency || "GHS";
                return (
                  <div
                    key={item.id}
                    className="bg-white rounded-xl border border-emerald-100 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-emerald-950 truncate">
                          {item.name}
                        </div>
                        <div className="text-xs text-emerald-700 mt-0.5">
                          {item.asset_tag ? `Tag: ${item.asset_tag} • ` : ""}
                          {item.category_name || "Uncategorized"}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${statusBadgeStyle(
                          item.status
                        )}`}
                      >
                        {formatEnumLabel(item.status)}
                      </span>
                    </div>

                    <div className="text-xs text-emerald-900/90 space-y-1 pt-1 border-t border-emerald-50">
                      <div>
                        <span className="text-emerald-700">Branch / Dept: </span>
                        <span>
                          {item.branch_name || branchNameById[String(item.branch_id)] || "—"}
                          {item.department_name ? ` • ${item.department_name}` : ""}
                        </span>
                      </div>
                      <div>
                        <span className="text-emerald-700">Qty / Condition: </span>
                        <span className="font-medium">{item.quantity ?? 1}</span> •{" "}
                        <span>{formatEnumLabel(item.condition)}</span>
                      </div>
                      {item.purchase_cost !== null && item.purchase_cost !== undefined && (
                        <div>
                          <span className="text-emerald-700">Cost: </span>
                          <span className="font-medium">
                            {formatMoney(item.purchase_cost, itemCurr)}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenAssetLogs(item)}
                        className="flex-1 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50/50 text-emerald-950 text-xs font-medium hover:bg-emerald-100/70"
                      >
                        History & Logs
                      </button>
                      {canWriteAssets && (
                        <button
                          type="button"
                          onClick={() => openEditAssetModal(item)}
                          className="flex-1 py-1.5 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block bg-white rounded-xl border border-emerald-100 overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs font-semibold text-emerald-950">
                <tr>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Asset</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Category</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Branch / Dept</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Qty</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Condition</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Cost</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-50">
                {filteredAssets.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-6 px-4 text-center text-emerald-800/70">
                      No assets match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredAssets.map((item) => {
                    const itemCurr =
                      typeof getBranchCurrency === "function"
                        ? getBranchCurrency(item.branch_id, item.currency)
                        : item.currency || "GHS";
                    return (
                      <tr key={item.id} className="hover:bg-emerald-50/40">
                        <td className="py-2.5 px-3.5">
                          <div className="font-medium text-emerald-950">{item.name}</div>
                          <div className="text-xs text-emerald-700">
                            {item.asset_tag ? `Tag: ${item.asset_tag}` : "No tag"}
                            {item.serial_number ? ` • S/N: ${item.serial_number}` : ""}
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap text-xs">
                          {item.category_name || "—"}
                        </td>
                        <td className="py-2.5 px-3.5 text-xs">
                          <div className="font-medium text-emerald-950">
                            {item.branch_name || branchNameById[String(item.branch_id)] || "—"}
                          </div>
                          {item.department_name && (
                            <div className="text-emerald-700">{item.department_name}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap text-xs font-medium">
                          {item.quantity ?? 1}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${conditionBadgeStyle(
                              item.condition
                            )}`}
                          >
                            {formatEnumLabel(item.condition)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${statusBadgeStyle(
                              item.status
                            )}`}
                          >
                            {formatEnumLabel(item.status)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap text-xs font-medium">
                          {item.purchase_cost !== null && item.purchase_cost !== undefined
                            ? formatMoney(item.purchase_cost, itemCurr)
                            : "—"}
                        </td>
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenAssetLogs(item)}
                              className="px-2.5 py-1 rounded border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50"
                            >
                              Logs
                            </button>
                            {canWriteAssets && (
                              <button
                                type="button"
                                onClick={() => openEditAssetModal(item)}
                                className="px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50/70 text-emerald-950 text-xs font-medium hover:bg-emerald-100"
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {categoryModalOpen && canWriteAssets && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveCategorySubmit}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">New Asset Category</h3>
              <button
                type="button"
                onClick={() => setCategoryModalOpen(false)}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">Category Name</label>
              <input
                type="text"
                required
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="e.g., Sound & PA System, Musical Instruments, Vehicles"
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={newCategoryDesc}
                onChange={(e) => setNewCategoryDesc(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCategoryModalOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingCategory}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                {submittingCategory ? "Saving..." : "Save Category"}
              </button>
            </div>
          </form>
        </div>
      )}

      {assetModalMode && canWriteAssets && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveAssetSubmit}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-emerald-950">
                {assetModalMode === "edit" ? "Edit Asset" : "Register New Asset"}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setAssetModalMode(null);
                  setEditingAssetId(null);
                }}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Asset Name</label>
                <input
                  type="text"
                  required
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  placeholder="e.g., Yamaha Mixing Console"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>

              {lockedBranchId ? (
                <div>
                  <label className="block text-xs font-medium text-emerald-800">Branch</label>
                  <input
                    type="text"
                    readOnly
                    value={lockedBranchDisplayName}
                    className="mt-1 w-full border border-emerald-200 bg-emerald-50/70 text-emerald-950 rounded-lg px-3 py-2 text-sm cursor-not-allowed"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-emerald-800">Branch</label>
                  <select
                    required
                    disabled={assetModalMode === "edit"}
                    value={assetBranchId}
                    onChange={(e) => {
                      setAssetBranchId(e.target.value);
                      setAssetDepartmentId("");
                      setAssetAssignedMemberId("");
                    }}
                    className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white disabled:bg-emerald-50"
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
                <label className="block text-xs font-medium text-emerald-800">Category</label>
                <select
                  value={assetCategoryId}
                  onChange={(e) => setAssetCategoryId(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">Uncategorized</option>
                  {(assetCategories || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Asset Tag (Optional)
                </label>
                <input
                  type="text"
                  value={assetTag}
                  onChange={(e) => setAssetTag(e.target.value)}
                  placeholder="e.g., VY-SND-001"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Serial Number (Optional)
                </label>
                <input
                  type="text"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Quantity</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={assetQuantity}
                  onChange={(e) => setAssetQuantity(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Department (Optional)
                </label>
                <select
                  value={assetDepartmentId}
                  onChange={(e) => setAssetDepartmentId(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">None / General Branch</option>
                  {branchDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Custodian Member (Optional)
                </label>
                <select
                  value={assetAssignedMemberId}
                  onChange={(e) => setAssetAssignedMemberId(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">Unassigned</option>
                  {branchMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.first_name} {m.last_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Location / Room
                </label>
                <input
                  type="text"
                  value={locationDetail}
                  onChange={(e) => setLocationDetail(e.target.value)}
                  placeholder="e.g., Main Auditorium"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">Condition</label>
                <select
                  value={assetCondition}
                  onChange={(e) => setAssetCondition(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {CONDITION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Status</label>
                <select
                  value={assetStatus}
                  onChange={(e) => setAssetStatus(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">Purchase Date</label>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Purchase Cost ({displayCurrency})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={purchaseCost}
                  onChange={(e) => setPurchaseCost(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Warranty Expiry (Optional)
                </label>
                <input
                  type="date"
                  value={warrantyExpiry}
                  onChange={(e) => setWarrantyExpiry(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-emerald-800">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={assetNotes}
                  onChange={(e) => setAssetNotes(e.target.value)}
                  className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setAssetModalMode(null);
                  setEditingAssetId(null);
                }}
                className="px-3.5 py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingAsset}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                {submittingAsset
                  ? "Saving..."
                  : assetModalMode === "edit"
                  ? "Save Changes"
                  : "Register Asset"}
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedAsset && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 border-b border-emerald-100 pb-3">
              <div>
                <h3 className="font-bold text-base text-emerald-950">{selectedAsset.name}</h3>
                <p className="text-xs text-emerald-700 mt-0.5">
                  {selectedAsset.asset_tag ? `Tag: ${selectedAsset.asset_tag} • ` : ""}
                  Condition: {formatEnumLabel(selectedAsset.condition)} • Status:{" "}
                  {formatEnumLabel(selectedAsset.status)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAsset(null)}
                className="text-xs text-emerald-700 underline"
              >
                Close
              </button>
            </div>

            {canWriteAssets && (
              <form
                onSubmit={handleAddLogSubmit}
                className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3.5 space-y-3"
              >
                <div className="text-xs font-semibold text-emerald-950">
                  Log Maintenance, Transfer, or Status Update
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-emerald-800">Action</label>
                    <select
                      value={logAction}
                      onChange={(e) => setLogAction(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    >
                      {LOG_ACTION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-emerald-800">
                      Condition After
                    </label>
                    <select
                      value={logConditionAfter}
                      onChange={(e) => setLogConditionAfter(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    >
                      {CONDITION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-emerald-800">
                      Status After
                    </label>
                    <select
                      value={logStatusAfter}
                      onChange={(e) => setLogStatusAfter(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-emerald-800">
                      Transfer Dept (Optional)
                    </label>
                    <select
                      value={logToDeptId}
                      onChange={(e) => setLogToDeptId(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    >
                      <option value="">Keep current</option>
                      {(departments || []).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-emerald-800">
                      Transfer Member (Optional)
                    </label>
                    <select
                      value={logToMemberId}
                      onChange={(e) => setLogToMemberId(e.target.value)}
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    >
                      <option value="">Keep current</option>
                      {(members || []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.first_name} {m.last_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-emerald-800">
                      Cost (Optional)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={logCost}
                      onChange={(e) => setLogCost(e.target.value)}
                      placeholder="0.00"
                      className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={logNotes}
                    onChange={(e) => setLogNotes(e.target.value)}
                    placeholder="Notes (e.g., replaced cable, assigned to Media Team)..."
                    className="flex-1 border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                  />
                  <button
                    type="submit"
                    disabled={submittingLog}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50 shrink-0"
                  >
                    {submittingLog ? "Logging..." : "Add Log Entry"}
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2">
              <div className="text-xs font-semibold text-emerald-950">Activity Log</div>
              {loadingLogs ? (
                <div className="text-xs text-emerald-700 py-3">Loading asset logs...</div>
              ) : assetLogs.length === 0 ? (
                <div className="text-xs text-emerald-800/70 py-3">
                  No log entries recorded for this asset yet.
                </div>
              ) : (
                <div className="divide-y divide-emerald-100 border border-emerald-100 rounded-lg">
                  {assetLogs.map((entry) => (
                    <div key={entry.id} className="p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-emerald-950 uppercase">
                          {formatEnumLabel(entry.action)}
                        </span>
                        <span className="text-emerald-700">
                          {entry.logged_at ? new Date(entry.logged_at).toLocaleString() : ""}
                        </span>
                      </div>
                      {(entry.status_after || entry.condition_after) && (
                        <div className="text-emerald-800">
                          {entry.status_after
                            ? `Status: ${formatEnumLabel(entry.status_after)}`
                            : ""}
                          {entry.status_after && entry.condition_after ? " • " : ""}
                          {entry.condition_after
                            ? `Condition: ${formatEnumLabel(entry.condition_after)}`
                            : ""}
                        </div>
                      )}
                      {entry.notes && <div className="text-emerald-900/90">{entry.notes}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}