import React, { useMemo, useState } from "react";
import { formatMoney } from "./FinanceTab";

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

export function MyProfileTab({ myProfile, branchNameById, onPrintMemberPass }) {
  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 shrink-0"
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
        <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-5">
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
              <span className="font-medium break-all">{myProfile.email || "—"}</span>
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

      {/* Mobile Contribution Cards */}
      <div className="md:hidden space-y-2.5">
        {(myContributions || []).length === 0 ? (
          <div className="bg-white rounded-xl border border-emerald-100 p-6 text-center text-sm text-emerald-800/70">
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
                className="bg-white rounded-xl border border-emerald-100 p-4 space-y-2.5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm text-emerald-950">{catLabel}</div>
                    <div className="text-xs text-emerald-700 mt-0.5">
                      {c.transaction_date} • <span className="capitalize">{c.payment_method}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-sm text-emerald-950">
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
                      onClick={() => onOpenPrintableReceipt(c, matchedReceipt)}
                      className="w-full py-2 px-3 rounded-lg border border-emerald-200 bg-white text-emerald-950 text-xs font-medium hover:bg-emerald-50"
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
      <div className="hidden md:block bg-white rounded-xl border border-emerald-100 overflow-x-auto">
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
                      {formatMoney(c.amount, currCode)}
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
  isBranchScopedUser = false,
  scopedBranchId = "",
  canSwitchBranches = false,
  activeBranchId = "",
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
  onTakeUpWelfareCase,
  onLogWelfareFeedback,
  onChangeWelfareStatus,
  onUpdateWelfareCase,
  authToken,
  apiBaseUrl = "",
  onFetchMemberById,
  canManageWelfareCases = true,
  isMemberOnly = false,
}) {
  const showOfficerCaseControls = Boolean(canManageWelfareCases && !isMemberOnly);

  const [feedbackReport, setFeedbackReport] = useState(null);
  const [feedbackInput, setFeedbackInput] = useState("");
  const [feedbackStatusInput, setFeedbackStatusInput] = useState("open");

  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [contactModalData, setContactModalData] = useState(null);
  const [contactLoading, setContactLoading] = useState(false);
  const [contactError, setContactError] = useState("");

  const normalizeStatusValue = (raw) => {
    const cleaned = String(raw || "open").trim().toLowerCase().replace(" ", "_");
    if (cleaned === "no_response" || cleaned === "closed" || cleaned === "open") {
      return cleaned;
    }
    return "open";
  };

  const formatStatusLabel = (raw) => {
    const norm = normalizeStatusValue(raw);
    if (norm === "no_response") return "No Response";
    if (norm === "closed") return "Closed";
    return "Open";
  };

  const statusBadgeClasses = (norm) => {
    if (norm === "closed") return "bg-slate-100 text-slate-700 border-slate-200";
    if (norm === "no_response") return "bg-amber-50 text-amber-800 border-amber-200";
    return "bg-emerald-50 text-emerald-800 border-emerald-200";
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
        w.welfare_admin_notes,
        w.department_name,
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
    setContactError("");
    const fallbackName = report?.member_name || "Member";

    if (!report?.member_id) {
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
        if (res.ok) {
          fetched = await res.json();
        } else if (res.status === 404) {
          setContactError("Member record not found.");
        }
      }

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
      setContactError("Could not load full contact details right now.");
    } finally {
      setContactLoading(false);
    }
  };

  const closeContactModal = () => {
    setContactModalData(null);
    setContactError("");
    setContactLoading(false);
  };

  const openFeedbackModal = (report) => {
    if (!showOfficerCaseControls) return;
    setFeedbackReport(report);
    setFeedbackInput("");
    setFeedbackStatusInput(normalizeStatusValue(report?.status));
  };

  const closeFeedbackModal = () => {
    setFeedbackReport(null);
    setFeedbackInput("");
  };

  const handleTakeUpClick = async (report) => {
    if (!showOfficerCaseControls) return;
    if (typeof onTakeUpWelfareCase === "function") {
      await onTakeUpWelfareCase(report);
    } else if (typeof onUpdateWelfareCase === "function") {
      await onUpdateWelfareCase(report.id, { take_up: true, status: "open" });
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
    if (!showOfficerCaseControls || !feedbackReport) return;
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
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">
            {showOfficerCaseControls ? "Welfare & Care" : "My Welfare Reports"}
          </h2>
          <p className="text-sm text-emerald-800/80">
            {showOfficerCaseControls
              ? "Manage welfare cases and truancy follow-ups, view member contact info, and log follow-up notes."
              : "Submit a wellbeing or care report and view updates on your own submissions."}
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
        <div className="bg-white rounded-xl border border-emerald-100 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: "all", label: "All" },
              { key: "open", label: "Open" },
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
                      : "bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100/70"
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
            placeholder="Search member, summary, phone, or department..."
            className="w-full sm:w-72 border border-emerald-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white text-emerald-950"
          />
        </div>
      )}

      <div className="space-y-3">
        {filteredReports.length === 0 ? (
          <div className="bg-white rounded-xl border border-emerald-100 p-8 text-center text-sm text-emerald-800/70">
            {showOfficerCaseControls
              ? branchScopedReports.length === 0
                ? "No welfare reports recorded yet."
                : "No welfare cases match your current filter."
              : "You have not submitted any welfare reports yet."}
          </div>
        ) : (
          filteredReports.map((w) => {
            const currentStatus = normalizeStatusValue(w.status);
            const isTakenUp = String(w.stage || "").toLowerCase() === "welfare_officer";
            const linkedMember = w.member_id ? memberById[String(w.member_id)] : null;
            const displayMemberName = linkedMember
              ? `${linkedMember.first_name || ""} ${linkedMember.last_name || ""}`.trim()
              : w.member_name || "Unlinked Member";

            return (
              <div
                key={w.id}
                className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-2.5">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-base font-semibold text-emerald-950 leading-snug">
                      {w.summary}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-emerald-800/80">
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
                            <span className="text-emerald-700/90">• {linkedMember.phone}</span>
                          )}
                        </>
                      ) : (
                        <span className="font-medium text-emerald-900">{displayMemberName}</span>
                      )}
                      {w.department_name && <span>• {w.department_name}</span>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-mono uppercase px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-900 border border-emerald-200/70">
                      {(w.stage || "welfare_officer").replace(/_/g, " ")}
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

                {(w.details || w.welfare_admin_notes) && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 pt-1">
                    {w.details && (
                      <div className="rounded-lg bg-emerald-50/40 border border-emerald-100/80 px-3 py-2 text-xs text-emerald-950/90">
                        <span className="font-semibold text-emerald-900 block mb-0.5">
                          Details
                        </span>
                        {w.details}
                      </div>
                    )}
                    {w.welfare_admin_notes && (
                      <div className="rounded-lg bg-emerald-50/70 border border-emerald-100 px-3 py-2 text-xs text-emerald-900 whitespace-pre-line">
                        <span className="font-semibold text-emerald-950 block mb-0.5">
                          Follow-Up / Feedback Log
                        </span>
                        {w.welfare_admin_notes}
                      </div>
                    )}
                  </div>
                )}

                {showOfficerCaseControls && (
                  <div className="pt-2.5 border-t border-emerald-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenContactModal(w)}
                      className="w-full sm:w-auto px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50/50 text-emerald-900 text-xs font-medium hover:bg-emerald-100/70"
                    >
                      View Contact
                    </button>

                    <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleTakeUpClick(w)}
                        className={`w-full sm:w-auto px-3 py-1.5 rounded-lg border text-xs font-medium ${
                          isTakenUp
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/60"
                            : "border-emerald-300 bg-white text-emerald-950 hover:bg-emerald-50"
                        }`}
                      >
                        {isTakenUp ? "Case Taken Up" : "Take Up Case"}
                      </button>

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
                        className="w-full sm:w-auto border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-emerald-950 font-medium"
                      >
                        <option value="open">Open</option>
                        <option value="no_response">No Response</option>
                        <option value="closed">Closed</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {showOfficerCaseControls && contactModalData && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-md w-full p-4 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-base text-emerald-950">
                  {contactModalData.fullName}
                </h3>
                <p className="text-xs text-emerald-700 mt-0.5">
                  {contactModalData.departmentName} • {contactModalData.branchName}
                </p>
              </div>
              <button
                type="button"
                onClick={closeContactModal}
                className="text-xs text-emerald-700 underline"
              >
                Close
              </button>
            </div>

            {contactLoading && (
              <div className="text-xs text-emerald-700">Loading member contact details...</div>
            )}

            {contactError && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                {contactError}
              </div>
            )}

            {contactModalData.unlinked ? (
              <div className="rounded-lg bg-emerald-50/50 border border-emerald-100 p-3.5 text-xs text-emerald-900">
                This report is not linked to a member profile with stored contact info.
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="rounded-lg bg-emerald-50/40 border border-emerald-100 p-3 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] text-emerald-700 block">Phone</span>
                    <span className="font-medium text-emerald-950">
                      {contactModalData.phone || "Not provided"}
                    </span>
                  </div>
                  {contactModalData.phone && (
                    <a
                      href={`tel:${contactModalData.phone}`}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 shrink-0"
                    >
                      Call
                    </a>
                  )}
                </div>

                <div className="rounded-lg bg-emerald-50/40 border border-emerald-100 p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] text-emerald-700 block">Email</span>
                    <span className="font-medium text-emerald-950 break-all">
                      {contactModalData.email || "Not provided"}
                    </span>
                  </div>
                  {contactModalData.email && (
                    <a
                      href={`mailto:${contactModalData.email}`}
                      className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-50 shrink-0"
                    >
                      Email
                    </a>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-emerald-100 p-3">
                    <span className="text-emerald-700 block">Membership Status</span>
                    <span className="font-medium text-emerald-950 capitalize mt-0.5 block">
                      {contactModalData.membershipStatus || "—"}
                    </span>
                  </div>
                  <div className="rounded-lg border border-emerald-100 p-3">
                    <span className="text-emerald-700 block">Address</span>
                    <span className="font-medium text-emerald-950 mt-0.5 block">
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
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSubmitFeedback}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-lg w-full p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-base text-emerald-950">
                  Log Member Feedback & Case Status
                </h3>
                <p className="text-xs text-emerald-700 mt-0.5">{feedbackReport.summary}</p>
              </div>
              <button
                type="button"
                onClick={closeFeedbackModal}
                className="text-xs text-emerald-700 underline"
              >
                Cancel
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">Report Status</label>
              <select
                value={feedbackStatusInput}
                onChange={(e) => setFeedbackStatusInput(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
              >
                <option value="open">Open</option>
                <option value="no_response">No Response</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-emerald-800">
                Member Feedback / Follow-Up Notes
              </label>
              <textarea
                rows={3}
                value={feedbackInput}
                onChange={(e) => setFeedbackInput(e.target.value)}
                placeholder="Record what the member shared or follow-up details..."
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={closeFeedbackModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
              >
                Save Feedback
              </button>
            </div>
          </form>
        </div>
      )}

      {welfareModalOpen && (
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={onCreateWelfareReport}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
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
              )}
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
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={onCloseWelfareModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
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

  const effectiveNewTz = newBranchTimezone !== undefined ? newBranchTimezone : localNewBranchTz;
  const handleNewTzChange = (val) => {
    setLocalNewBranchTz(val);
    if (typeof onChangeNewBranchTimezone === "function") {
      onChangeNewBranchTimezone(val);
    }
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
    const payload = {
      name: effectiveEditName.trim(),
      address: effectiveEditAddress.trim() || null,
      phone: effectiveEditPhone.trim() || null,
      currency: (effectiveEditCurrency || "GHS").trim().toUpperCase(),
      timezone: effectiveEditTz.trim() || null,
      is_main: Boolean(effectiveEditIsMain),
      status: effectiveEditStatus || "active",
    };
    if (typeof onUpdateBranchSettings === "function") {
      await onUpdateBranchSettings(e, payload);
    } else if (typeof onUpdateBranchCurrency === "function") {
      await onUpdateBranchCurrency(e, payload);
    }
    setLocalEditingId("");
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

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-emerald-950">Branches, Subscription & Settings</h2>
        <p className="text-sm text-emerald-800/80">
          Manage church branches, currencies, and branch timezones, plus subscription and
          organization profile.
        </p>
      </div>

      {branchSettingsMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
          {branchSettingsMsg}
        </div>
      )}

      <form
        onSubmit={onSaveBillingAndExemption}
        className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-4"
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
          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
        >
          Save Subscription Settings
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form
          onSubmit={onSaveChurchSettings}
          className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3"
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
              <label className="block text-xs font-medium text-emerald-800">Default Timezone</label>
              <select
                value={churchTimezoneInput || "Africa/Accra"}
                onChange={(e) => onChangeChurchTimezoneInput(e.target.value)}
                className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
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
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
          >
            Save Organization Settings
          </button>
        </form>

        <form
          onSubmit={onCreateBranch}
          className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3"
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
            <label className="block text-xs font-medium text-emerald-800">Branch Timezone</label>
            <select
              value={effectiveNewTz}
              onChange={(e) => handleNewTzChange(e.target.value)}
              className="mt-1 w-full border border-emerald-200 rounded-lg px-3 py-2 text-sm bg-white"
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
            className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
          >
            Create Branch
          </button>
        </form>
      </div>

      <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
        <h3 className="font-semibold text-base text-emerald-950">
          Branches, Currencies & Timezones
        </h3>
        <div className="divide-y divide-emerald-100 text-sm">
          {(branches || []).map((b) => {
            const bCurr = (b.currency || churchCurrencyInput || "GHS").toUpperCase();
            const bTz = b.timezone || churchTimezoneInput || "Africa/Accra";
            const isEditingRow = String(activeEditId) === String(b.id);
            return (
              <div key={b.id} className="py-3.5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-emerald-950">{b.name}</span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">
                        {bCurr}
                      </span>
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 break-all">
                        {bTz}
                      </span>
                      {b.is_main && (
                        <span className="text-xs px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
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
                      <div className="text-xs text-emerald-700 mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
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
                      className="w-full sm:w-auto px-3 py-1.5 sm:py-1 rounded-lg border border-emerald-200 text-xs font-medium hover:bg-emerald-50 shrink-0"
                    >
                      Edit Branch
                    </button>
                  )}
                </div>

                {isEditingRow && (
                  <form
                    onSubmit={handleSaveBranchEdit}
                    className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Branch Name
                        </label>
                        <input
                          type="text"
                          required
                          value={effectiveEditName}
                          onChange={(e) => handleEditNameChange(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">Phone</label>
                        <input
                          type="text"
                          value={effectiveEditPhone}
                          onChange={(e) => handleEditPhoneChange(e.target.value)}
                          placeholder="Optional phone"
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Currency
                        </label>
                        <input
                          type="text"
                          required
                          value={effectiveEditCurrency}
                          onChange={(e) => handleEditCurrencyChange(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white uppercase"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Address
                        </label>
                        <input
                          type="text"
                          value={effectiveEditAddress}
                          onChange={(e) => handleEditAddressChange(e.target.value)}
                          placeholder="Optional address"
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-emerald-800">
                          Timezone
                        </label>
                        <select
                          aria-label={`Timezone for ${b.name}`}
                          value={effectiveEditTz}
                          onChange={(e) => handleEditTzChange(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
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
                        <label className="block text-xs font-medium text-emerald-800">Status</label>
                        <select
                          aria-label={`Status for ${b.name}`}
                          value={effectiveEditStatus}
                          onChange={(e) => handleEditStatusChange(e.target.value)}
                          className="mt-1 w-full border border-emerald-200 rounded-lg px-2.5 py-1.5 text-xs bg-white"
                        >
                          <option value="active">active</option>
                          <option value="inactive">inactive</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-emerald-900">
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
                          className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg border border-emerald-200 bg-white text-xs"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                        >
                          Save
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Reports & Audits</h2>
          <p className="text-sm text-emerald-800/80">
            Run contribution reports by branch and period, download CSV exports, and inspect audit
            logs.
          </p>
        </div>
        {hasExportsDownload && (
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => onDownloadCsv("/api/exports/contributions.csv", "contributions.csv")}
              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium hover:bg-emerald-50"
            >
              Export Contributions CSV
            </button>
            <button
              type="button"
              onClick={() => onDownloadCsv("/api/exports/audit-logs.csv", "audit-logs.csv")}
              className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium hover:bg-emerald-50"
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
        <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-emerald-950">Contribution Report</h3>
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              {canSwitchDashboardBranches && (
                <select
                  value={reportBranchFilter}
                  onChange={(e) => onChangeReportBranchFilter(e.target.value)}
                  className="w-full sm:w-auto border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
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
                className="w-full sm:w-auto border border-emerald-200 rounded-lg px-3 py-1.5 text-sm bg-white"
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
        <div className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-emerald-950">Audit Logs</h3>
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={auditFilter}
                onChange={(e) => onChangeAuditFilter(e.target.value)}
                placeholder="Filter by action (e.g., member.updated)"
                className="w-full sm:w-auto border border-emerald-200 rounded-lg px-3 py-1.5 text-xs"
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

          <div className="divide-y divide-emerald-50 text-xs">
            {(auditLogs || []).length === 0 ? (
              <p className="py-4 text-emerald-800/70">No audit log entries found.</p>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3"
                >
                  <div>
                    <span className="font-semibold text-emerald-950">{log.action}</span>
                    <span className="text-emerald-700 block sm:inline sm:ml-2">
                      {log.table_name || "system"} • {log.created_at}
                    </span>
                  </div>
                  <span className="text-emerald-800/80 break-all sm:truncate sm:max-w-md">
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
  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const lockedBranchDisplayName = lockedBranchId
    ? (branches || []).find((b) => String(b.id) === lockedBranchId)?.name || lockedBranchId
    : "";

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Newsletter & Announcements</h2>
          <p className="text-sm text-emerald-800/80">
            Scriptures, church fliers, and updates for the congregation. Everyone can like and
            comment.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <select
            value={categoryFilter}
            onChange={(e) => onChangeCategoryFilter(e.target.value)}
            className="w-full sm:w-auto border border-emerald-200 rounded-lg px-3 py-2 sm:py-1.5 text-sm bg-white"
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
        <div className="fixed inset-0 z-50 bg-emerald-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={onSaveAnnouncement}
            className="bg-white rounded-xl border border-emerald-100 shadow-xl max-w-2xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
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
              {lockedBranchId ? (
                <div>
                  <label className="block text-xs font-medium text-emerald-800">
                    Branch Scope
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
              )}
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
                <div className="mt-1 flex flex-col sm:flex-row gap-2">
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
                    className="text-xs w-full sm:w-40"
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

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={onClosePostModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-emerald-200 text-xs font-medium"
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

      <div className="space-y-4">
        {(announcements || []).length === 0 ? (
          <div className="bg-white rounded-xl border border-emerald-100 p-6 text-sm text-emerald-800/70">
            No announcements or newsletter posts yet.
          </div>
        ) : (
          announcements.map((post) => (
            <article
              key={post.id}
              className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <span className="inline-block text-xs uppercase font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800">
                    {post.category}
                  </span>
                  <h3 className="text-lg font-bold mt-1 text-emerald-950">{post.title}</h3>
                  <p className="text-xs text-emerald-700">Posted by {post.author_name}</p>
                </div>
                {canEditAnnouncements && (
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartEditingPost(post)}
                      className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg border border-emerald-200 text-xs font-medium hover:bg-emerald-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAnnouncement(post)}
                      className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100"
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

                <form
                  onSubmit={(e) => onAddComment(e, post.id)}
                  className="flex flex-col sm:flex-row gap-2 pt-1"
                >
                  <input
                    type="text"
                    value={commentDrafts?.[post.id] || ""}
                    onChange={(e) => onChangeCommentDraft(post.id, e.target.value)}
                    placeholder="Write a comment..."
                    className="flex-1 border border-emerald-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs"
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
        className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-4"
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
        className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-4"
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

        <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {(allPermissions || []).map((perm) => (
            <label
              key={perm}
              className="flex items-center gap-2 text-xs bg-emerald-50/50 p-2 rounded border border-emerald-100 break-all"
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
          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
        >
          Create Role
        </button>
      </form>

      <form
        onSubmit={onSaveRolePermissions}
        className="bg-white rounded-xl border border-emerald-100 p-4 sm:p-5 space-y-4"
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

        <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-2">
          {(allPermissions || []).map((perm) => (
            <label
              key={perm}
              className="flex items-center gap-2 text-xs bg-emerald-50/50 p-2 rounded border border-emerald-100 break-all"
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
          className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
        >
          Save Role Permissions
        </button>
      </form>
    </section>
  );
}