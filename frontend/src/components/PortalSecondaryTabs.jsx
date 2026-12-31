import React, { useEffect, useMemo, useRef, useState } from "react";
import { formatMoney } from "./FinanceTab";

export const WELLBEING_STATUS_LABELS = {
  needs_support: "Needs Support",
  okay: "Okay",
  urgent: "Urgent",
  unwell_sick: "Unwell / Sick",
  travelled: "Travelled",
  work: "Work / Shift Duty",
  hospitalized: "Hospitalized",
  bereavement: "Bereavement",
  family_emergency: "Family Emergency",
  financial_strain: "Financial Strain",
  relocated: "Relocated / Away",
  other: "Other",
};

const FALLBACK_TIMEZONES = [
  "Africa/Accra",
  "Africa/Lagos",
  "Africa/Nairobi",
  "Africa/Johannesburg",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Singapore",
  "Australia/Sydney",
  "UTC",
];

function getTimezoneOptions(currentValue = "") {
  let zones = [];
  try {
    if (typeof Intl !== "undefined" && typeof Intl.supportedValuesOf === "function") {
      zones = Intl.supportedValuesOf("timeZone");
    }
  } catch {
    zones = [];
  }

  const merged = Array.from(
    new Set([...(Array.isArray(zones) && zones.length > 0 ? zones : FALLBACK_TIMEZONES), "UTC"])
  );

  const trimmed = String(currentValue || "").trim();
  if (trimmed && !merged.includes(trimmed)) {
    merged.unshift(trimmed);
  }

  return merged;
}

function formatBillingDate(value) {
  if (!value) return "—";
  const str = String(value).trim();
  const dateOnlyMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (dateOnlyMatch) return dateOnlyMatch[1];
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return str;
  return parsed.toISOString().slice(0, 10);
}

function sanitizeTelHref(phone) {
  const cleaned = String(phone || "").replace(/[^\d+]/g, "");
  return cleaned ? `tel:${cleaned}` : "";
}

function isSafeImageSrc(url) {
  const trimmed = String(url || "").trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return true;
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function safeJsonStringify(value) {
  if (value === null || value === undefined) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return "[Unserializable value]";
  }
}

function getAnnouncementTime(post) {
  const raw = post?.created_at || post?.updated_at || post?.published_at || 0;
  const ts = new Date(raw).getTime();
  return Number.isNaN(ts) ? 0 : ts;
}

function compareAnnouncementsNewestFirst(a, b) {
  const diff = getAnnouncementTime(b) - getAnnouncementTime(a);
  if (diff !== 0) return diff;
  return String(b?.id || "").localeCompare(String(a?.id || ""));
}

