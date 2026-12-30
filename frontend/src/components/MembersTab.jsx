import React, { useMemo, useState } from "react";

const COUNTRY_CODE_OPTIONS = [
  // Primary / Regional
  { code: "+233", label: "GH (+233)" },
  { code: "+234", label: "NG (+234)" },
  { code: "+254", label: "KE (+254)" },
  { code: "+27", label: "ZA (+27)" },
  { code: "+225", label: "CI (+225)" },
  { code: "+228", label: "TG (+228)" },
  { code: "+229", label: "BJ (+229)" },
  { code: "+226", label: "BF (+226)" },
  { code: "+221", label: "SN (+221)" },
  { code: "+237", label: "CM (+237)" },
  { code: "+255", label: "TZ (+255)" },
  { code: "+256", label: "UG (+256)" },
  { code: "+250", label: "RW (+250)" },
  { code: "+231", label: "LR (+231)" },
  { code: "+232", label: "SL (+232)" },
  { code: "+220", label: "GM (+220)" },
  { code: "+20", label: "EG (+20)" },
  { code: "+212", label: "MA (+212)" },
  // Diaspora & International
  { code: "+44", label: "UK (+44)" },
  { code: "+1", label: "US/CA (+1)" },
  { code: "+49", label: "DE (+49)" },
  { code: "+33", label: "FR (+33)" },
  { code: "+39", label: "IT (+39)" },
  { code: "+34", label: "ES (+34)" },
  { code: "+351", label: "PT (+351)" },
  { code: "+31", label: "NL (+31)" },
  { code: "+32", label: "BE (+32)" },
  { code: "+41", label: "CH (+41)" },
  { code: "+353", label: "IE (+353)" },
  { code: "+46", label: "SE (+46)" },
  { code: "+47", label: "NO (+47)" },
  { code: "+45", label: "DK (+45)" },
  { code: "+48", label: "PL (+48)" },
  { code: "+61", label: "AU (+61)" },
  { code: "+64", label: "NZ (+64)" },
  { code: "+971", label: "AE (+971)" },
  { code: "+966", label: "SA (+966)" },
  { code: "+91", label: "IN (+91)" },
  { code: "+86", label: "CN (+86)" },
  { code: "+81", label: "JP (+81)" },
  { code: "+82", label: "KR (+82)" },
  { code: "+55", label: "BR (+55)" },
];

const KNOWN_DIAL_CODES = COUNTRY_CODE_OPTIONS.map((opt) => opt.code.replace(/^\+/, "")).sort(
  (a, b) => b.length - a.length
);

const CSV_HEADER_ALIASES = {
  "country code": "country_code",
  dial_code: "country_code",
  mobile: "phone",
  mobile_number: "phone",
  phone_number: "phone",
  "phone number": "phone",
  "emergency contact phone": "emergency_contact_phone",
  emergency_phone: "emergency_contact_phone",
  "emergency contact country code": "emergency_contact_country_code",
};

function buildCountryCodeOptions(currentCode) {
  const normalized = String(currentCode || "").trim();
  if (!normalized) return COUNTRY_CODE_OPTIONS;
  const exists = COUNTRY_CODE_OPTIONS.some((opt) => opt.code === normalized);
  if (exists) return COUNTRY_CODE_OPTIONS;
  return [{ code: normalized, label: `Other (${normalized})` }, ...COUNTRY_CODE_OPTIONS];
}

function formatMemberFullName(member) {
  if (!member) return "";
  return [member.first_name, member.other_names, member.last_name]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(" ");
}

function formatMemberPhone(countryCode, phone) {
  const num = String(phone || "").trim();
  if (!num) return "—";
  const cc = String(countryCode || "+233").trim();
  return cc ? `${cc} ${num}` : num;
}

function unwrapSpreadsheetCell(raw) {
  let val = String(raw ?? "").trim();
  if (!val) return "";
  if (val.startsWith('="') && val.endsWith('"') && val.length >= 3) {
    val = val.slice(2, -1).trim();
  } else if (val.startsWith("=")) {
    val = val.slice(1).trim().replace(/^"(.*)"$/, "$1");
  }
  if (val.startsWith("'")) {
    val = val.slice(1).trim();
  }
  return val;
}

function canonicalCsvHeader(raw) {
  const cleaned = unwrapSpreadsheetCell(raw).replace(/\s+/g, " ").toLowerCase();
  return CSV_HEADER_ALIASES[cleaned] || cleaned.replace(/ /g, "_");
}

function detectCsvDelimiter(headerLine) {
  const candidates = [",", ";", "\t", "|"];
  let best = ",";
  let maxCount = 0;
  for (const delim of candidates) {
    const count = headerLine.split(delim).length - 1;
    if (count > maxCount) {
      maxCount = count;
      best = delim;
    }
  }
  return best;
}

function normalizeCsvCountryCode(rawCode, fallback = "+233") {
  const cleaned = unwrapSpreadsheetCell(rawCode).replace(/[\s\-()]/g, "");
  if (!cleaned) return fallback;
  if (cleaned.startsWith("+")) {
    const digits = cleaned.slice(1).replace(/\D/g, "");
    return digits ? `+${digits}` : fallback;
  }
  if (cleaned.startsWith("00")) {
    const digits = cleaned.slice(2).replace(/\D/g, "");
    return digits ? `+${digits}` : fallback;
  }
  const digits = cleaned.replace(/\D/g, "");
  return digits ? `+${digits}` : fallback;
}

function normalizeCsvPhonePair(rawCountryCode, rawPhone, defaultCode = "+233") {
  let phone = unwrapSpreadsheetCell(rawPhone);
  const rawCode = unwrapSpreadsheetCell(rawCountryCode);

  if (!phone) {
    return {
      country_code: rawCode ? normalizeCsvCountryCode(rawCode, defaultCode) : defaultCode,
      phone: "",
    };
  }

  if (/^\d+(\.\d+)?e\+\d+$/i.test(phone)) {
    const num = Number(phone);
    if (Number.isFinite(num)) {
      phone = num.toLocaleString("fullwide", { useGrouping: false });
    }
  }

  const compact = phone.replace(/[\s\-()]/g, "");
  let resolvedCode = rawCode ? normalizeCsvCountryCode(rawCode, "") : "";

  if (compact.startsWith("+") || compact.startsWith("00")) {
    const intlDigits = compact.replace(/^(\+|00)/, "").replace(/\D/g, "");
    const matchedCode = KNOWN_DIAL_CODES.find((c) => intlDigits.startsWith(c));
    if (matchedCode) {
      if (!resolvedCode) resolvedCode = `+${matchedCode}`;
      const localPart = intlDigits.slice(matchedCode.length).replace(/^0+/, "");
      return { country_code: resolvedCode || defaultCode, phone: localPart };
    }
    return {
      country_code: resolvedCode || defaultCode,
      phone: intlDigits,
    };
  }

  const digitsOnly = compact.replace(/\D/g, "");
  const effectiveCode = resolvedCode || defaultCode;
  const codeDigits = effectiveCode.replace(/^\+/, "");

  if (
    codeDigits &&
    digitsOnly.startsWith(codeDigits) &&
    digitsOnly.length >= codeDigits.length + 7
  ) {
    const localPart = digitsOnly.slice(codeDigits.length).replace(/^0+/, "");
    return { country_code: effectiveCode, phone: localPart };
  }

  return {
    country_code: effectiveCode,
    phone: digitsOnly.replace(/^0+/, ""),
  };
}