export function MyProfileTab({ myProfile, branchNameById, onPrintMemberPass }) {
  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">My Profile & QR Pass</h2>
          <p className="text-sm text-slate-600">
            Your member profile and scannable QR code for event check-ins.
          </p>
        </div>
        {myProfile && (myProfile.qr_payload || myProfile.qr_token) && (
          <button
            type="button"
            onClick={() => onPrintMemberPass?.(myProfile)}
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 shrink-0"
          >
            Print QR Pass
          </button>
        )}
      </div>

      {!myProfile ? (
        <div className="bg-white rounded-xl border border-slate-200/80 p-6 text-sm text-slate-500 shadow-2xs">
          No member profile is linked to this account yet.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-5 shadow-2xs">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 pb-4 border-b border-slate-100">
            {(myProfile.qr_payload || myProfile.qr_token) && (
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                  myProfile.qr_payload || `VY-MEM:${myProfile.id}:${myProfile.qr_token}`
                )}`}
                alt={`QR pass for ${myProfile.first_name} ${myProfile.last_name}`}
                className="w-40 h-40 rounded-xl border border-slate-200 bg-white p-2 shrink-0"
              />
            )}
            <div className="space-y-2 min-w-0 flex-1">
              <h3 className="text-lg font-bold text-slate-900">
                {myProfile.first_name} {myProfile.last_name}
              </h3>
              <p className="text-xs text-slate-600">
                Branch: {branchNameById?.[String(myProfile.branch_id)] || "Main Branch"} • Status:{" "}
                {myProfile.membership_status || "active"}
              </p>
              <div>
                <span className="text-xs text-slate-500 block">Check-In QR Payload</span>
                <code className="text-xs bg-slate-100 text-slate-900 px-2.5 py-1 rounded inline-block mt-1 break-all">
                  {myProfile.qr_payload ||
                    (myProfile.qr_token ? `VY-MEM:${myProfile.id}:${myProfile.qr_token}` : "—")}
                </code>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-sm">
            <div>
              <span className="text-xs text-slate-500 block">Phone</span>
              <span className="font-medium text-slate-900">{myProfile.phone || "—"}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Email</span>
              <span className="font-medium text-slate-900 break-all">
                {myProfile.email || "—"}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Gender</span>
              <span className="font-medium text-slate-900">{myProfile.gender || "—"}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Date of Birth</span>
              <span className="font-medium text-slate-900">
                {myProfile.date_of_birth || "—"}
              </span>
            </div>
            <div className="sm:col-span-2">
              <span className="text-xs text-slate-500 block">Address</span>
              <span className="font-medium text-slate-900">{myProfile.address || "—"}</span>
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
        <h2 className="text-xl font-bold text-slate-900">My Contributions</h2>
        <p className="text-sm text-slate-600">Your personal giving history and receipts.</p>
      </div>

      {contribMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {contribMsg}
        </div>
      )}

      {/* Mobile Contribution Cards */}
      <div className="md:hidden space-y-2.5">
        {(myContributions || []).length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200/80 p-6 text-center text-sm text-slate-500 shadow-2xs">
            No personal contributions found yet.
          </div>
        ) : (
          myContributions.map((c) => {
            const matchedReceipt =
              c.receipt ||
              (myReceipts || []).find((r) => String(r.contribution_id) === String(c.id));
            const currCode = getBranchCurrency(c.branch_id, c.currency);
            const catLabel = c.category_name || categoryNameById?.[String(c.category_id)] || "—";

            return (
              <div
                key={c.id}
                className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2.5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{catLabel}</div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {c.transaction_date} • <span className="capitalize">{c.payment_method}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-sm text-slate-900">
                      {formatMoney(c.amount, currCode)}
                    </div>
                    <span className="inline-block mt-1 text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 capitalize">
                      {c.status}
                    </span>
                  </div>
                </div>

                {matchedReceipt && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenPrintableReceipt?.(c, matchedReceipt)}
                      className="w-full py-2 px-3 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                    >
                      {matchedReceipt.receipt_number || "View Receipt"}
                    </button>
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
              <th className="py-3 px-4 whitespace-nowrap">Category</th>
              <th className="py-3 px-4 whitespace-nowrap">Method</th>
              <th className="py-3 px-4 whitespace-nowrap">Amount</th>
              <th className="py-3 px-4 whitespace-nowrap">Status</th>
              <th className="py-3 px-4 text-right whitespace-nowrap">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(myContributions || []).length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 px-4 text-center text-slate-500">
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
                  <tr key={c.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {c.transaction_date}
                    </td>
                    <td className="py-3 px-4 text-slate-900 whitespace-nowrap">
                      {c.category_name || categoryNameById?.[String(c.category_id)] || "—"}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {c.payment_method}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {formatMoney(c.amount, currCode)}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{c.status}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {matchedReceipt ? (
                        <button
                          type="button"
                          onClick={() => onOpenPrintableReceipt?.(c, matchedReceipt)}
                          className="px-2.5 py-1 rounded border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50"
                        >
                          {matchedReceipt.receipt_number || "View Receipt"}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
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
  departments = [],
  isBranchScopedUser = false,
  scopedBranchId = "",
  canSwitchBranches = false,
  activeBranchId = "",
  welfareBranchId,
  onChangeWelfareBranchId,
  welfareRecipientType,
  onChangeWelfareRecipientType,
  welfareDepartmentId,
  onChangeWelfareDepartmentId,
  members,
  welfareMemberId,
  onChangeWelfareMemberId,
  wellbeingStatus,
  onChangeWellbeingStatus,
  welfareSummary,
  onChangeWelfareSummary,
  welfareDetails,
  onChangeWelfareDetails,
  onTakeUpWelfareCase,
  onEscalateWelfareCase,
  onLogWelfareFeedback,
  onChangeWelfareStatus,
  onUpdateWelfareCase,
  authToken,
  apiBaseUrl = "",
  onFetchMemberById,
  canManageWelfareCases = true,
  isMemberOnly = false,
  currentUserRole = "",
  ledDepartmentIds = [],
}) {
  const normalizedRole = String(currentUserRole || "").trim().toLowerCase();
  const isGlobalAdmin = ["super_admin", "church_admin", "branch_admin"].includes(normalizedRole);
  const isWelfareStaff = ["welfare_admin", "welfare_officer"].includes(normalizedRole);
  const ledDeptSet = useMemo(
    () => new Set((ledDepartmentIds || []).map((id) => String(id))),
    [ledDepartmentIds]
  );
  const isHodOnly =
    !isGlobalAdmin &&
    !isWelfareStaff &&
    (ledDeptSet.size > 0 || ["hod", "assistant_hod"].includes(normalizedRole));

  const showOfficerCaseControls = Boolean(canManageWelfareCases && !isMemberOnly);

  const [localRecipientType, setLocalRecipientType] = useState("welfare_officer");
  const [localDepartmentId, setLocalDepartmentId] = useState("");
  const effectiveRecipientType =
    welfareRecipientType !== undefined ? welfareRecipientType : localRecipientType;
  const effectiveDepartmentId =
    welfareDepartmentId !== undefined ? welfareDepartmentId : localDepartmentId;

  const handleRecipientTypeChange = (val) => {
    setLocalRecipientType(val);
    onChangeWelfareRecipientType?.(val);
    if (val === "welfare_officer") {
      setLocalDepartmentId("");
      onChangeWelfareDepartmentId?.("");
    }
  };
  const handleDepartmentIdChange = (val) => {
    setLocalDepartmentId(val);
    onChangeWelfareDepartmentId?.(val);
  };

  const [feedbackReportId, setFeedbackReportId] = useState(null);
  const [feedbackInput, setFeedbackInput] = useState("");
  const [feedbackStatusInput, setFeedbackStatusInput] = useState("open");
  const [savingFeedback, setSavingFeedback] = useState(false);

  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [contactModalData, setContactModalData] = useState(null);
  const [contactLoading, setContactLoading] = useState(false);
  const [contactError, setContactError] = useState("");
  const contactRequestIdRef = useRef(0);

  const feedbackReport = useMemo(() => {
    if (!feedbackReportId) return null;
    return (welfareReports || []).find((w) => String(w.id) === String(feedbackReportId)) || null;
  }, [welfareReports, feedbackReportId]);

  useEffect(() => {
    return () => {
      contactRequestIdRef.current += 1;
    };
  }, []);

  const normalizeStatusValue = (raw) => {
    const cleaned = String(raw || "open")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");
    if (
      cleaned === "no_response" ||
      cleaned === "closed" ||
      cleaned === "escalated" ||
      cleaned === "open"
    ) {
      return cleaned;
    }
    return "open";
  };

  const formatStatusLabel = (raw) => {
    const norm = normalizeStatusValue(raw);
    if (norm === "no_response") return "No Response";
    if (norm === "closed") return "Closed";
    if (norm === "escalated") return "Escalated";
    return "Open";
  };

  const formatWellbeingLabel = (raw) => {
    const cleaned = String(raw || "needs_support")
      .trim()
      .toLowerCase()
      .replace(/[\s/-]+/g, "_");
    if (cleaned === "sick" || cleaned === "unwell") return "Unwell / Sick";
    if (cleaned === "traveled") return "Travelled";
    return WELLBEING_STATUS_LABELS[cleaned] || "Needs Support";
  };

  const wellbeingBadgeClasses = (raw) => {
    const cleaned = String(raw || "needs_support")
      .trim()
      .toLowerCase()
      .replace(/[\s/-]+/g, "_");
    if (cleaned === "urgent" || cleaned === "hospitalized" || cleaned === "bereavement") {
      return "bg-rose-50 text-rose-800 border-rose-200";
    }
    if (cleaned === "okay") {
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    }
    if (cleaned === "travelled" || cleaned === "work" || cleaned === "relocated") {
      return "bg-sky-50 text-sky-800 border-sky-200";
    }
    return "bg-amber-50 text-amber-800 border-amber-200";
  };

  const statusBadgeClasses = (norm) => {
    if (norm === "closed") return "bg-slate-100 text-slate-700 border-slate-200";
    if (norm === "no_response") return "bg-amber-50 text-amber-800 border-amber-200";
    if (norm === "escalated") return "bg-indigo-50 text-indigo-800 border-indigo-200";
    return "bg-emerald-50 text-emerald-800 border-emerald-200";
  };

  const formatStageLabel = (w) => {
    const stage = String(w?.stage || "").trim().toLowerCase();
    if (stage === "hod") return "With Dept HOD";
    if (stage === "escalated_welfare") return "Escalated to Welfare";
    if (stage === "church_admin") return "With Church Admin";
    if (stage === "closed") return "Closed";
    if (w?.escalated_from_hod) return "Escalated to Welfare";
    return "With Welfare Officer";
  };

  const branchNameById = useMemo(() => {
    const map = {};
    (branches || []).forEach((b) => {
      map[String(b.id)] = b.name;
    });
    return map;
  }, [branches]);

  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const effectiveBranchFilter = lockedBranchId
    ? lockedBranchId
    : canSwitchBranches && activeBranchId
    ? String(activeBranchId)
    : "";

  const lockedBranchDisplayName = lockedBranchId
    ? branchNameById[lockedBranchId] ||
      (branches || []).find((b) => String(b.id) === lockedBranchId)?.name ||
      lockedBranchId
    : "";

  const filteredDepartments = useMemo(() => {
    const list = Array.isArray(departments) ? departments : [];
    const targetBranch = lockedBranchId || String(welfareBranchId || "");
    if (!targetBranch) return list;
    return list.filter((d) => !d.branch_id || String(d.branch_id) === targetBranch);
  }, [departments, lockedBranchId, welfareBranchId]);

  const memberById = useMemo(() => {
    const map = {};
    (members || []).forEach((m) => {
      map[String(m.id)] = m;
    });
    return map;
  }, [members]);

  const branchScopedReports = useMemo(() => {
    const list = Array.isArray(welfareReports) ? welfareReports : [];
    if (!showOfficerCaseControls) return list;
    if (!effectiveBranchFilter) return list;
    return list.filter((w) => {
      const reportBranch = String(w?.branch_id || "");
      if (reportBranch) {
        return reportBranch === effectiveBranchFilter;
      }
      const linked = w?.member_id ? memberById[String(w.member_id)] : null;
      return linked ? String(linked.branch_id || "") === effectiveBranchFilter : false;
    });
  }, [welfareReports, showOfficerCaseControls, effectiveBranchFilter, memberById]);

  const filteredReports = useMemo(() => {
    if (!showOfficerCaseControls) return branchScopedReports;
    const q = searchQuery.trim().toLowerCase();
    return branchScopedReports.filter((w) => {
      const norm = normalizeStatusValue(w.status);
      if (statusFilter !== "all" && norm !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const linked = w.member_id ? memberById[String(w.member_id)] : null;
      const memberFullName = linked
        ? `${linked.first_name || ""} ${linked.last_name || ""}`.trim()
        : w.member_name || "";
      const haystack = [
        w.summary,
        w.details,
        w.hod_notes,
        w.welfare_admin_notes,
        w.department_name,
        w.stage,
        w.wellbeing_status,
        formatWellbeingLabel(w.wellbeing_status),
        memberFullName,
        linked?.phone,
        linked?.email,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [branchScopedReports, showOfficerCaseControls, statusFilter, searchQuery, memberById]);

  const handleOpenContactModal = async (report) => {
    if (!showOfficerCaseControls) return;
    const requestId = ++contactRequestIdRef.current;
    setContactError("");
    const fallbackName = report?.member_name || "Member";

    if (!report?.member_id) {
      setContactLoading(false);
      setContactModalData({
        fullName: fallbackName,
        memberId: null,
        branchName: branchNameById[String(report?.branch_id)] || "—",
        departmentName: report?.department_name || "—",
        phone: "",
        email: "",
        address: "",
        membershipStatus: "",
        unlinked: true,
      });
      return;
    }

    const cached = memberById[String(report.member_id)];
    setContactModalData({
      fullName: cached
        ? `${cached.first_name || ""} ${cached.last_name || ""}`.trim() || fallbackName
        : fallbackName,
      memberId: report.member_id,
      branchName: branchNameById[String(cached?.branch_id || report.branch_id)] || "—",
      departmentName: report?.department_name || "—",
      phone: cached?.phone || "",
      email: cached?.email || "",
      address: cached?.address || "",
      membershipStatus: cached?.membership_status || "",
      unlinked: false,
    });

    if (cached && (cached.phone || cached.email || cached.address)) {
      setContactLoading(false);
      return;
    }

    setContactLoading(true);
    try {
      let fetched = null;
      if (typeof onFetchMemberById === "function") {
        fetched = await onFetchMemberById(report.member_id);
      } else if (authToken) {
        const base = String(apiBaseUrl || "").replace(/\/$/, "");
        const res = await fetch(`${base}/api/members/${report.member_id}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (requestId !== contactRequestIdRef.current) return;
        if (res.ok) {
          fetched = await res.json();
        } else if (res.status === 404) {
          setContactError("Member record not found.");
        } else if (res.status === 401 || res.status === 403) {
          setContactError("You do not have permission to view this member's contact details.");
        } else {
          setContactError(`Could not load contact details (HTTP ${res.status}).`);
        }
      }

      if (requestId !== contactRequestIdRef.current) return;

      if (fetched) {
        setContactModalData((prev) => ({
          ...(prev || {}),
          fullName:
            `${fetched.first_name || ""} ${fetched.last_name || ""}`.trim() ||
            prev?.fullName ||
            fallbackName,
          memberId: fetched.id || report.member_id,
          branchName:
            branchNameById[String(fetched.branch_id || report.branch_id)] ||
            prev?.branchName ||
            "—",
          departmentName: report?.department_name || prev?.departmentName || "—",
          phone: fetched.phone || "",
          email: fetched.email || "",
          address: fetched.address || "",
          membershipStatus: fetched.membership_status || "",
          unlinked: false,
        }));
      }
    } catch {
      if (requestId !== contactRequestIdRef.current) return;
      setContactError("Could not load full contact details right now.");
    } finally {
      if (requestId === contactRequestIdRef.current) {
        setContactLoading(false);
      }
    }
  };

  const closeContactModal = () => {
    contactRequestIdRef.current += 1;
    setContactModalData(null);
    setContactError("");
    setContactLoading(false);
  };

  const openFeedbackModal = (report) => {
    if (!showOfficerCaseControls) return;
    setFeedbackReportId(report?.id ?? null);
    setFeedbackInput("");
    setFeedbackStatusInput(normalizeStatusValue(report?.status));
  };

  const closeFeedbackModal = () => {
    setFeedbackReportId(null);
    setFeedbackInput("");
    setSavingFeedback(false);
  };

  const handleTakeUpClick = async (report) => {
    if (!showOfficerCaseControls) return;
    if (typeof onTakeUpWelfareCase === "function") {
      await onTakeUpWelfareCase(report);
    } else if (typeof onUpdateWelfareCase === "function") {
      await onUpdateWelfareCase(report.id, { take_up: true, status: "open" });
    }
  };

  const handleEscalateClick = async (report) => {
    if (!showOfficerCaseControls) return;
    if (typeof onEscalateWelfareCase === "function") {
      await onEscalateWelfareCase(report);
    } else if (typeof onUpdateWelfareCase === "function") {
      await onUpdateWelfareCase(report.id, { escalate_to_welfare: true, status: "escalated" });
    }
  };

  const handleStatusChangeClick = async (report, nextStatus) => {
    if (!showOfficerCaseControls) return;
    const normalized = normalizeStatusValue(nextStatus);
    if (typeof onChangeWelfareStatus === "function") {
      await onChangeWelfareStatus(report, normalized);
    } else if (typeof onUpdateWelfareCase === "function") {
      await onUpdateWelfareCase(report.id, { status: normalized });
    }
  };

  const handleSubmitFeedback = async (e) => {
    e.preventDefault();
    if (!showOfficerCaseControls || !feedbackReport || savingFeedback) return;
    setSavingFeedback(true);
    try {
      const trimmed = feedbackInput.trim();
      const normalized = normalizeStatusValue(feedbackStatusInput);
      if (typeof onLogWelfareFeedback === "function") {
        await onLogWelfareFeedback(feedbackReport, trimmed, normalized);
      } else if (typeof onUpdateWelfareCase === "function") {
        await onUpdateWelfareCase(feedbackReport.id, {
          take_up: true,
          feedback: trimmed || undefined,
          status: normalized,
        });
      }
      closeFeedbackModal();
    } finally {
      setSavingFeedback(false);
    }
  };

  const handleCreateSubmit = (e) => {
    if (effectiveRecipientType === "hod" && !effectiveDepartmentId) {
      e.preventDefault();
      return;
    }
    const normalizedRecipient =
      effectiveRecipientType === "hod" ? "hod" : "welfare_officer";
    onCreateWelfareReport?.(e, {
      recipient_type: normalizedRecipient,
      department_id: normalizedRecipient === "hod" ? effectiveDepartmentId : null,
    });
  };

  const telHref = sanitizeTelHref(contactModalData?.phone);

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {showOfficerCaseControls ? "Welfare & Care" : "My Welfare Reports"}
          </h2>
          <p className="text-sm text-slate-600">
            {showOfficerCaseControls
              ? "Manage welfare cases by stage, escalate HOD reports to Welfare, view contact info, and log follow-up notes."
              : "Submit a wellbeing report to your Department HOD or Welfare Officer and track updates."}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenWelfareModal}
          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 shrink-0"
        >
          New Welfare Report
        </button>
      </div>

      {welfareMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {welfareMsg}
        </div>
      )}

      {showOfficerCaseControls && (
        <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "all", label: "All" },
              { key: "open", label: "Open" },
              { key: "escalated", label: "Escalated" },
              { key: "no_response", label: "No Response" },
              { key: "closed", label: "Closed" },
            ].map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-xs font-medium transition ${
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
            placeholder="Search member, status, summary, phone, or department..."
            className="w-full sm:w-72 border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white text-slate-900"
          />
        </div>
      )}

      <div className="space-y-3">
        {filteredReports.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200/80 p-8 text-center text-sm text-slate-500 shadow-2xs">
            {showOfficerCaseControls
              ? branchScopedReports.length === 0
                ? "No welfare reports recorded yet."
                : "No welfare cases match your current filter."
              : "You have not submitted any welfare reports yet."}
          </div>
        ) : (
          filteredReports.map((w) => {
            const currentStatus = normalizeStatusValue(w.status);
            const stageLower = String(w.stage || "").toLowerCase();
            const isHodStage = stageLower === "hod";
            const isEscalatedFromHod =
              Boolean(w.escalated_from_hod) || stageLower === "escalated_welfare";
            const isTakenUp = stageLower === "welfare_officer" || stageLower === "escalated_welfare";

            const isReportDeptLed = w.department_id && ledDeptSet.has(String(w.department_id));
            const isReadOnlyHodTracking =
              !isGlobalAdmin && !isWelfareStaff && isHodOnly && isReportDeptLed && isEscalatedFromHod;
            const canEscalateThisReport =
              isGlobalAdmin || (isHodOnly && isReportDeptLed && isHodStage);

            const linkedMember = w.member_id ? memberById[String(w.member_id)] : null;
            const displayMemberName = linkedMember
              ? `${linkedMember.first_name || ""} ${linkedMember.last_name || ""}`.trim()
              : w.member_name || "Unlinked Member";

            return (
              <div
                key={w.id}
                className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3.5 shadow-2xs"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-base font-semibold text-slate-900 leading-snug">
                      {w.summary}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                      {showOfficerCaseControls ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenContactModal(w)}
                            className="font-medium text-emerald-700 hover:text-emerald-900 underline underline-offset-2"
                          >
                            {displayMemberName}
                          </button>
                          {linkedMember?.phone && (
                            <span className="text-slate-500">• {linkedMember.phone}</span>
                          )}
                        </>
                      ) : (
                        <span className="font-medium text-slate-900">{displayMemberName}</span>
                      )}
                      {w.department_name && <span>• {w.department_name}</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[11px] font-medium px-2.5 py-1 rounded-full border ${wellbeingBadgeClasses(
                        w.wellbeing_status
                      )}`}
                    >
                      {formatWellbeingLabel(w.wellbeing_status)}
                    </span>
                    <span className="text-[11px] font-mono uppercase px-2.5 py-1 rounded-full bg-slate-100 text-slate-800 border border-slate-200">
                      {formatStageLabel(w)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${statusBadgeClasses(
                        currentStatus
                      )}`}
                    >
                      {formatStatusLabel(currentStatus)}
                    </span>
                  </div>
                </div>

                {isReadOnlyHodTracking && (
                  <div className="rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-2 text-xs text-indigo-900">
                    Escalated to Welfare Officer — read-only status tracking for Department HOD.
                  </div>
                )}

                {(w.details || w.hod_notes || w.welfare_admin_notes) && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 pt-1">
                    {w.details && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs text-slate-800">
                        <span className="font-semibold text-slate-900 block mb-0.5">Details</span>
                        {w.details}
                      </div>
                    )}
                    {w.hod_notes && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs text-slate-700 whitespace-pre-line">
                        <span className="font-semibold text-slate-900 block mb-0.5">
                          HOD Notes
                        </span>
                        {w.hod_notes}
                      </div>
                    )}
                    {w.welfare_admin_notes && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs text-slate-700 whitespace-pre-line lg:col-span-2">
                        <span className="font-semibold text-slate-900 block mb-0.5">
                          Welfare Follow-Up / Feedback Log
                        </span>
                        {w.welfare_admin_notes}
                      </div>
                    )}
                  </div>
                )}

                {showOfficerCaseControls && (
                  <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenContactModal(w)}
                      className="w-full sm:w-auto px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                    >
                      View Contact
                    </button>

                    {isReadOnlyHodTracking ? (
                      <span className="text-xs text-slate-500 italic">
                        Read-only tracking (Welfare owns actions)
                      </span>
                    ) : (
                      <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
                        {canEscalateThisReport && (
                          <button
                            type="button"
                            onClick={() => handleEscalateClick(w)}
                            className="w-full sm:w-auto px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-800 text-xs font-medium hover:bg-indigo-100"
                          >
                            Escalate to Welfare
                          </button>
                        )}

                        {!isHodOnly && (
                          <button
                            type="button"
                            onClick={() => handleTakeUpClick(w)}
                            className={`w-full sm:w-auto px-3 py-1.5 rounded-lg border text-xs font-medium ${
                              isTakenUp
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/60"
                                : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50"
                            }`}
                          >
                            {isTakenUp ? "Case Taken Up" : "Take Up Case"}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openFeedbackModal(w)}
                          className="w-full sm:w-auto px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                        >
                          Log Feedback
                        </button>

                        <select
                          aria-label={`Status for ${w.summary}`}
                          value={currentStatus}
                          onChange={(e) => handleStatusChangeClick(w, e.target.value)}
                          className="w-full sm:w-auto border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-900 font-medium"
                        >
                          <option value="open">Open</option>
                          <option value="escalated">Escalated</option>
                          <option value="no_response">No Response</option>
                          <option value="closed">Closed</option>
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Contact Modal, Feedback Modal, and Submit Welfare Report Modal */}
      {showOfficerCaseControls && contactModalData && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-4 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-base text-slate-900">
                  {contactModalData.fullName}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {contactModalData.departmentName} • {contactModalData.branchName}
                </p>
              </div>
              <button
                type="button"
                onClick={closeContactModal}
                className="text-xs text-slate-600 underline"
              >
                Close
              </button>
            </div>

            {contactLoading && (
              <div className="text-xs text-slate-600">Loading member contact details...</div>
            )}

            {contactError && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                {contactError}
              </div>
            )}

            {contactModalData.unlinked ? (
              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3.5 text-xs text-slate-700">
                This report is not linked to a member profile with stored contact info.
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] text-slate-500 block">Phone</span>
                    <span className="font-medium text-slate-900">
                      {contactModalData.phone || "Not provided"}
                    </span>
                  </div>
                  {telHref && (
                    <a
                      href={telHref}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 shrink-0"
                    >
                      Call
                    </a>
                  )}
                </div>

                <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] text-slate-500 block">Email</span>
                    <span className="font-medium text-slate-900 break-all">
                      {contactModalData.email || "Not provided"}
                    </span>
                  </div>
                  {contactModalData.email && (
                    <a
                      href={`mailto:${contactModalData.email}`}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 shrink-0"
                    >
                      Email
                    </a>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-200/80 p-3">
                    <span className="text-slate-500 block">Membership Status</span>
                    <span className="font-medium text-slate-900 capitalize mt-0.5 block">
                      {contactModalData.membershipStatus || "—"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-slate-200/80 p-3">
                    <span className="text-slate-500 block">Address</span>
                    <span className="font-medium text-slate-900 mt-0.5 block">
                      {contactModalData.address || "Not provided"}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={closeContactModal}
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {showOfficerCaseControls && feedbackReport && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSubmitFeedback}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-lg w-full p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-base text-slate-900">
                  Log Member Feedback & Case Status
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">{feedbackReport.summary}</p>
              </div>
              <button
                type="button"
                onClick={closeFeedbackModal}
                className="text-xs text-slate-600 underline"
              >
                Cancel
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Report Status</label>
              <select
                value={feedbackStatusInput}
                onChange={(e) => setFeedbackStatusInput(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="open">Open</option>
                <option value="escalated">Escalated</option>
                <option value="no_response">No Response</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Member Feedback / Follow-Up Notes
              </label>
              <textarea
                rows={3}
                value={feedbackInput}
                onChange={(e) => setFeedbackInput(e.target.value)}
                placeholder="Record what the member shared or follow-up details..."
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={closeFeedbackModal}
                disabled={savingFeedback}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingFeedback}
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                {savingFeedback ? "Saving..." : "Save Feedback"}
              </button>
            </div>
          </form>
        </div>
      )}

      {welfareModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleCreateSubmit}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">Submit Welfare Report</h3>
              <button
                type="button"
                onClick={onCloseWelfareModal}
                className="text-xs text-slate-600 underline"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Send Report To</label>
                <select
                  value={effectiveRecipientType}
                  onChange={(e) => handleRecipientTypeChange(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="welfare_officer">Welfare Officer (HOD cannot view)</option>
                  <option value="hod">Department HOD (Welfare hidden unless escalated)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Department {effectiveRecipientType === "hod" ? "(Required)" : "(Optional)"}
                </label>
                <select
                  required={effectiveRecipientType === "hod"}
                  value={effectiveDepartmentId}
                  onChange={(e) => handleDepartmentIdChange(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">
                    {effectiveRecipientType === "hod"
                      ? "Select department..."
                      : "No department"}
                  </option>
                  {filteredDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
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
                    value={welfareBranchId}
                    onChange={(e) => onChangeWelfareBranchId(e.target.value)}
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
                <label className="block text-xs font-medium text-slate-700">
                  Member (Optional)
                </label>
                <select
                  value={welfareMemberId}
                  onChange={(e) => onChangeWelfareMemberId(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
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
                <label className="block text-xs font-medium text-slate-700">
                  Wellbeing Status
                </label>
                <select
                  value={wellbeingStatus}
                  onChange={(e) => onChangeWellbeingStatus(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="needs_support">Needs Support</option>
                  <option value="okay">Okay</option>
                  <option value="urgent">Urgent</option>
                  <option value="unwell_sick">Unwell / Sick</option>
                  <option value="travelled">Travelled</option>
                  <option value="work">Work / Shift Duty</option>
                  <option value="hospitalized">Hospitalized</option>
                  <option value="bereavement">Bereavement</option>
                  <option value="family_emergency">Family Emergency</option>
                  <option value="financial_strain">Financial Strain</option>
                  <option value="relocated">Relocated / Away</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Summary</label>
              <input
                type="text"
                required
                value={welfareSummary}
                onChange={(e) => onChangeWelfareSummary(e.target.value)}
                placeholder="Brief summary of welfare need or update"
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Details (Optional)
              </label>
              <textarea
                rows={2}
                value={welfareDetails}
                onChange={(e) => onChangeWelfareDetails(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={onCloseWelfareModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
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
  newBranchTimezone,
  onChangeNewBranchTimezone,
  newBranchIsMain,
  onChangeNewBranchIsMain,
  onCreateBranch,
  editingBranchId,
  onStartEditBranch,
  onStartEditBranchCurrency,
  onStartEditBranchSettings,
  onCancelEditBranch,
  onCancelEditBranchCurrency,
  editBranchName,
  onChangeEditBranchName,
  editBranchAddress,
  onChangeEditBranchAddress,
  editBranchPhone,
  onChangeEditBranchPhone,
  editBranchCurrency,
  onChangeEditBranchCurrency,
  editBranchTimezone,
  onChangeEditBranchTimezone,
  editBranchIsMain,
  onChangeEditBranchIsMain,
  editBranchStatus,
  onChangeEditBranchStatus,
  onUpdateBranchCurrency,
  onUpdateBranchSettings,
}) {
  const [localNewBranchTz, setLocalNewBranchTz] = useState("");
  const [localEditingId, setLocalEditingId] = useState("");
  const [localEditName, setLocalEditName] = useState("");
  const [localEditAddress, setLocalEditAddress] = useState("");
  const [localEditPhone, setLocalEditPhone] = useState("");
  const [localEditCurrency, setLocalEditCurrency] = useState("GHS");
  const [localEditTimezone, setLocalEditTimezone] = useState("");
  const [localEditIsMain, setLocalEditIsMain] = useState(false);
  const [localEditStatus, setLocalEditStatus] = useState("active");
  const [savingBranchEdit, setSavingBranchEdit] = useState(false);

  const effectiveNewTz = newBranchTimezone !== undefined ? newBranchTimezone : localNewBranchTz;
  const handleNewTzChange = (val) => {
    setLocalNewBranchTz(val);
    onChangeNewBranchTimezone?.(val);
  };

  const activeEditId = editingBranchId !== undefined ? editingBranchId : localEditingId;
  const effectiveEditName = editBranchName !== undefined ? editBranchName : localEditName;
  const effectiveEditAddress = editBranchAddress !== undefined ? editBranchAddress : localEditAddress;
  const effectiveEditPhone = editBranchPhone !== undefined ? editBranchPhone : localEditPhone;
  const effectiveEditCurrency =
    editBranchCurrency !== undefined ? editBranchCurrency : localEditCurrency;
  const effectiveEditTz = editBranchTimezone !== undefined ? editBranchTimezone : localEditTimezone;
  const effectiveEditIsMain = editBranchIsMain !== undefined ? editBranchIsMain : localEditIsMain;
  const effectiveEditStatus = editBranchStatus !== undefined ? editBranchStatus : localEditStatus;

  const handleEditNameChange = (val) => {
    setLocalEditName(val);
    onChangeEditBranchName?.(val);
  };
  const handleEditAddressChange = (val) => {
    setLocalEditAddress(val);
    onChangeEditBranchAddress?.(val);
  };
  const handleEditPhoneChange = (val) => {
    setLocalEditPhone(val);
    onChangeEditBranchPhone?.(val);
  };
  const handleEditCurrencyChange = (val) => {
    setLocalEditCurrency(val);
    onChangeEditBranchCurrency?.(val);
  };
  const handleEditTzChange = (val) => {
    setLocalEditTimezone(val);
    onChangeEditBranchTimezone?.(val);
  };
  const handleEditIsMainChange = (val) => {
    setLocalEditIsMain(val);
    onChangeEditBranchIsMain?.(val);
  };
  const handleEditStatusChange = (val) => {
    setLocalEditStatus(val);
    onChangeEditBranchStatus?.(val);
  };

  const handleStartEdit = (branch) => {
    const idStr = String(branch.id);
    const currVal = (branch.currency || churchCurrencyInput || church?.currency || "GHS").toUpperCase();
    const tzVal = branch.timezone || "";
    const statusVal = branch.status || "active";
    const isMainVal = Boolean(branch.is_main);

    setLocalEditingId(idStr);
    setLocalEditName(branch.name || "");
    setLocalEditAddress(branch.address || "");
    setLocalEditPhone(branch.phone || "");
    setLocalEditCurrency(currVal);
    setLocalEditTimezone(tzVal);
    setLocalEditIsMain(isMainVal);
    setLocalEditStatus(statusVal);

    if (typeof onStartEditBranch === "function") {
      onStartEditBranch(branch);
    } else if (typeof onStartEditBranchSettings === "function") {
      onStartEditBranchSettings(idStr, currVal, tzVal);
    } else if (typeof onStartEditBranchCurrency === "function") {
      onStartEditBranchCurrency(idStr, currVal, tzVal);
    }
  };

  const handleCancelEdit = () => {
    setLocalEditingId("");
    setLocalEditName("");
    setLocalEditAddress("");
    setLocalEditPhone("");
    setLocalEditTimezone("");
    setLocalEditIsMain(false);
    setLocalEditStatus("active");
    if (typeof onCancelEditBranch === "function") {
      onCancelEditBranch();
    } else if (typeof onCancelEditBranchCurrency === "function") {
      onCancelEditBranchCurrency();
    }
  };

  const handleSaveBranchEdit = async (e) => {
    e?.preventDefault?.();
    if (savingBranchEdit) return;
    setSavingBranchEdit(true);
    try {
      const payload = {
        name: String(effectiveEditName || "").trim(),
        address: String(effectiveEditAddress || "").trim() || null,
        phone: String(effectiveEditPhone || "").trim() || null,
        currency: String(effectiveEditCurrency || "GHS").trim().toUpperCase(),
        timezone: String(effectiveEditTz || "").trim() || null,
        is_main: Boolean(effectiveEditIsMain),
        status: effectiveEditStatus || "active",
      };
      if (typeof onUpdateBranchSettings === "function") {
        await onUpdateBranchSettings(e, payload);
      } else if (typeof onUpdateBranchCurrency === "function") {
        await onUpdateBranchCurrency(e, payload);
      }
      setLocalEditingId("");
      onCancelEditBranch?.();
      onCancelEditBranchCurrency?.();
    } finally {
      setSavingBranchEdit(false);
    }
  };

  const orgTzOptions = useMemo(
    () => getTimezoneOptions(churchTimezoneInput || "Africa/Accra"),
    [churchTimezoneInput]
  );
  const newBranchTzOptions = useMemo(
    () => getTimezoneOptions(effectiveNewTz || churchTimezoneInput || "Africa/Accra"),
    [effectiveNewTz, churchTimezoneInput]
  );
  const editBranchTzOptions = useMemo(
    () => getTimezoneOptions(effectiveEditTz || churchTimezoneInput || "Africa/Accra"),
    [effectiveEditTz, churchTimezoneInput]
  );

  const planLabel = church?.plan_name || "pilot";
  const statusLabel = church?.is_exempt ? "exempt" : church?.billing_status || "active";
  const cycleLabel = church?.billing_cycle || church?.billing_interval || church?.cycle || "—";
  const cycleStartLabel = formatBillingDate(
    church?.billing_cycle_start || church?.cycle_start || church?.current_period_start
  );
  const cycleEndLabel = formatBillingDate(
    church?.billing_cycle_end || church?.cycle_end || church?.current_period_end
  );

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Branches & Settings</h2>
        <p className="text-sm text-slate-600">
          Manage church branches, currencies, and branch timezones, plus your organization profile.
        </p>
      </div>

      {/* Read-Only Subscription Summary */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-base text-slate-900">Subscription Status</h3>
            <p className="text-xs text-slate-600">
              Read-only overview of your organization plan and billing cycle.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-900 border border-slate-200 capitalize">
              Plan: {planLabel}
            </span>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-900 border border-emerald-200 capitalize">
              Status: {statusLabel}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs">
          <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2">
            <span className="text-slate-500 block">Billing Cycle</span>
            <span className="font-semibold text-sm text-slate-900 capitalize mt-0.5 block">
              {cycleLabel}
            </span>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2">
            <span className="text-slate-500 block">Cycle Start</span>
            <span className="font-semibold text-sm text-slate-900 mt-0.5 block">
              {cycleStartLabel}
            </span>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2">
            <span className="text-slate-500 block">Cycle End</span>
            <span className="font-semibold text-sm text-slate-900 mt-0.5 block">
              {cycleEndLabel}
            </span>
          </div>
        </div>
      </div>

      {branchSettingsMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {branchSettingsMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form
          onSubmit={onSaveChurchSettings}
          className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-2xs"
        >
          <h3 className="font-semibold text-base text-slate-900">Organization Settings</h3>
          <div>
            <label className="block text-xs font-medium text-slate-700">Church Name</label>
            <input
              type="text"
              required
              value={churchNameInput}
              onChange={(e) => onChangeChurchNameInput(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Default Currency
              </label>
              <input
                type="text"
                required
                value={churchCurrencyInput}
                onChange={(e) => onChangeChurchCurrencyInput(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Default Timezone</label>
              <select
                value={churchTimezoneInput || "Africa/Accra"}
                onChange={(e) => onChangeChurchTimezoneInput(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                {orgTzOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Address</label>
            <input
              type="text"
              value={churchAddressInput}
              onChange={(e) => onChangeChurchAddressInput(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Phone</label>
            <input
              type="text"
              value={churchPhoneInput}
              onChange={(e) => onChangeChurchPhoneInput(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
          >
            Save Organization Settings
          </button>
        </form>

        <form
          onSubmit={onCreateBranch}
          className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-2xs"
        >
          <h3 className="font-semibold text-base text-slate-900">Create Branch</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Branch Name</label>
              <input
                type="text"
                required
                value={newBranchName}
                onChange={(e) => onChangeNewBranchName(e.target.value)}
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Currency</label>
              <input
                type="text"
                required
                value={newBranchCurrency}
                onChange={(e) => onChangeNewBranchCurrency(e.target.value)}
                placeholder="GHS, USD, GBP"
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Branch Timezone</label>
            <select
              value={effectiveNewTz}
              onChange={(e) => handleNewTzChange(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
            >
              <option value="">
                Use Organization Default ({churchTimezoneInput || "Africa/Accra"})
              </option>
              {newBranchTzOptions.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Address</label>
            <input
              type="text"
              value={newBranchAddress}
              onChange={(e) => onChangeNewBranchAddress(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Phone</label>
            <input
              type="text"
              value={newBranchPhone}
              onChange={(e) => onChangeNewBranchPhone(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={newBranchIsMain}
              onChange={(e) => onChangeNewBranchIsMain(e.target.checked)}
            />
            <span>Set as main branch</span>
          </label>
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
          >
            Create Branch
          </button>
        </form>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-2xs">
        <h3 className="font-semibold text-base text-slate-900">
          Branches, Currencies & Timezones
        </h3>
        <div className="divide-y divide-slate-100 text-sm">
          {(branches || []).map((b) => {
            const bCurr = (b.currency || churchCurrencyInput || "GHS").toUpperCase();
            const bTz = b.timezone || churchTimezoneInput || "Africa/Accra";
            const isEditingRow = String(activeEditId) === String(b.id);
            return (
              <div key={b.id} className="py-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{b.name}</span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-200">
                        {bCurr}
                      </span>
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 break-all">
                        {bTz}
                      </span>
                      {b.is_main && (
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          Main Branch
                        </span>
                      )}
                      <span
                        className={`text-xs px-2 py-0.5 rounded font-medium ${
                          (b.status || "active") === "inactive"
                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                            : "bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {b.status || "active"}
                      </span>
                    </div>
                    {(b.address || b.phone) && (
                      <div className="text-xs text-slate-500 mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                        {b.address && <span>{b.address}</span>}
                        {b.address && b.phone && <span>•</span>}
                        {b.phone && <span>{b.phone}</span>}
                      </div>
                    )}
                  </div>

                  {!isEditingRow && (
                    <button
                      type="button"
                      onClick={() => handleStartEdit(b)}
                      className="w-full sm:w-auto px-3 py-1.5 sm:py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50 shrink-0"
                    >
                      Edit Branch
                    </button>
                  )}
                </div>

                {isEditingRow && (
                  <form
                    onSubmit={handleSaveBranchEdit}
                    className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Branch Name
                        </label>
                        <input
                          type="text"
                          required
                          value={effectiveEditName}
                          onChange={(e) => handleEditNameChange(e.target.value)}
                          className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Phone</label>
                        <input
                          type="text"
                          value={effectiveEditPhone}
                          onChange={(e) => handleEditPhoneChange(e.target.value)}
                          placeholder="Optional phone"
                          className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Currency
                        </label>
                        <input
                          type="text"
                          required
                          value={effectiveEditCurrency}
                          onChange={(e) => handleEditCurrencyChange(e.target.value)}
                          className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white uppercase"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Address
                        </label>
                        <input
                          type="text"
                          value={effectiveEditAddress}
                          onChange={(e) => handleEditAddressChange(e.target.value)}
                          placeholder="Optional address"
                          className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Timezone
                        </label>
                        <select
                          aria-label={`Timezone for ${b.name}`}
                          value={effectiveEditTz}
                          onChange={(e) => handleEditTzChange(e.target.value)}
                          className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        >
                          <option value="">
                            Org Default ({churchTimezoneInput || "Africa/Accra"})
                          </option>
                          {editBranchTzOptions.map((tz) => (
                            <option key={tz} value={tz}>
                              {tz}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700">Status</label>
                        <select
                          aria-label={`Status for ${b.name}`}
                          value={effectiveEditStatus}
                          onChange={(e) => handleEditStatusChange(e.target.value)}
                          className="mt-1 w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        >
                          <option value="active">active</option>
                          <option value="inactive">inactive</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(effectiveEditIsMain)}
                          onChange={(e) => handleEditIsMainChange(e.target.checked)}
                        />
                        <span>Set as main branch</span>
                      </label>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCancelEdit}
                          disabled={savingBranchEdit}
                          className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingBranchEdit}
                          className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                        >
                          {savingBranchEdit ? "Saving..." : "Save"}
                        </button>
                      </div>
                    </div>
                  </form>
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Reports & Audits</h2>
          <p className="text-sm text-slate-600">
            Run contribution reports by period, download CSV exports, and inspect audit logs.
          </p>
        </div>
        {hasExportsDownload && (
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => onDownloadCsv("/api/exports/contributions.csv", "contributions.csv")}
              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Export Contributions CSV
            </button>
            <button
              type="button"
              onClick={() => onDownloadCsv("/api/exports/audit-logs.csv", "audit-logs.csv")}
              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Export Audit Logs CSV
            </button>
          </div>
        )}
      </div>

      {reportMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {reportMsg}
        </div>
      )}

      {hasReportsView && (
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-slate-900">Contribution Report</h3>
            <select
              value={reportType}
              onChange={(e) => onChangeReportType(e.target.value)}
              className="w-full sm:w-auto border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white"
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
          <pre className="bg-slate-50 border border-slate-200/80 text-slate-800 rounded-lg p-3 text-xs overflow-x-auto">
            {safeJsonStringify(reportResult)}
          </pre>
        </div>
      )}

      {hasAuditView && (
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-slate-900">Audit Logs</h3>
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={auditFilter}
                onChange={(e) => onChangeAuditFilter(e.target.value)}
                placeholder="Filter by action (e.g., member.updated)"
                className="w-full sm:w-auto border border-slate-200 rounded-lg px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={onApplyAuditFilter}
                className="w-full sm:w-auto px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
              >
                Apply
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 text-xs">
            {(auditLogs || []).length === 0 ? (
              <p className="py-4 text-slate-500">No audit log entries found.</p>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3"
                >
                  <div>
                    <span className="font-semibold text-slate-900">{log.action}</span>
                    <span className="text-slate-500 block sm:inline sm:ml-2">
                      {log.table_name || "system"} • {log.created_at}
                    </span>
                  </div>
                  <span className="text-slate-600 break-all sm:truncate sm:max-w-md">
                    {safeJsonStringify(log.new_value)}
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
  scopeFilter,
  onChangeScopeFilter,
  deptNameById,
  isBranchScopedUser = false,
  scopedBranchId = "",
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
  const [localScopeFilter, setLocalScopeFilter] = useState("all");
  const effectiveScope = scopeFilter !== undefined ? scopeFilter : localScopeFilter;
  const handleScopeChange = (val) => {
    setLocalScopeFilter(val);
    onChangeScopeFilter?.(val);
  };

  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const lockedBranchDisplayName = lockedBranchId
    ? (branches || []).find((b) => String(b.id) === lockedBranchId)?.name || lockedBranchId
    : "";

  const handleModalSubmit = (e) => {
    if (lockedBranchId && String(postBranchId || "") !== lockedBranchId) {
      onChangePostBranchId?.(lockedBranchId);
    }
    onSaveAnnouncement?.(e);
  };

  const handleFileSelect = async (e) => {
    try {
      await onFlierFileChange?.(e);
    } finally {
      if (e?.target) {
        e.target.value = "";
      }
    }
  };

  const getDeptLabel = (post) => {
    if (!post?.department_id) return "";
    return (
      post.department_name ||
      deptNameById?.[String(post.department_id)] ||
      "Department"
    );
  };

  const { sortedAllPosts, churchPosts, deptPosts } = useMemo(() => {
    const list = Array.isArray(announcements) ? [...announcements] : [];
    list.sort(compareAnnouncementsNewestFirst);

    const church = [];
    const dept = [];
    for (const post of list) {
      if (post?.department_id) {
        dept.push(post);
      } else {
        church.push(post);
      }
    }
    return { sortedAllPosts: list, churchPosts: church, deptPosts: dept };
  }, [announcements]);

  const renderPostCard = (post) => {
    const isDeptPost = Boolean(post?.department_id);
    const deptLabel = getDeptLabel(post);
    const timestampLabel = post?.created_at || post?.updated_at || post?.published_at;

    return (
      <article
        key={post.id}
        className={`bg-white rounded-xl border p-4 sm:p-5 space-y-4 shadow-2xs ${
          isDeptPost
            ? "border-amber-200/90 border-l-4 border-l-amber-500"
            : "border-slate-200/80"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-block text-xs uppercase font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                {post.category}
              </span>
              {isDeptPost ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                  Dept: {deptLabel}
                </span>
              ) : (
                <span className="inline-block text-xs font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                  Church-Wide
                </span>
              )}
            </div>
            <h3 className="text-lg font-bold mt-1.5 text-slate-900">{post.title}</h3>
            <p className="text-xs text-slate-500">
              Posted by {post.author_name}
              {timestampLabel ? ` • ${formatBillingDate(timestampLabel)}` : ""}
            </p>
          </div>
          {canEditAnnouncements && (
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onStartEditingPost?.(post)}
                className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => onDeleteAnnouncement?.(post)}
                className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100"
              >
                Delete
              </button>
            </div>
          )}
        </div>

        {(post.scripture_reference || post.scripture_text) && (
          <blockquote className="border-l-4 border-emerald-500 bg-slate-50 p-3 rounded-r-lg">
            {post.scripture_reference && (
              <div className="text-xs font-bold text-emerald-800 mb-1">
                {post.scripture_reference}
              </div>
            )}
            {post.scripture_text && (
              <p className="text-sm italic text-slate-900">{post.scripture_text}</p>
            )}
          </blockquote>
        )}

        {isSafeImageSrc(post.flier_url) && (
          <div className="rounded-lg overflow-hidden border border-slate-200/80 bg-slate-50">
            <img
              src={post.flier_url}
              alt={`${post.title} flier`}
              className="max-h-96 w-full object-contain mx-auto"
            />
          </div>
        )}

        <p className="text-sm text-slate-800 whitespace-pre-line">{post.body}</p>

        <div className="pt-2 border-t border-slate-100 flex items-center gap-4">
          <button
            type="button"
            onClick={() => onToggleLike?.(post.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
              post.liked_by_me
                ? "bg-emerald-600 border-emerald-600 text-white"
                : "bg-white border-slate-200 text-slate-800 hover:bg-slate-50"
            }`}
          >
            {post.liked_by_me ? "Liked" : "Like"} ({post.likes_count})
          </button>
          <span className="text-xs text-slate-500">
            {post.comments?.length || 0} comments
          </span>
        </div>

        <div className="space-y-2 pt-2">
          {(post.comments || []).map((c) => (
            <div key={c.id} className="bg-slate-50 rounded-lg px-3 py-2 text-xs">
              <span className="font-semibold text-slate-900">{c.author_name}: </span>
              <span className="text-slate-700">{c.content}</span>
            </div>
          ))}

          <form
            onSubmit={(e) => onAddComment?.(e, post.id)}
            className="flex flex-col sm:flex-row gap-2 pt-1"
          >
            <input
              type="text"
              value={commentDrafts?.[post.id] || ""}
              onChange={(e) => onChangeCommentDraft?.(post.id, e.target.value)}
              placeholder="Write a comment..."
              className="flex-1 border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs"
            />
            <button
              type="submit"
              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 shrink-0"
            >
              Comment
            </button>
          </form>
        </div>
      </article>
    );
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Newsletter & Announcements</h2>
          <p className="text-sm text-slate-600">
            Scriptures, church fliers, and updates sorted newest first. Department posts remain
            scoped to members of that department (and admins).
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <select
            aria-label="Announcement scope"
            value={effectiveScope}
            onChange={(e) => handleScopeChange(e.target.value)}
            className="w-full sm:w-auto border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-sm bg-white"
          >
            <option value="all">All Visible (Latest First)</option>
            <option value="church">Church-Wide</option>
            <option value="department">Department Only</option>
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => onChangeCategoryFilter(e.target.value)}
            className="w-full sm:w-auto border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-sm bg-white"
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
              className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 shrink-0"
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
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleModalSubmit}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-2xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">
                {editingPostId
                  ? "Edit Post / Flier / Scripture"
                  : "Post Scripture, Flier, or Newsletter"}
              </h3>
              <button
                type="button"
                onClick={onClosePostModal}
                className="text-xs text-slate-600 underline"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Post Type</label>
                <select
                  value={postCategory}
                  onChange={(e) => onChangePostCategory(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="announcement">Announcement</option>
                  <option value="newsletter">Newsletter</option>
                  <option value="scripture">Scripture of the Week</option>
                  <option value="flier">Event Flier</option>
                </select>
              </div>
              {lockedBranchId ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Branch Scope
                  </label>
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
                  <label className="block text-xs font-medium text-slate-700">
                    Branch Scope (Optional)
                  </label>
                  <select
                    value={postBranchId}
                    onChange={(e) => onChangePostBranchId(e.target.value)}
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="">All Branches (Church-Wide)</option>
                    {(branches || []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700">Title</label>
                <input
                  type="text"
                  required
                  value={postTitle}
                  onChange={(e) => onChangePostTitle(e.target.value)}
                  placeholder="e.g., Sunday Revival & Weekly Word"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Scripture Reference
                </label>
                <input
                  type="text"
                  value={scriptureRef}
                  onChange={(e) => onChangeScriptureRef(e.target.value)}
                  placeholder="e.g., Psalm 23:1-3"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Flier Image URL or Upload
                </label>
                <div className="mt-1 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                  <input
                    type="text"
                    value={flierUrl}
                    onChange={(e) => onChangeFlierUrl(e.target.value)}
                    placeholder="https://... or upload image"
                    className="flex-1 border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  />
                  {flierUrl && (
                    <button
                      type="button"
                      onClick={() => onChangeFlierUrl?.("")}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50 shrink-0"
                    >
                      Clear
                    </button>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileSelect}
                    className="text-xs w-full sm:w-40"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Scripture Passage (Optional)
              </label>
              <textarea
                rows={2}
                value={scriptureText}
                onChange={(e) => onChangeScriptureText(e.target.value)}
                placeholder="Paste scripture verse text..."
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Message / Newsletter Body
              </label>
              <textarea
                rows={3}
                required
                value={postBody}
                onChange={(e) => onChangePostBody(e.target.value)}
                placeholder="Write announcement or newsletter details..."
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={onClosePostModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                {editingPostId ? "Save Changes" : "Publish Post"}
              </button>
            </div>
          </form>
        </div>
      )}

      {sortedAllPosts.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200/80 p-6 text-sm text-slate-500 shadow-2xs">
          No announcements or newsletter posts yet.
        </div>
      ) : effectiveScope === "all" ? (
        <div className="space-y-4">{sortedAllPosts.map(renderPostCard)}</div>
      ) : effectiveScope === "church" ? (
        churchPosts.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200/80 p-5 text-sm text-slate-500 shadow-2xs">
            No church-wide announcements in this view.
          </div>
        ) : (
          <div className="space-y-4">{churchPosts.map(renderPostCard)}</div>
        )
      ) : deptPosts.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200/80 p-5 text-sm text-slate-500 shadow-2xs">
          No department announcements visible to your account.
        </div>
      ) : (
        <div className="space-y-4">{deptPosts.map(renderPostCard)}</div>
      )}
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
  const safeNewPerms = Array.isArray(newRolePerms) ? newRolePerms : [];
  const safeEditPerms = Array.isArray(editRolePerms) ? editRolePerms : [];

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Roles & Permissions</h2>
        <p className="text-sm text-slate-600">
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
        className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-2xs"
      >
        <h3 className="font-semibold text-base text-slate-900">Assign System Role to User</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700">Select User</label>
            <select
              value={selectedUserId}
              onChange={(e) => onSelectUserToAssign(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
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
            <label className="block text-xs font-medium text-slate-700">Assign Role</label>
            <select
              value={selectedUserRoleId}
              onChange={(e) => onChangeSelectedUserRoleId(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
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
        className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-2xs"
      >
        <h3 className="font-semibold text-base text-slate-900">Create Custom Role</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">Role Name</label>
            <input
              type="text"
              required
              value={newRoleName}
              onChange={(e) => onChangeNewRoleName(e.target.value)}
              placeholder="e.g., media_lead or welfare_officer"
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Description</label>
            <input
              type="text"
              value={newRoleDesc}
              onChange={(e) => onChangeNewRoleDesc(e.target.value)}
              placeholder="What this role is responsible for"
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {(allPermissions || []).map((perm) => (
            <label
              key={perm}
              className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 p-2 rounded border border-slate-200/80 break-all"
            >
              <input
                type="checkbox"
                checked={safeNewPerms.includes(perm)}
                onChange={() => onToggleNewRolePerm?.(perm)}
              />
              <span>{perm}</span>
            </label>
          ))}
        </div>

        <button
          type="submit"
          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
        >
          Create Role
        </button>
      </form>

      <form
        onSubmit={onSaveRolePermissions}
        className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-2xs"
      >
        <h3 className="font-semibold text-base text-slate-900">Configure Role Permissions</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">Select Role</label>
            <select
              value={selectedRoleId}
              onChange={(e) => onSelectRoleToEdit(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
            >
              {(roles || []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} {r.is_system ? "(system)" : "(custom)"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Description</label>
            <input
              type="text"
              value={editRoleDesc}
              onChange={(e) => onChangeEditRoleDesc(e.target.value)}
              className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {(allPermissions || []).map((perm) => (
            <label
              key={perm}
              className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 p-2 rounded border border-slate-200/80 break-all"
            >
              <input
                type="checkbox"
                checked={safeEditPerms.includes(perm)}
                onChange={() => onToggleEditRolePerm?.(perm)}
              />
              <span>{perm}</span>
            </label>
          ))}
        </div>

        <button
          type="submit"
          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
        >
          Save Role Permissions
        </button>
      </form>
    </section>
  );
}