function parseCsvLine(line, delimiter = ",") {
  const cells = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

function serializeCsvLine(cells, delimiter = ",") {
  return cells
    .map((cell) => {
      const str = String(cell ?? "");
      if (
        str.includes('"') ||
        str.includes("\r") ||
        str.includes("\n") ||
        str.includes(delimiter)
      ) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    })
    .join(delimiter);
}

function normalizeMemberImportCsv(csvText) {
  const raw = String(csvText || "");
  if (!raw.trim()) return raw;

  const lines = raw.split(/\r?\n/);
  const headerIdx = lines.findIndex((line) => line.trim().length > 0);
  if (headerIdx === -1) return raw;

  const delimiter = detectCsvDelimiter(lines[headerIdx]);
  const headers = parseCsvLine(lines[headerIdx], delimiter).map(canonicalCsvHeader);

  const phoneIdx = headers.indexOf("phone");
  const codeIdx = headers.indexOf("country_code");
  const emPhoneIdx = headers.indexOf("emergency_contact_phone");
  const emCodeIdx = headers.indexOf("emergency_contact_country_code");

  if (phoneIdx === -1 && codeIdx === -1 && emPhoneIdx === -1 && emCodeIdx === -1) {
    return raw;
  }

  const outLines = [...lines];
  for (let i = headerIdx + 1; i < outLines.length; i += 1) {
    if (!outLines[i].trim()) continue;
    const row = parseCsvLine(outLines[i], delimiter);
    while (row.length < headers.length) row.push("");

    let primaryCountryCode = "+233";
    if (phoneIdx !== -1 || codeIdx !== -1) {
      const normalizedPrimary = normalizeCsvPhonePair(
        codeIdx !== -1 ? row[codeIdx] : "",
        phoneIdx !== -1 ? row[phoneIdx] : "",
        "+233"
      );
      primaryCountryCode = normalizedPrimary.country_code;
      if (codeIdx !== -1) row[codeIdx] = normalizedPrimary.country_code;
      if (phoneIdx !== -1) row[phoneIdx] = normalizedPrimary.phone;
    }

    if (emPhoneIdx !== -1 || emCodeIdx !== -1) {
      const rawEmPhone = emPhoneIdx !== -1 ? unwrapSpreadsheetCell(row[emPhoneIdx]) : "";
      const rawEmCode = emCodeIdx !== -1 ? unwrapSpreadsheetCell(row[emCodeIdx]) : "";
      if (rawEmPhone || rawEmCode) {
        const normalizedEm = normalizeCsvPhonePair(rawEmCode, rawEmPhone, primaryCountryCode);
        if (emCodeIdx !== -1) row[emCodeIdx] = normalizedEm.country_code;
        if (emPhoneIdx !== -1) row[emPhoneIdx] = normalizedEm.phone;
      }
    }

    outLines[i] = serializeCsvLine(row, delimiter);
  }

  return outLines.join("\n");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDateTimeShort(value) {
  if (!value) return "—";
  const str = String(value);
  return str.includes("T") ? str.slice(0, 16).replace("T", " ") : str;
}

function isMemberInactive(member) {
  return String(member?.membership_status || "active").toLowerCase() === "inactive";
}

function resolveMemberInviteMeta(member, users = [], inviteLinks = {}) {
  const id = String(member?.id || "");
  const linkedUser = member?.user_id
    ? (users || []).find((u) => String(u.id) === String(member.user_id))
    : null;

  let status = member?.invite_status;
  if (!status) {
    if (
      member?.invite_accepted_at ||
      member?.password_set === true ||
      (linkedUser && linkedUser.must_change_password === false)
    ) {
      status = "activated";
    } else if (
      member?.invite_expires_at &&
      new Date(member.invite_expires_at).getTime() <= Date.now()
    ) {
      status = "expired";
    } else if (member?.user_id || member?.invited_at || inviteLinks?.[id]) {
      status = "pending";
    } else {
      status = "no_account";
    }
  }

  const passwordSet =
    typeof member?.password_set === "boolean"
      ? member.password_set
      : status === "activated" ||
        (linkedUser ? linkedUser.must_change_password === false : false);

  return {
    status,
    passwordSet,
    invitedAt: member?.invited_at || null,
    expiresAt: member?.invite_expires_at || null,
    acceptedAt: member?.invite_accepted_at || null,
  };
}

const INVITE_STATUS_BADGES = {
  activated: {
    label: "Password Set",
    cls: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  pending: {
    label: "Invite Pending",
    cls: "bg-amber-100 text-amber-800 border-amber-200",
  },
  expired: {
    label: "Invite Expired",
    cls: "bg-rose-100 text-rose-800 border-rose-200",
  },
  no_account: {
    label: "No Account",
    cls: "bg-slate-100 text-slate-700 border-slate-200",
  },
};

export default function MembersTab({
  members,
  branches,
  users,
  familyGroups = [],
  branchNameById,
  organizationName = "The VineYard",
  isBranchScopedUser = false,
  scopedBranchId = "",
  canWriteMembers,
  canViewAllContributions,
  memberSearch,
  onChangeMemberSearch,
  memberBranchFilter,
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
  onBulkPrintMemberPasses,
  onGenerateInviteLink,
  onBulkGenerateInviteLinks,
  onShareBulkInviteLinks,
  onRemoveMemberDepartment,
  onCopyText,
  onCopyMemberSignupLink,
  onDownloadImportTemplate,
  importModalOpen,
  onOpenImportModal,
  onCloseImportModal,
  importCsvText,
  onChangeImportCsvText,
  importCreateInvites,
  onChangeImportCreateInvites,
  importResult,
  onSubmitImportMembers,
  importingMembers = false,
  importedFileName,
  onChangeImportedFileName,
  inactiveTargetMember,
  inactiveReasonInput,
  inactiveError,
  onOpenMarkInactiveModal,
  onChangeInactiveReasonInput,
  onCloseMarkInactiveModal,
  onConfirmMarkInactive,
  onMarkMemberActive,
  reactivatingMemberId = "",
  memberModalMode,
  memberForm,
  onChangeMemberForm,
  onOpenCreateMember,
  onStartEditMember,
  onCloseMemberModal,
  onSaveMember,
  onCreateFamilyGroup,
}) {
  const [activeSubView, setActiveSubView] = useState("directory");
  const [inviteStatusFilter, setInviteStatusFilter] = useState("all");
  const [inviteSearch, setInviteSearch] = useState("");

  const [newFamilyName, setNewFamilyName] = useState("");
  const [creatingFamily, setCreatingFamily] = useState(false);

  const [localImportedFileName, setLocalImportedFileName] = useState("");
  const [localImporting, setLocalImporting] = useState(false);

  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [sendingInviteMemberId, setSendingInviteMemberId] = useState("");
  const [sendingBulkInvites, setSendingBulkInvites] = useState(false);
  const [sharingBulkInvites, setSharingBulkInvites] = useState(false);
  const [bulkInviteFeedback, setBulkInviteFeedback] = useState(null);

  const [removingDeptId, setRemovingDeptId] = useState("");

  const activeImportedFileName =
    importedFileName !== undefined ? importedFileName : localImportedFileName;
  const isImporting = Boolean(importingMembers || localImporting);

  function setImportedFileLabel(name) {
    setLocalImportedFileName(name);
    if (typeof onChangeImportedFileName === "function") {
      onChangeImportedFileName(name);
    }
  }

  async function handleImportFormSubmit(e) {
    if (typeof onSubmitImportMembers !== "function") return;
    const normalizedCsv = normalizeMemberImportCsv(importCsvText);
    if (normalizedCsv !== importCsvText && typeof onChangeImportCsvText === "function") {
      onChangeImportCsvText(normalizedCsv);
    }
    setLocalImporting(true);
    try {
      await onSubmitImportMembers(e, normalizedCsv);
    } finally {
      setLocalImporting(false);
    }
  }

  async function handleSingleInviteClick(member) {
    if (!member || typeof onGenerateInviteLink !== "function" || sendingInviteMemberId) return;
    setSendingInviteMemberId(String(member.id));
    try {
      await onGenerateInviteLink(member);
    } finally {
      setSendingInviteMemberId("");
    }
  }

  const [bulkPrintModalOpen, setBulkPrintModalOpen] = useState(false);
  const [bulkPrintScope, setBulkPrintScope] = useState("all");
  const [cardsPerSheet, setCardsPerSheet] = useState(10);
  const [bulkActiveOnly, setBulkActiveOnly] = useState(true);
  const [bulkPrintNotice, setBulkPrintNotice] = useState("");

  const familyNameById = Object.fromEntries(
    (familyGroups || []).map((fg) => [String(fg.id), fg.family_name])
  );

  const inviteRows = useMemo(() => {
    return (members || []).map((m) => ({
      member: m,
      invite: resolveMemberInviteMeta(m, users, memberInviteLinks),
    }));
  }, [members, users, memberInviteLinks]);

  const inviteCounts = useMemo(() => {
    const counts = {
      all: inviteRows.length,
      activated: 0,
      pending: 0,
      expired: 0,
      no_account: 0,
    };
    for (const row of inviteRows) {
      counts[row.invite.status] = (counts[row.invite.status] || 0) + 1;
    }
    return counts;
  }, [inviteRows]);

  const filteredInviteRows = useMemo(() => {
    const q = inviteSearch.trim().toLowerCase();
    return inviteRows.filter(({ member, invite }) => {
      if (inviteStatusFilter !== "all" && invite.status !== inviteStatusFilter) {
        return false;
      }
      if (!q) return true;
      const fullName = formatMemberFullName(member).toLowerCase();
      const formattedPhone = formatMemberPhone(member.country_code, member.phone).toLowerCase();
      return (
        fullName.includes(q) ||
        String(member.email || "").toLowerCase().includes(q) ||
        String(member.phone || "").toLowerCase().includes(q) ||
        formattedPhone.includes(q)
      );
    });
  }, [inviteRows, inviteStatusFilter, inviteSearch]);

  const visibleMemberIds = useMemo(
    () => (members || []).map((m) => String(m.id)),
    [members]
  );

  const selectedIdSet = useMemo(
    () => new Set(selectedMemberIds.map(String)),
    [selectedMemberIds]
  );

  const selectedMembers = useMemo(
    () => (members || []).filter((m) => selectedIdSet.has(String(m.id))),
    [members, selectedIdSet]
  );

  const selectedVisibleCount = useMemo(
    () => visibleMemberIds.filter((id) => selectedIdSet.has(id)).length,
    [visibleMemberIds, selectedIdSet]
  );

  const allVisibleSelected =
    visibleMemberIds.length > 0 && selectedVisibleCount === visibleMemberIds.length;

  function toggleMemberSelection(memberId) {
    const idStr = String(memberId);
    setSelectedMemberIds((prev) =>
      prev.includes(idStr) ? prev.filter((x) => x !== idStr) : [...prev, idStr]
    );
  }

  function toggleSelectAllVisible() {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleMemberIds);
      setSelectedMemberIds((prev) => prev.filter((id) => !visibleSet.has(String(id))));
    } else {
      setSelectedMemberIds((prev) =>
        Array.from(new Set([...prev.map(String), ...visibleMemberIds]))
      );
    }
  }

  function openBulkPrintModalFor(scope) {
    setBulkPrintNotice("");
    setBulkPrintScope(scope === "selected" && selectedMembers.length > 0 ? "selected" : "all");
    setBulkPrintModalOpen(true);
  }

  async function handleSendBulkInvites() {
    if (selectedMemberIds.length === 0) return;
    setBulkInviteFeedback(null);
    setSendingBulkInvites(true);
    try {
      if (typeof onBulkGenerateInviteLinks === "function") {
        const res = await onBulkGenerateInviteLinks(selectedMemberIds);
        if (res && typeof res === "object") {
          setBulkInviteFeedback({
            type: res.failed_count > 0 && res.sent_count === 0 ? "error" : "success",
            sentCount: Number(res.sent_count || 0),
            failedCount: Number(res.failed_count || 0),
            errors: Array.isArray(res.errors) ? res.errors : [],
          });
        } else {
          setBulkInviteFeedback({
            type: "success",
            sentCount: selectedMemberIds.length,
            failedCount: 0,
            errors: [],
          });
        }
        setSelectedMemberIds([]);
      } else if (typeof onGenerateInviteLink === "function") {
        let sentCount = 0;
        const errors = [];
        for (const idStr of selectedMemberIds) {
          const memberObj = (members || []).find((m) => String(m.id) === idStr);
          if (!memberObj) continue;
          if (isMemberInactive(memberObj)) {
            errors.push({
              member_id: idStr,
              member_name: formatMemberFullName(memberObj),
              reason: "Member is inactive",
            });
            continue;
          }
          try {
            await onGenerateInviteLink(memberObj);
            sentCount += 1;
          } catch (err) {
            errors.push({
              member_id: idStr,
              member_name: formatMemberFullName(memberObj),
              reason: err?.message || "Failed to send invite",
            });
          }
        }
        setBulkInviteFeedback({
          type: errors.length > 0 && sentCount === 0 ? "error" : "success",
          sentCount,
          failedCount: errors.length,
          errors,
        });
        setSelectedMemberIds([]);
      }
    } catch (err) {
      setBulkInviteFeedback({
        type: "error",
        sentCount: 0,
        failedCount: selectedMemberIds.length,
        errors: [{ reason: err?.message || "Could not send bulk invite links." }],
      });
    } finally {
      setSendingBulkInvites(false);
    }
  }

  async function handleShareSelectedInviteLinks() {
    if (selectedMemberIds.length === 0) return;
    setBulkInviteFeedback(null);
    setSharingBulkInvites(true);
    try {
      if (typeof onShareBulkInviteLinks === "function") {
        const res = await onShareBulkInviteLinks(selectedMemberIds);
        if (res && typeof res === "object") {
          setBulkInviteFeedback({
            type: res.failed_count > 0 && res.sent_count === 0 ? "error" : "success",
            sentCount: Number(res.sent_count || selectedMemberIds.length),
            failedCount: Number(res.failed_count || 0),
            errors: Array.isArray(res.errors) ? res.errors : [],
          });
        }
        return;
      }

      const lines = selectedMemberIds.map((idStr) => {
        const m = (members || []).find((item) => String(item.id) === idStr);
        const name = m ? formatMemberFullName(m) || m.full_name || "Member" : idStr;
        const url = memberInviteLinks?.[idStr] || m?.invite_url || "";
        return url ? `${name}: ${url}` : `${name}: (invite pending)`;
      });
      const text = lines.join("\n");
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
          await navigator.share({
            title: `${organizationName} — Member Invite Links`,
            text,
          });
          return;
        } catch (err) {
          if (err?.name === "AbortError") return;
        }
      }
      await onCopyText?.(text, `${selectedMemberIds.length} invite link(s)`);
    } catch (err) {
      setBulkInviteFeedback({
        type: "error",
        sentCount: 0,
        failedCount: selectedMemberIds.length,
        errors: [{ reason: err?.message || "Could not share bulk invite links." }],
      });
    } finally {
      setSharingBulkInvites(false);
    }
  }

  async function handleUnassignDepartment(dept) {
    if (!viewedMember || typeof onRemoveMemberDepartment !== "function") return;
    const deptId = String(dept.department_id || dept.id || "");
    if (!deptId) return;
    setRemovingDeptId(deptId);
    try {
      await onRemoveMemberDepartment(viewedMember, dept);
    } finally {
      setRemovingDeptId("");
    }
  }

  const printPoolMembers = useMemo(() => {
    if (bulkPrintScope === "selected" && selectedMembers.length > 0) {
      return selectedMembers;
    }
    return members || [];
  }, [bulkPrintScope, selectedMembers, members]);

  const printableMembers = useMemo(() => {
    return printPoolMembers.filter((m) => {
      const hasQr = Boolean(m?.qr_payload || m?.qr_token);
      if (!hasQr) return false;
      if (bulkActiveOnly && isMemberInactive(m)) {
        return false;
      }
      return true;
    });
  }, [printPoolMembers, bulkActiveOnly]);

  const anyPrintableMember = useMemo(
    () => (members || []).some((m) => Boolean(m?.qr_payload || m?.qr_token)),
    [members]
  );

  const relatedFamilyMembers = (() => {
    if (!viewedMember) return [];
    if (Array.isArray(viewedMember.family_members) && viewedMember.family_members.length > 0) {
      return viewedMember.family_members;
    }
    if (!viewedMember.family_id) return [];
    return (members || []).filter(
      (m) =>
        String(m.family_id || "") === String(viewedMember.family_id) &&
        String(m.id) !== String(viewedMember.id)
    );
  })();

  const viewedInviteMeta = viewedMember
    ? resolveMemberInviteMeta(viewedMember, users, memberInviteLinks)
    : null;

  const viewedIsInactive = viewedMember ? isMemberInactive(viewedMember) : false;

  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const lockedBranchDisplayName = lockedBranchId
    ? branchNameById?.[lockedBranchId] ||
      (branches || []).find((b) => String(b.id) === lockedBranchId)?.name ||
      lockedBranchId
    : "";

  const memberCountryOptions = useMemo(
    () => buildCountryCodeOptions(memberForm?.country_code),
    [memberForm?.country_code]
  );

  const emergencyCountryOptions = useMemo(
    () =>
      buildCountryCodeOptions(
        memberForm?.emergency_contact_country_code || memberForm?.country_code || "+233"
      ),
    [memberForm?.emergency_contact_country_code, memberForm?.country_code]
  );

  function handleFamilyRoleChange(nextRole) {
    const isDependent = ["child", "dependent"].includes(
      String(nextRole || "").toLowerCase()
    );
    onChangeMemberForm((p) => ({
      ...p,
      family_role: nextRole,
      ...(memberModalMode === "create" && isDependent && !p.user_id
        ? { user_id: "" }
        : {}),
    }));
  }

  async function handleQuickCreateFamilyGroup() {
    if (!newFamilyName.trim() || typeof onCreateFamilyGroup !== "function") return;
    setCreatingFamily(true);
    try {
      const created = await onCreateFamilyGroup({
        branch_id: lockedBranchId || memberForm.branch_id || branches?.[0]?.id || null,
        family_name: newFamilyName.trim(),
      });
      if (created?.id) {
        onChangeMemberForm((p) => ({ ...p, family_id: String(created.id) }));
      }
      setNewFamilyName("");
    } finally {
      setCreatingFamily(false);
    }
  }

  function handleLaunchBulkQrSheet() {
    setBulkPrintNotice("");
    if (printableMembers.length === 0) {
      setBulkPrintNotice("No members with QR codes match the selected filter.");
      return;
    }

    if (typeof onBulkPrintMemberPasses === "function") {
      onBulkPrintMemberPasses(printableMembers, {
        cardsPerSheet: Number(cardsPerSheet) === 8 ? 8 : 10,
        activeOnly: bulkActiveOnly,
      });
      setBulkPrintModalOpen(false);
      return;
    }

    const perPage = Number(cardsPerSheet) === 8 ? 8 : 10;
    const rowGapMm = perPage === 8 ? "7mm" : "2.2mm";
    const orgSafe = escapeHtml(organizationName || "The VineYard");

    const pages = [];
    for (let i = 0; i < printableMembers.length; i += perPage) {
      pages.push(printableMembers.slice(i, i + perPage));
    }

    const sheetsHtml = pages
      .map((pageMembers, pageIdx) => {
        const cardsHtml = pageMembers
          .map((m) => {
            const fullName = formatMemberFullName(m) || "Church Member";
            const qrPayload =
              m.qr_payload || (m.qr_token ? `VY-MEM:${m.id}:${m.qr_token}` : "");
            const branchLabel = branchNameById?.[String(m.branch_id)] || "Main Branch";
            const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&margin=3&data=${encodeURIComponent(
              qrPayload
            )}`;

            return `
              <div class="qr-card">
                <div class="card-header">
                  <div class="card-org">${orgSafe}</div>
                  <div class="card-branch">(${escapeHtml(branchLabel)})</div>
                  <div class="card-name">${escapeHtml(fullName)}</div>
                </div>
                <div class="card-qr-wrap">
                  <img
                    class="card-qr"
                    src="${qrUrl}"
                    alt="QR for ${escapeHtml(fullName)}"
                  />
                </div>
                <div class="card-footer">
                  <div class="card-payload">${escapeHtml(qrPayload)}</div>
                </div>
              </div>
            `;
          })
          .join("");

        return `
          <div class="sheet ${pageIdx < pages.length - 1 ? "sheet-break" : ""}">
            <div class="cards-grid" style="row-gap:${rowGapMm};">
              ${cardsHtml}
            </div>
          </div>
        `;
      })
      .join("");

    const printWin = window.open("", "_blank", "width=960,height=780");
    if (!printWin) {
      setBulkPrintNotice("Pop-up blocked. Please allow pop-ups in your browser to print or save PDF.");
      return;
    }

    printWin.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Bulk Member QR Passes (${printableMembers.length} ID Cards • 85mm × 55mm)</title>
          <style>
            @page { size: A4 portrait; margin: 6mm; }
            *, *::before, *::after { box-sizing: border-box; }
            body {
              margin: 0; padding: 12px;
              font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
              background: #f8fafc; color: #0f172a;
            }
            .toolbar {
              max-width: 198mm; margin: 0 auto 12px; padding: 10px 14px;
              background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px;
              display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 13px;
            }
            .toolbar button {
              background: #059669; color: #ffffff; border: none; border-radius: 8px;
              padding: 8px 14px; font-size: 12px; font-weight: 600; cursor: pointer; flex-shrink: 0;
            }
            .sheet {
              width: 198mm; height: 284mm; margin: 0 auto 16px;
              background: #ffffff; padding: 1.5mm; box-shadow: 0 2px 10px rgba(15, 23, 42, 0.08);
            }
            .sheet-break { page-break-after: always; break-after: page; }
            .cards-grid {
              width: 100%; display: grid; grid-template-columns: repeat(2, 85mm);
              column-gap: 8mm; justify-content: center; align-content: start;
            }
            .qr-card {
              width: 85mm; height: 55mm; padding: 1.8mm 2.5mm;
              border: 0.35mm dashed #94a3b8; border-radius: 2.2mm;
              display: flex; flex-direction: column; align-items: center; justify-content: center;
              gap: 1.4mm; text-align: center; background: #ffffff; overflow: hidden;
              page-break-inside: avoid; break-inside: avoid;
            }
            .card-header { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 0.3mm; flex-shrink: 0; }
            .card-org { font-size: 6.2pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; color: #047857; line-height: 1.1; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .card-branch { font-size: 5.8pt; font-weight: 600; color: #475569; line-height: 1.1; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .card-name { font-size: 8.5pt; font-weight: 700; color: #0f172a; line-height: 1.15; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
            .card-qr-wrap { display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
            .card-qr { width: 26mm; height: 26mm; border: 0.25mm solid #cbd5e1; border-radius: 1.2mm; padding: 0.4mm; background: #ffffff; object-fit: contain; }
            .card-footer { width: 100%; display: flex; flex-direction: column; align-items: center; flex-shrink: 0; }
            .card-payload { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 5.2pt; line-height: 1.15; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #0f172a; background: #f1f5f9; padding: 0.6mm 1.2mm; border-radius: 1mm; }
            @media print {
              body { background: #ffffff; padding: 0; }
              .toolbar { display: none !important; }
              .sheet { width: auto; height: auto; margin: 0; padding: 0; box-shadow: none; }
            }
          </style>
        </head>
        <body>
          <div class="toolbar">
            <div>
              <strong>${printableMembers.length}</strong> landscape ID passes (85mm × 55mm)
              across <strong>${pages.length}</strong> sheet(s). Set print scale to
              <strong>100% (Actual Size)</strong> for exact ID card dimensions.
            </div>
            <button type="button" onclick="window.print()">Print / Save as PDF</button>
          </div>
          ${sheetsHtml}
          <script>
            (function () {
              var imgs = Array.prototype.slice.call(document.images || []);
              if (imgs.length === 0) { window.print(); return; }
              var done = 0; var triggered = false;
              function triggerPrint() {
                if (triggered) return;
                triggered = true;
                setTimeout(function () { window.print(); }, 250);
              }
              imgs.forEach(function (img) {
                if (img.complete) {
                  done++;
                  if (done >= imgs.length) triggerPrint();
                } else {
                  img.addEventListener("load", function () { done++; if (done >= imgs.length) triggerPrint(); });
                  img.addEventListener("error", function () { done++; if (done >= imgs.length) triggerPrint(); });
                }
              });
              setTimeout(triggerPrint, 4500);
            })();
          </script>
        </body>
      </html>
    `);
    printWin.document.close();
    setBulkPrintModalOpen(false);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Members &amp; Directory</h2>
          <p className="text-sm text-slate-600">
            Member directory (A–Z) and portal invite / password-activation tracking.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row flex-wrap gap-2 w-full sm:w-auto">
          {anyPrintableMember && activeSubView === "directory" && (
            <button
              type="button"
              onClick={() => openBulkPrintModalFor(selectedMembers.length > 0 ? "selected" : "all")}
              className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50"
            >
              {selectedMembers.length > 0
                ? `Bulk Print Selected Passes (${selectedMembers.length})`
                : `Bulk Print QR Passes (${(members || []).length})`}
            </button>
          )}
          {canWriteMembers && (
            <>
              <button
                type="button"
                onClick={onDownloadImportTemplate}
                className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50"
              >
                Download CSV Template
              </button>
              <button
                type="button"
                onClick={onOpenImportModal}
                className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-sm font-medium hover:bg-slate-100"
              >
                Import Members (CSV)
              </button>
              <button
                type="button"
                onClick={() => onCopyMemberSignupLink(lockedBranchId || memberBranchFilter)}
                className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50"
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

      {/* Directory vs Invite Status Toggle */}
      <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 gap-1">
        <button
          type="button"
          onClick={() => setActiveSubView("directory")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
            activeSubView === "directory"
              ? "bg-white text-slate-900 shadow-2xs border border-slate-200/80"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Directory ({(members || []).length})
        </button>
        <button
          type="button"
          onClick={() => setActiveSubView("invites")}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
            activeSubView === "invites"
              ? "bg-white text-slate-900 shadow-2xs border border-slate-200/80"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Invite Status ({inviteCounts.pending} pending • {inviteCounts.activated} set)
        </button>
      </div>

      {activeSubView === "directory" && (
        <div className="flex flex-col sm:flex-row flex-wrap gap-2">
          <input
            type="text"
            value={memberSearch}
            onChange={(e) => onChangeMemberSearch(e.target.value)}
            placeholder="Search name, phone, email..."
            className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-sm bg-white"
          />
          <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
            {lockedBranchId && (
              <input
                type="text"
                readOnly
                aria-readonly="true"
                value={lockedBranchDisplayName}
                className="w-full sm:w-auto border border-slate-200 bg-slate-50 text-slate-900 rounded-lg px-3 py-2 sm:py-1.5 text-sm cursor-not-allowed"
              />
            )}
            <select
              value={memberStatusFilter}
              onChange={(e) => onChangeMemberStatusFilter(e.target.value)}
              className="w-full sm:w-auto border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-sm bg-white"
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <button
              type="button"
              onClick={onSearchMembers}
              className="w-full sm:w-auto px-3.5 py-2 sm:py-1.5 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800 shrink-0"
            >
              Search
            </button>
          </div>
        </div>
      )}

      {/* Bulk Selection Action Bar */}
      {canWriteMembers && selectedMemberIds.length > 0 && (
        <div className="p-3.5 rounded-xl bg-emerald-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-2.5 text-sm">
            <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full bg-emerald-600 text-xs font-bold">
              {selectedMemberIds.length} selected
            </span>
            <span className="text-emerald-100 text-xs sm:text-sm">
              Print QR passes, share invite links, or send portal invites to selected members.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={sendingBulkInvites || sharingBulkInvites}
              onClick={() => {
                setSelectedMemberIds([]);
                setBulkInviteFeedback(null);
              }}
              className="px-3 py-1.5 rounded-lg border border-emerald-700 text-emerald-100 text-xs font-medium hover:bg-emerald-900 disabled:opacity-50"
            >
              Clear Selection
            </button>
            <button
              type="button"
              disabled={sendingBulkInvites || sharingBulkInvites}
              onClick={() => openBulkPrintModalFor("selected")}
              className="px-3 py-1.5 rounded-lg border border-emerald-500/60 bg-emerald-900/70 text-emerald-50 text-xs font-semibold hover:bg-emerald-900 disabled:opacity-50"
            >
              Bulk Print Passes ({selectedMemberIds.length})
            </button>
            <button
              type="button"
              disabled={sendingBulkInvites || sharingBulkInvites}
              onClick={handleShareSelectedInviteLinks}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white text-emerald-950 text-xs font-bold hover:bg-emerald-50 disabled:opacity-50"
            >
              {sharingBulkInvites && (
                <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-emerald-950 border-t-transparent animate-spin" />
              )}
              <span>
                {sharingBulkInvites
                  ? "Sharing..."
                  : `Share Invite Links (${selectedMemberIds.length})`}
              </span>
            </button>
            <button
              type="button"
              disabled={sendingBulkInvites || sharingBulkInvites}
              onClick={handleSendBulkInvites}
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-50"
            >
              {sendingBulkInvites && (
                <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-slate-950 border-t-transparent animate-spin" />
              )}
              <span>
                {sendingBulkInvites
                  ? "Sending Invite Links..."
                  : `Send Invite Links (${selectedMemberIds.length})`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Bulk Invite Feedback Banner */}
      {bulkInviteFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
            bulkInviteFeedback.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-900"
              : "bg-emerald-50 border-emerald-200 text-emerald-950"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold">
              Bulk Invite Summary: Sent to {bulkInviteFeedback.sentCount} member(s)
              {bulkInviteFeedback.failedCount > 0
                ? ` • ${bulkInviteFeedback.failedCount} skipped/failed`
                : ""}
            </div>
            <button
              type="button"
              onClick={() => setBulkInviteFeedback(null)}
              className="underline text-xs shrink-0"
            >
              Dismiss
            </button>
          </div>
          {Array.isArray(bulkInviteFeedback.errors) && bulkInviteFeedback.errors.length > 0 && (
            <ul className="list-disc pl-4 text-rose-700 space-y-0.5 max-h-32 overflow-y-auto">
              {bulkInviteFeedback.errors.map((errItem, idx) => (
                <li key={idx}>
                  {errItem.member_name ? `${errItem.member_name}: ` : ""}
                  {errItem.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {memberMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-all">
          {memberMsg}
        </div>
      )}

      {latestCreatedInvite && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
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
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onCopyText(latestCreatedInvite.inviteUrl, "Invite link")}
              className="px-2.5 py-1.5 rounded border border-emerald-300 bg-white text-emerald-900 text-xs font-medium hover:bg-emerald-100"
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

      {/* Invite Status Sub-View */}
      {activeSubView === "invites" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
              <div className="text-xs text-slate-500">Password Set</div>
              <div className="text-xl font-bold text-emerald-700 mt-0.5">
                {inviteCounts.activated}
              </div>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
              <div className="text-xs text-slate-500">Invite Pending</div>
              <div className="text-xl font-bold text-amber-700 mt-0.5">
                {inviteCounts.pending}
              </div>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
              <div className="text-xs text-slate-500">Invite Expired</div>
              <div className="text-xl font-bold text-rose-700 mt-0.5">
                {inviteCounts.expired}
              </div>
            </div>
            <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 shadow-2xs">
              <div className="text-xs text-slate-500">No Account</div>
              <div className="text-xl font-bold text-slate-700 mt-0.5">
                {inviteCounts.no_account}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200/80 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                ["all", `All (${inviteCounts.all})`],
                ["pending", `Pending (${inviteCounts.pending})`],
                ["expired", `Expired (${inviteCounts.expired})`],
                ["activated", `Password Set (${inviteCounts.activated})`],
                ["no_account", `No Account (${inviteCounts.no_account})`],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setInviteStatusFilter(key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border ${
                    inviteStatusFilter === key
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={inviteSearch}
              onChange={(e) => setInviteSearch(e.target.value)}
              placeholder="Filter name, email, phone..."
              className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs w-full sm:w-60 bg-white"
            />
          </div>

          <div className="bg-white border border-slate-200/80 rounded-xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs font-semibold text-slate-700">
                <tr>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Member
                  </th>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Branch
                  </th>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Invite Status
                  </th>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Password Set
                  </th>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Last Activity
                  </th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInviteRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 px-4 text-center text-slate-500">
                      No members match this invite filter.
                    </td>
                  </tr>
                ) : (
                  filteredInviteRows.map(({ member, invite }) => {
                    const idStr = String(member.id);
                    const inactive = isMemberInactive(member);
                    const isSending = sendingInviteMemberId === idStr;
                    const badge =
                      INVITE_STATUS_BADGES[invite.status] || INVITE_STATUS_BADGES.no_account;
                    const fullName = formatMemberFullName(member) || "Member";
                    const link = memberInviteLinks?.[idStr] || member.invite_url || "";
                    const lastActivity =
                      invite.acceptedAt || invite.invitedAt || invite.expiresAt;
                    const displayPhone = member.phone
                      ? formatMemberPhone(member.country_code, member.phone)
                      : "";

                    return (
                      <tr key={idStr} className="hover:bg-slate-50/80">
                        <td className="py-2 px-3.5 border-r border-slate-100">
                          <div className="font-medium text-slate-900">
                            {fullName}
                            {inactive && (
                              <span className="ml-2 inline-block text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                Inactive
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">
                            {member.email || displayPhone || "No contact"}
                          </div>
                        </td>
                        <td className="py-2 px-3.5 border-r border-slate-100 text-slate-600 whitespace-nowrap">
                          {branchNameById?.[String(member.branch_id)] || "—"}
                        </td>
                        <td className="py-2 px-3.5 border-r border-slate-100 whitespace-nowrap">
                          <span
                            className={`inline-block text-xs font-medium px-2 py-0.5 rounded border ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-2 px-3.5 border-r border-slate-100 whitespace-nowrap text-xs font-medium">
                          {invite.passwordSet ? (
                            <span className="text-emerald-700">Yes</span>
                          ) : (
                            <span className="text-slate-500">No</span>
                          )}
                        </td>
                        <td className="py-2 px-3.5 border-r border-slate-100 text-xs text-slate-600 whitespace-nowrap">
                          {formatDateTimeShort(lastActivity)}
                        </td>
                        <td className="py-2 px-3.5 text-right whitespace-nowrap space-x-2">
                          {link && !inactive && (
                            <button
                              type="button"
                              onClick={() => onCopyText?.(link, "Invite link")}
                              className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
                            >
                              Copy Link
                            </button>
                          )}
                          {canWriteMembers && !inactive && invite.status !== "activated" && (
                            <button
                              type="button"
                              disabled={isSending}
                              onClick={() => handleSingleInviteClick(member)}
                              className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
                            >
                              {isSending
                                ? "Sending..."
                                : invite.status === "no_account"
                                ? "Send Invite"
                                : "Resend"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onViewMemberDetails?.(member)}
                            className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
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
        </div>
      ) : (
        <>
          {/* Mobile Card View */}
          <div className="md:hidden space-y-2.5">
            {canWriteMembers && (members || []).length > 0 && (
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs">
                <label className="flex items-center gap-2 font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Select all visible ({members.length})</span>
                </label>
                {selectedMemberIds.length > 0 && (
                  <span className="font-semibold text-emerald-700">
                    {selectedMemberIds.length} selected
                  </span>
                )}
              </div>
            )}

            {(members || []).length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200/80 p-6 text-center text-sm text-slate-500 shadow-2xs">
                No members found.
              </div>
            ) : (
              members.map((m) => {
                const fullName = formatMemberFullName(m);
                const branchLabel = branchNameById[String(m.branch_id)] || "—";
                const isChecked = selectedIdSet.has(String(m.id));
                const inviteMeta = resolveMemberInviteMeta(m, users, memberInviteLinks);
                const badge =
                  INVITE_STATUS_BADGES[inviteMeta.status] || INVITE_STATUS_BADGES.no_account;
                return (
                  <div
                    key={m.id}
                    className={`bg-white rounded-xl border p-3.5 space-y-2.5 shadow-2xs ${
                      isChecked ? "border-emerald-400 bg-emerald-50/20" : "border-slate-200/80"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {canWriteMembers && (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleMemberSelection(m.id)}
                            aria-label={`Select ${fullName}`}
                            className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 truncate">
                            {fullName}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{branchLabel}</div>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded capitalize ${
                            isMemberInactive(m)
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {m.membership_status || "active"}
                        </span>
                        <span
                          className={`inline-block text-[10px] font-medium px-1.5 py-0.5 rounded border ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-1 text-xs text-slate-700 pt-1 border-t border-slate-100">
                      <div>
                        <span className="text-slate-500">Phone: </span>
                        <span className="font-medium">
                          {formatMemberPhone(m.country_code, m.phone)}
                        </span>
                      </div>
                      {m.email && (
                        <div className="truncate">
                          <span className="text-slate-500">Email: </span>
                          <span className="font-medium">{m.email}</span>
                        </div>
                      )}
                      {m.address && (
                        <div className="truncate">
                          <span className="text-slate-500">Address: </span>
                          <span>{m.address}</span>
                        </div>
                      )}
                    </div>

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => onViewMemberDetails(m)}
                        className="w-full py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs font-semibold hover:bg-slate-100"
                      >
                        View Details &amp; Actions
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Sheet-Style One-Line Member Table */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200/80 overflow-x-auto shadow-2xs">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs font-semibold text-slate-700">
                <tr>
                  {canWriteMembers && (
                    <th className="py-2.5 px-3 border-r border-slate-100 w-9 text-center">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        aria-label="Select all visible members"
                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                    </th>
                  )}
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Name
                  </th>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Phone
                  </th>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Email
                  </th>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Branch
                  </th>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Invite
                  </th>
                  <th className="py-2.5 px-3.5 border-r border-slate-100 whitespace-nowrap">
                    Status
                  </th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(members || []).length === 0 ? (
                  <tr>
                    <td
                      colSpan={canWriteMembers ? 8 : 7}
                      className="py-6 px-4 text-center text-slate-500"
                    >
                      No members found.
                    </td>
                  </tr>
                ) : (
                  members.map((m) => {
                    const fullName = formatMemberFullName(m);
                    const isChecked = selectedIdSet.has(String(m.id));
                    const inviteMeta = resolveMemberInviteMeta(m, users, memberInviteLinks);
                    const badge =
                      INVITE_STATUS_BADGES[inviteMeta.status] || INVITE_STATUS_BADGES.no_account;
                    return (
                      <tr
                        key={m.id}
                        className={
                          isChecked
                            ? "bg-emerald-50/50 hover:bg-emerald-50/80"
                            : "hover:bg-slate-50/80"
                        }
                      >
                        {canWriteMembers && (
                          <td className="py-2 px-3 border-r border-slate-100 text-center">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleMemberSelection(m.id)}
                              aria-label={`Select ${fullName}`}
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                          </td>
                        )}
                        <td className="py-2 px-3.5 border-r border-slate-100 font-medium text-slate-900 whitespace-nowrap max-w-[240px] truncate">
                          {fullName}
                        </td>
                        <td className="py-2 px-3.5 border-r border-slate-100 text-slate-600 whitespace-nowrap">
                          {formatMemberPhone(m.country_code, m.phone)}
                        </td>
                        <td className="py-2 px-3.5 border-r border-slate-100 text-slate-600 whitespace-nowrap max-w-[210px] truncate">
                          {m.email || "—"}
                        </td>
                        <td className="py-2 px-3.5 border-r border-slate-100 text-slate-600 whitespace-nowrap">
                          {branchNameById[String(m.branch_id)] || "—"}
                        </td>
                        <td className="py-2 px-3.5 border-r border-slate-100 whitespace-nowrap">
                          <span
                            className={`inline-block text-xs font-medium px-2 py-0.5 rounded border ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-2 px-3.5 border-r border-slate-100 whitespace-nowrap">
                          <span
                            className={`inline-block text-xs font-medium px-2 py-0.5 rounded capitalize ${
                              isMemberInactive(m)
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            {m.membership_status || "active"}
                          </span>
                        </td>
                        <td className="py-2 px-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onViewMemberDetails(m)}
                            className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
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
        </>
      )}

      {/* Bulk Print QR Passes Modal */}
      {bulkPrintModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Bulk Print Member QR Passes (85mm × 55mm ID Size)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Generates landscape ID cards (85mm × 55mm) ready to print at 100% scale or save
                  as PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkPrintModalOpen(false)}
                className="text-xs text-slate-600 underline shrink-0"
              >
                Close
              </button>
            </div>

            {bulkPrintNotice && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                {bulkPrintNotice}
              </div>
            )}

            <div className="space-y-3 text-sm">
              {selectedMembers.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Members to Print
                  </label>
                  <select
                    value={bulkPrintScope}
                    onChange={(e) => setBulkPrintScope(e.target.value)}
                    className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  >
                    <option value="selected">
                      Checked members only ({selectedMembers.length} selected)
                    </option>
                    <option value="all">
                      All filtered directory members ({(members || []).length})
                    </option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Landscape ID Cards Per A4 Sheet
                </label>
                <select
                  value={cardsPerSheet}
                  onChange={(e) => setCardsPerSheet(Number(e.target.value))}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value={10}>
                    10 cards per sheet (2 × 5 — Standard A4 85×55mm packing)
                  </option>
                  <option value={8}>8 cards per sheet (2 × 4 — Extra trim spacing)</option>
                </select>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={bulkActiveOnly}
                  onChange={(e) => setBulkActiveOnly(e.target.checked)}
                />
                <span>Include active members only</span>
              </label>

              <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3 text-xs text-slate-900">
                <strong>{printableMembers.length}</strong> member ID pass(es) (85mm × 55mm) from{" "}
                {bulkPrintScope === "selected" && selectedMembers.length > 0
                  ? "your checkbox selection"
                  : "the current directory filter"}{" "}
                will be packed into{" "}
                <strong>{Math.max(1, Math.ceil(printableMembers.length / cardsPerSheet))}</strong>{" "}
                sheet(s).
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBulkPrintModalOpen(false)}
                className="w-full sm:w-auto px-3.5 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleLaunchBulkQrSheet}
                disabled={printableMembers.length === 0}
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                Generate Print / PDF Sheet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Member Details Modal */}
      {viewedMember && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-2xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {formatMemberFullName(viewedMember)}
                </h3>
                <p className="text-xs text-slate-500">Member Details &amp; Vital Information</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {canViewAllContributions && (
                  <button
                    type="button"
                    onClick={() => onViewMemberContributions(viewedMember)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs font-medium hover:bg-slate-100"
                  >
                    View Contributions
                  </button>
                )}
                {(viewedMember.qr_payload || viewedMember.qr_token) && (
                  <button
                    type="button"
                    onClick={() => onPrintMemberPass(viewedMember)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                  >
                    Print QR Pass
                  </button>
                )}
                {canWriteMembers && !viewedIsInactive && (
                  <button
                    type="button"
                    disabled={sendingInviteMemberId === String(viewedMember.id)}
                    onClick={() => handleSingleInviteClick(viewedMember)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-900 text-xs font-medium hover:bg-slate-100 disabled:opacity-50"
                  >
                    {sendingInviteMemberId === String(viewedMember.id)
                      ? "Sending..."
                      : "Resend Invite Link"}
                  </button>
                )}
                {canWriteMembers &&
                  (viewedIsInactive ? (
                    <button
                      type="button"
                      disabled={String(reactivatingMemberId) === String(viewedMember.id)}
                      onClick={() => onMarkMemberActive?.(viewedMember)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-medium hover:bg-emerald-200 disabled:opacity-50"
                    >
                      {String(reactivatingMemberId) === String(viewedMember.id)
                        ? "Activating..."
                        : "Mark Active"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onOpenMarkInactiveModal(viewedMember)}
                      className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-medium hover:bg-amber-200"
                    >
                      Mark Inactive
                    </button>
                  ))}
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
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-sm pt-3 border-t border-slate-100">
              <div>
                <span className="text-xs text-slate-500 block">Branch</span>
                <span className="font-medium text-slate-900">
                  {branchNameById[String(viewedMember.branch_id)] ||
                    viewedMember.branch_id ||
                    "—"}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Phone</span>
                <span className="font-medium text-slate-900">
                  {formatMemberPhone(viewedMember.country_code, viewedMember.phone)}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Email</span>
                <span className="font-medium text-slate-900 break-all">
                  {viewedMember.email || "—"}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Gender</span>
                <span className="font-medium text-slate-900 capitalize">
                  {viewedMember.gender || "—"}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Date of Birth</span>
                <span className="font-medium text-slate-900">
                  {viewedMember.date_of_birth || "—"}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Membership Status</span>
                <span className="font-medium text-slate-900 capitalize">
                  {viewedMember.membership_status || "active"}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Family Group</span>
                <span className="font-medium text-slate-900">
                  {viewedMember.family_name ||
                    (viewedMember.family_id && familyNameById[String(viewedMember.family_id)]) ||
                    "Not assigned"}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Household Role</span>
                <span className="font-medium text-slate-900 capitalize">
                  {viewedMember.family_role || "—"}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Portal Login</span>
                <span className="font-medium text-slate-900">
                  {viewedMember.user_id ? "Linked account" : "No login (dependent/unlinked)"}
                </span>
              </div>
              {viewedInviteMeta && (
                <>
                  <div>
                    <span className="text-xs text-slate-500 block">Invite Status</span>
                    <span className="font-medium text-slate-900">
                      {(
                        INVITE_STATUS_BADGES[viewedInviteMeta.status] ||
                        INVITE_STATUS_BADGES.no_account
                      ).label}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Password Set</span>
                    <span className="font-medium text-slate-900">
                      {viewedInviteMeta.passwordSet ? "Yes" : "No"}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">
                      {viewedInviteMeta.acceptedAt ? "Accepted At" : "Invited At"}
                    </span>
                    <span className="font-medium text-slate-900">
                      {formatDateTimeShort(
                        viewedInviteMeta.acceptedAt || viewedInviteMeta.invitedAt
                      )}
                    </span>
                  </div>
                </>
              )}
              {(viewedMember.inactive_reason || inactiveReasons?.[String(viewedMember.id)]) && (
                <div className="sm:col-span-2 md:col-span-3">
                  <span className="text-xs text-slate-500 block">Inactive Reason</span>
                  <span className="font-medium text-amber-800">
                    {viewedMember.inactive_reason || inactiveReasons[String(viewedMember.id)]}
                  </span>
                </div>
              )}
              <div className="sm:col-span-2 md:col-span-3">
                <span className="text-xs text-slate-500 block">Address</span>
                <span className="font-medium text-slate-900">
                  {viewedMember.address || "—"}
                </span>
              </div>

              {/* Emergency Contact Details */}
              <div className="sm:col-span-2 md:col-span-3 rounded-lg border border-slate-200/80 bg-slate-50/70 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-xs text-slate-500 block">Emergency Contact Name</span>
                  <span className="font-medium text-slate-900">
                    {viewedMember.emergency_contact_name || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Emergency Contact Phone</span>
                  <span className="font-medium text-slate-900">
                    {formatMemberPhone(
                      viewedMember.emergency_contact_country_code,
                      viewedMember.emergency_contact_phone
                    )}
                  </span>
                </div>
              </div>

              <div className="sm:col-span-2 md:col-span-3 space-y-1.5">
                <span className="text-xs text-slate-500 block">Departments</span>
                {(viewedMemberDepts || []).length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {viewedMemberDepts.map((d) => {
                      const deptId = String(d.department_id || d.id || "");
                      const isRemoving = removingDeptId === deptId;
                      return (
                        <span
                          key={deptId}
                          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-900"
                        >
                          <span>
                            {d.department_name}
                            {d.role ? ` (${d.role})` : ""}
                            {d.is_primary ? " • Primary" : ""}
                          </span>
                          {canWriteMembers && typeof onRemoveMemberDepartment === "function" && (
                            <button
                              type="button"
                              disabled={isRemoving}
                              onClick={() => handleUnassignDepartment(d)}
                              title={`Unassign from ${d.department_name}`}
                              className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold hover:bg-rose-100 disabled:opacity-50"
                            >
                              {isRemoving ? "Removing..." : "Unassign"}
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <span className="font-medium text-slate-900">No departments assigned</span>
                )}
              </div>

              <div className="sm:col-span-2 md:col-span-3 pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">
                    Family &amp; Dependents ({relatedFamilyMembers.length})
                  </span>
                </div>
                {relatedFamilyMembers.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {viewedMember.family_id
                      ? "No other members linked to this family group yet."
                      : "Assign a family group when creating or editing this member to link parents, spouses, or dependent children."}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3">
                    {relatedFamilyMembers.map((rel) => {
                      const relName = rel.full_name || formatMemberFullName(rel);
                      const fullMemberObj =
                        (members || []).find((m) => String(m.id) === String(rel.id)) || rel;
                      return (
                        <div
                          key={rel.id}
                          className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <span className="font-medium text-slate-900">{relName}</span>
                            {rel.family_role && (
                              <span className="ml-2 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 capitalize">
                                {rel.family_role}
                              </span>
                            )}
                            {rel.date_of_birth && (
                              <span className="ml-2 text-slate-500">
                                DOB: {rel.date_of_birth}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onViewMemberDetails(fullMemberObj)}
                            className="px-2 py-0.5 rounded border border-slate-200 bg-white text-slate-800 font-medium hover:bg-slate-50"
                          >
                            Open Profile
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="sm:col-span-2 md:col-span-3 pt-2 border-t border-slate-100 flex flex-col sm:flex-row items-start sm:items-center gap-4">
                {(viewedMember.qr_payload || viewedMember.qr_token) && (
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(
                      viewedMember.qr_payload ||
                        `VY-MEM:${viewedMember.id}:${viewedMember.qr_token}`
                    )}`}
                    alt={`QR pass for ${formatMemberFullName(viewedMember)}`}
                    className="w-36 h-36 rounded-lg border border-slate-200 bg-white p-1.5 shrink-0"
                  />
                )}
                <div className="space-y-2 flex-1 min-w-0">
                  <div>
                    <span className="text-xs text-slate-500 block">Member QR Pass Payload</span>
                    <code className="text-xs bg-slate-100 text-slate-900 px-2 py-1 rounded inline-block mt-0.5 break-all">
                      {viewedMember.qr_payload ||
                        (viewedMember.qr_token
                          ? `VY-MEM:${viewedMember.id}:${viewedMember.qr_token}`
                          : "—")}
                    </code>
                  </div>
                  {(viewedMember.invite_url || memberInviteLinks?.[String(viewedMember.id)]) && (
                    <div>
                      <span className="text-xs text-slate-500 block">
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
                          className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-slate-900 text-xs font-medium hover:bg-slate-100"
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

      {/* Import Members CSV Modal */}
      {importModalOpen && canWriteMembers && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleImportFormSubmit}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-2xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-base text-slate-900">
                  Import Members from CSV Template
                </h3>
                <p className="text-xs text-slate-600">
                  Upload a <code>.csv</code> file or paste CSV rows using our template columns.
                  Spreadsheet-stripped <code>+</code> codes and leading <code>0</code>s are restored
                  automatically.
                </p>
              </div>
              <button
                type="button"
                disabled={isImporting}
                onClick={onCloseImportModal}
                className="text-xs text-slate-600 underline disabled:opacity-50"
              >
                Cancel
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200/80 p-3 text-xs">
              <div className="space-y-1.5">
                <div className="text-slate-700">
                  Need the template first?{" "}
                  <button
                    type="button"
                    onClick={onDownloadImportTemplate}
                    className="font-semibold underline text-emerald-700"
                  >
                    Download vineyard_members_template.csv
                  </button>
                </div>

                {activeImportedFileName && (
                  <div className="inline-flex items-center gap-2 rounded-md bg-white border border-slate-200 px-2.5 py-1 text-slate-900 font-medium">
                    <span className="truncate max-w-[260px]">
                      Attached: {activeImportedFileName}
                    </span>
                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={() => {
                        setImportedFileLabel("");
                        onChangeImportCsvText("");
                      }}
                      className="text-rose-700 hover:underline disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              <label
                className={`px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-medium shrink-0 ${
                  isImporting
                    ? "opacity-50 cursor-not-allowed"
                    : "cursor-pointer hover:bg-slate-50"
                }`}
              >
                {activeImportedFileName ? "Replace .csv File" : "Choose .csv File"}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  disabled={isImporting}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setImportedFileLabel(file.name);
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === "string") {
                        onChangeImportCsvText(normalizeMemberImportCsv(reader.result));
                      }
                    };
                    reader.readAsText(file);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">
                CSV Rows (first_name, other_names, last_name, country_code, phone, email, gender,
                date_of_birth, address, emergency_contact_name, emergency_contact_country_code,
                emergency_contact_phone, membership_status, inactive_reason, branch_name,
                family_name, family_role)
              </label>
              <textarea
                rows={6}
                required
                disabled={isImporting}
                value={importCsvText}
                onChange={(e) => onChangeImportCsvText(e.target.value)}
                placeholder="first_name,other_names,last_name,country_code,phone,email,gender,date_of_birth,address,emergency_contact_name,emergency_contact_country_code,emergency_contact_phone,membership_status,inactive_reason,branch_name,family_name,family_role"
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono bg-white disabled:bg-slate-50"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                disabled={isImporting}
                checked={Boolean(importCreateInvites)}
                onChange={(e) => onChangeImportCreateInvites(e.target.checked)}
              />
              <span>
                Create member portal accounts &amp; send/generate invite links (skips child/dependent
                roles)
              </span>
            </label>

            {isImporting && (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-xs font-medium text-emerald-900">
                <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-emerald-700 border-t-transparent animate-spin shrink-0" />
                <span>Importing members and generating passes... please wait.</span>
              </div>
            )}

            {importResult && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2">
                <div className="font-semibold text-slate-900">
                  Imported: {importResult.imported_count} • Skipped: {importResult.skipped_count}
                </div>
                {Array.isArray(importResult.errors) && importResult.errors.length > 0 && (
                  <ul className="list-disc pl-4 text-rose-700 space-y-0.5 max-h-36 overflow-y-auto">
                    {importResult.errors.map((errItem, idx) => (
                      <li key={idx}>
                        Row {errItem.row}: {errItem.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isImporting}
                onClick={onCloseImportModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium disabled:opacity-50"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={isImporting}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 sm:py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
              >
                {isImporting && (
                  <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-white border-t-transparent animate-spin shrink-0" />
                )}
                <span>{isImporting ? "Importing..." : "Run Member Import"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mark Inactive Modal */}
      {inactiveTargetMember && canWriteMembers && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={onConfirmMarkInactive}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-md w-full p-5 sm:p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">Mark Member as Inactive</h3>
              <p className="text-xs text-slate-600 mt-1">
                Member:{" "}
                <span className="font-semibold text-slate-900">
                  {formatMemberFullName(inactiveTargetMember)}
                </span>
              </p>
            </div>

            {inactiveError && <p className="text-xs text-rose-600">{inactiveError}</p>}

            <div>
              <label className="block text-xs font-medium text-slate-700">
                Reason for Marking Inactive (Required)
              </label>
              <textarea
                rows={3}
                required
                value={inactiveReasonInput}
                onChange={(e) => onChangeInactiveReasonInput(e.target.value)}
                placeholder="e.g., Relocated to another city, requested transfer, or extended absence..."
                className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={onCloseMarkInactiveModal}
                className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-amber-600 text-white text-xs font-medium hover:bg-amber-700"
              >
                Confirm Inactive
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Member Modal */}
      {memberModalMode && canWriteMembers && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={onSaveMember}
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-2xl w-full p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base text-slate-900">
                {memberModalMode === "edit" ? "Edit Member Information" : "Create New Member"}
              </h3>
              <button
                type="button"
                onClick={onCloseMemberModal}
                className="px-3 py-1 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">First Name</label>
                <input
                  type="text"
                  required
                  value={memberForm.first_name || ""}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, first_name: e.target.value }))
                  }
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Other Names (Optional)
                </label>
                <input
                  type="text"
                  value={memberForm.other_names || ""}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, other_names: e.target.value }))
                  }
                  placeholder="Middle / other names"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Last Name</label>
                <input
                  type="text"
                  required
                  value={memberForm.last_name || ""}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, last_name: e.target.value }))
                  }
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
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
                    value={memberForm.branch_id || ""}
                    onChange={(e) =>
                      onChangeMemberForm((p) => ({ ...p, branch_id: e.target.value }))
                    }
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
                  Phone (Optional)
                </label>
                <div className="mt-1 flex gap-1.5">
                  <select
                    aria-label="Country code"
                    value={memberForm.country_code || "+233"}
                    onChange={(e) =>
                      onChangeMemberForm((p) => ({ ...p, country_code: e.target.value }))
                    }
                    className="w-28 shrink-0 border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white"
                  >
                    {memberCountryOptions.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    value={memberForm.phone || ""}
                    onChange={(e) => onChangeMemberForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="240000000"
                    className="w-full min-w-0 border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700">Email</label>
                <input
                  type="email"
                  value={memberForm.email || ""}
                  onChange={(e) => onChangeMemberForm((p) => ({ ...p, email: e.target.value }))}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Gender</label>
                <select
                  value={memberForm.gender || ""}
                  onChange={(e) => onChangeMemberForm((p) => ({ ...p, gender: e.target.value }))}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">Select gender</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Date of Birth</label>
                <input
                  type="date"
                  value={memberForm.date_of_birth || ""}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, date_of_birth: e.target.value }))
                  }
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Membership Status
                </label>
                <select
                  value={memberForm.membership_status || "active"}
                  onChange={(e) => {
                    const nextStatus = e.target.value;
                    onChangeMemberForm((p) => ({
                      ...p,
                      membership_status: nextStatus,
                      inactive_reason: nextStatus === "active" ? "" : p.inactive_reason || "",
                    }));
                  }}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </div>

            {memberForm.membership_status === "inactive" && (
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Inactive Reason
                </label>
                <input
                  type="text"
                  value={memberForm.inactive_reason || ""}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, inactive_reason: e.target.value }))
                  }
                  placeholder="Reason for inactive status"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
            )}

            {/* Emergency Contact */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Emergency Contact Name (Optional)
                </label>
                <input
                  type="text"
                  value={memberForm.emergency_contact_name || ""}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({
                      ...p,
                      emergency_contact_name: e.target.value,
                    }))
                  }
                  placeholder="e.g., Ama Mensah (Spouse)"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Emergency Contact Phone (Optional)
                </label>
                <div className="mt-1 flex gap-1.5">
                  <select
                    aria-label="Emergency contact country code"
                    value={
                      memberForm.emergency_contact_country_code ||
                      memberForm.country_code ||
                      "+233"
                    }
                    onChange={(e) =>
                      onChangeMemberForm((p) => ({
                        ...p,
                        emergency_contact_country_code: e.target.value,
                      }))
                    }
                    className="w-28 shrink-0 border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white"
                  >
                    {emergencyCountryOptions.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    value={memberForm.emergency_contact_phone || ""}
                    onChange={(e) =>
                      onChangeMemberForm((p) => ({
                        ...p,
                        emergency_contact_phone: e.target.value,
                      }))
                    }
                    placeholder="209876543"
                    className="w-full min-w-0 border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Family Group & Household Role */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Family Group (Optional)
                </label>
                <select
                  value={memberForm.family_id || ""}
                  onChange={(e) =>
                    onChangeMemberForm((p) => ({ ...p, family_id: e.target.value }))
                  }
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">No family group</option>
                  {(familyGroups || []).map((fg) => (
                    <option key={fg.id} value={fg.id}>
                      {fg.family_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Household Role
                </label>
                <select
                  value={memberForm.family_role || ""}
                  onChange={(e) => handleFamilyRoleChange(e.target.value)}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
                >
                  <option value="">Select role (optional)</option>
                  <option value="head">Head / Parent</option>
                  <option value="spouse">Spouse</option>
                  <option value="child">Child (No login by default)</option>
                  <option value="dependent">Dependent (No login by default)</option>
                  <option value="other">Other</option>
                </select>
              </div>

              {typeof onCreateFamilyGroup === "function" && (
                <div className="md:col-span-2 flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    value={newFamilyName}
                    onChange={(e) => setNewFamilyName(e.target.value)}
                    placeholder="New family group name, e.g., The Mensah Family"
                    className="flex-1 border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white"
                  />
                  <button
                    type="button"
                    disabled={creatingFamily || !newFamilyName.trim()}
                    onClick={handleQuickCreateFamilyGroup}
                    className="w-full sm:w-auto px-3 py-2 sm:py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 shrink-0"
                  >
                    {creatingFamily ? "Adding..." : "+ Add Family Group"}
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Residential Address
                </label>
                <input
                  type="text"
                  value={memberForm.address || ""}
                  onChange={(e) => onChangeMemberForm((p) => ({ ...p, address: e.target.value }))}
                  placeholder="Street, house/GPS, suburb, city"
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Link User Account (Optional)
                </label>
                <select
                  value={memberForm.user_id || ""}
                  onChange={(e) => onChangeMemberForm((p) => ({ ...p, user_id: e.target.value }))}
                  className="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white"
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

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onCloseMemberModal}
                className="w-full sm:w-auto px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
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