import React, { useEffect, useMemo, useState } from "react";
import {
  getEventElapsedCutoff,
  hasEventElapsed,
  sortEventsNewestFirst,
} from "../utils/formatters";
import { filterVisibleEvents } from "../utils/eventFilters";
import CameraQrScanner from "./CameraQrScanner";

const RECENT_EVENTS_LIMIT = 8;
const PERSONAL_ATTENDANCE_PAGE_SIZE = 10;

function formatMemberFullName(member) {
  if (!member) return "";
  const parts = [
    member.first_name,
    member.other_names ?? member.middle_name,
    member.last_name,
  ]
    .map((part) => String(part || "").trim())
    .filter(Boolean);
  if (parts.length > 0) return parts.join(" ");
  return String(member.full_name || "").trim();
}

function formatCheckInTime(isoStr) {
  if (!isoStr) return "—";
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return String(isoStr);
  return parsed.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function isGuestRecord(rec) {
  if (!rec) return false;
  if (typeof rec.is_guest === "boolean") return rec.is_guest;
  if (String(rec.attendee_type || "").toLowerCase() === "guest") return true;
  if (!rec.member_id && rec.guest_name) return true;
  return false;
}

function isEventBeforeMemberJoined(ev, memberJoinedAt) {
  if (!memberJoinedAt || !ev?.event_date) return false;
  const joinedParsed = new Date(memberJoinedAt);
  if (Number.isNaN(joinedParsed.getTime())) return false;

  const joinedDayStart = new Date(
    joinedParsed.getFullYear(),
    joinedParsed.getMonth(),
    joinedParsed.getDate(),
    0,
    0,
    0,
    0
  );
  const cutoff = getEventElapsedCutoff(ev);
  if (!cutoff) return false;
  return cutoff.getTime() < joinedDayStart.getTime();
}

function getPersonalAttendanceBadge(ev, memberAttendanceByEventId, memberJoinedAt = "") {
  const recordedStatus = (
    memberAttendanceByEventId?.[String(ev.id)] || ""
  ).toLowerCase();
  const isAttended =
    recordedStatus === "present" ||
    recordedStatus === "late" ||
    recordedStatus === "attended";
  const elapsed = hasEventElapsed(ev);

  let badgeLabel = "Upcoming";
  let badgeClass = "bg-emerald-50 text-emerald-800";
  if (isAttended) {
    badgeLabel =
      recordedStatus === "late" ? "Attended (Late)" : "Attended";
    badgeClass = "bg-emerald-100 text-emerald-900";
  } else if (recordedStatus === "excused") {
    badgeLabel = "Excused";
    badgeClass = "bg-amber-50 text-amber-800";
  } else if (elapsed) {
    if (isEventBeforeMemberJoined(ev, memberJoinedAt)) {
      badgeLabel = "—";
      badgeClass = "bg-slate-100 text-slate-600";
    } else {
      badgeLabel = "Missed";
      badgeClass = "bg-rose-50 text-rose-700";
    }
  }

  return { badgeLabel, badgeClass };
}

export default function EventsTab({
  events,
  hasLinkedMemberProfile = false,
  eventsViewMode: controlledEventsViewMode,
  pastEventsCount = 0,
  onChangeEventsViewMode,
  includeExpiredEvents: controlledIncludeExpired,
  onToggleIncludeExpiredEvents,
  memberAttendanceByEventId,
  memberJoinedAt = "",
  isStaffCheckInOperator,
  isAnyDeptLeader = false,
  leaderDeptIds = new Set(),
  assignedDeptIds = new Set(),
  canWriteEvents,
  isGlobalAdmin,
  isBranchScopedUser = false,
  scopedBranchId = "",
  branches = [],
  branchNameById,
  attendanceMsg,
  onOpenCreateEventModal,
  selectedEventId,
  openAttendanceSheetEventId = "",
  hasDepartmentBackTarget = false,
  onBackFromAttendanceSheet,
  onClearOpenAttendanceSheet,
  sheetTargetEvent = null,
  onSelectEvent,
  selectedEventObj,
  onCopyUsherCheckInLink,
  qrCameraOpen,
  onToggleQrCamera,
  onSubmitScannedQrPayload,
  memberQrPayloadInput,
  onChangeMemberQrPayloadInput,
  scanStatus,
  onChangeScanStatus,
  onScanMemberQr,
  members,
  manualMemberId,
  onChangeManualMemberId,
  manualStatus,
  onChangeManualStatus,
  onRecordManualAttendance,
  eventAttendance,
  attendeeSearch,
  onChangeAttendeeSearch,
  attendeeStatusFilter,
  onChangeAttendeeStatusFilter,
  truancyStreakFilter,
  onChangeTruancyStreakFilter,
  truantMembers,
  onFollowUpTruantMember,
}) {
  const [localEventsViewMode, setLocalEventsViewMode] = useState("upcoming");
  const eventsViewMode =
    controlledEventsViewMode === "past" || controlledEventsViewMode === "upcoming"
      ? controlledEventsViewMode
      : localEventsViewMode;
  const isPastView = eventsViewMode === "past";

  const [personalAttendanceLimit, setPersonalAttendanceLimit] = useState(
    PERSONAL_ATTENDANCE_PAGE_SIZE
  );

  function handleSetEventsViewMode(nextMode) {
    if (typeof onChangeEventsViewMode === "function") {
      onChangeEventsViewMode(nextMode);
    } else {
      setLocalEventsViewMode(nextMode);
    }
    setEventPage(1);
    setEventSearchQuery("");
    setPersonalAttendanceLimit(PERSONAL_ATTENDANCE_PAGE_SIZE);
  }

  const [localIncludeExpired, setLocalIncludeExpired] = useState(false);
  const includeExpired =
    typeof controlledIncludeExpired === "boolean"
      ? controlledIncludeExpired
      : localIncludeExpired;

  function handleToggleExpired() {
    if (typeof onToggleIncludeExpiredEvents === "function") {
      onToggleIncludeExpiredEvents(!includeExpired);
    } else {
      setLocalIncludeExpired((prev) => !prev);
    }
    setEventPage(1);
  }

  const [elapsedSheetEventId, setElapsedSheetEventId] = useState(
    openAttendanceSheetEventId ? String(openAttendanceSheetEventId) : ""
  );

  useEffect(() => {
    if (openAttendanceSheetEventId) {
      setElapsedSheetEventId(String(openAttendanceSheetEventId));
    }
  }, [openAttendanceSheetEventId]);

  const [attendeeTypeFilter, setAttendeeTypeFilter] = useState("all"); // "all" | "member" | "guest"
  const [scannerInputOpen, setScannerInputOpen] = useState(false);

  // Events list scaling controls
  const [eventScopeMode, setEventScopeMode] = useState("recent"); // "recent" | "all"
  const [eventSearchQuery, setEventSearchQuery] = useState("");
  const [eventPage, setEventPage] = useState(1);
  const [showAllEventsInSelect, setShowAllEventsInSelect] = useState(false);

  // Local guest manual check-in state
  const [manualCheckInMode, setManualCheckInMode] = useState("member"); // "member" | "guest"
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");

  const lockedBranchId = isBranchScopedUser && scopedBranchId ? String(scopedBranchId) : "";
  const lockedBranchDisplayName = lockedBranchId
    ? branchNameById?.[lockedBranchId] ||
      (branches || []).find((b) => String(b.id) === lockedBranchId)?.name ||
      lockedBranchId
    : "";

  const isDeptOnlyOperator = Boolean(
    isStaffCheckInOperator && !isGlobalAdmin && isAnyDeptLeader
  );

  const allowedDeptSet = useMemo(() => {
    const merged = new Set();
    if (leaderDeptIds && typeof leaderDeptIds[Symbol.iterator] === "function") {
      for (const id of leaderDeptIds) merged.add(String(id));
    }
    if (assignedDeptIds && typeof assignedDeptIds[Symbol.iterator] === "function") {
      for (const id of assignedDeptIds) merged.add(String(id));
    }
    return merged;
  }, [leaderDeptIds, assignedDeptIds]);

  const personalVisibleEvents = useMemo(() => {
    if (!hasLinkedMemberProfile) return [];
    const filtered = filterVisibleEvents(events, {
      isGlobalAdmin: false,
      assignedDeptIds,
      leaderDeptIds,
      forAdminGeneralEventsTab: false,
      includeExpiredOverOneMonth: isPastView ? includeExpired : false,
    }).filter((ev) => {
      const elapsed = hasEventElapsed(ev);
      if (isPastView && !elapsed) return false;
      if (!isPastView && elapsed) return false;

      const recordedStatus = (
        memberAttendanceByEventId?.[String(ev.id)] || ""
      ).toLowerCase();
      if (recordedStatus) return true;
      if (elapsed && isEventBeforeMemberJoined(ev, memberJoinedAt)) {
        return false;
      }
      return true;
    });
    return sortEventsNewestFirst(filtered);
  }, [
    hasLinkedMemberProfile,
    events,
    assignedDeptIds,
    leaderDeptIds,
    isPastView,
    includeExpired,
    memberAttendanceByEventId,
    memberJoinedAt,
  ]);

  const displayedPersonalEvents = useMemo(
    () => personalVisibleEvents.slice(0, personalAttendanceLimit),
    [personalVisibleEvents, personalAttendanceLimit]
  );

  const remainingPersonalCount = Math.max(
    0,
    personalVisibleEvents.length - displayedPersonalEvents.length
  );

  const scopedRawEvents = useMemo(() => {
    const list = Array.isArray(events) ? events : [];
    const baseFiltered = isDeptOnlyOperator
      ? filterVisibleEvents(
          list.filter((ev) => {
            const deptId = ev?.department_id ? String(ev.department_id) : "";
            return deptId && allowedDeptSet.has(deptId);
          }),
          {
            isGlobalAdmin: false,
            assignedDeptIds,
            leaderDeptIds,
            forAdminGeneralEventsTab: false,
            includeExpiredOverOneMonth: true,
          }
        )
      : filterVisibleEvents(list, {
          isGlobalAdmin: Boolean(isGlobalAdmin),
          assignedDeptIds,
          leaderDeptIds,
          forAdminGeneralEventsTab: Boolean(isGlobalAdmin),
          includeExpiredOverOneMonth: true,
        });

    if (isPastView) {
      const pastOnly = baseFiltered.filter((ev) => hasEventElapsed(ev));
      if (includeExpired) return pastOnly;
      return filterVisibleEvents(pastOnly, {
        isGlobalAdmin: Boolean(isGlobalAdmin),
        assignedDeptIds,
        leaderDeptIds,
        forAdminGeneralEventsTab: Boolean(isGlobalAdmin) && !isDeptOnlyOperator,
        includeExpiredOverOneMonth: false,
      });
    }

    return baseFiltered.filter((ev) => !hasEventElapsed(ev));
  }, [
    events,
    isDeptOnlyOperator,
    allowedDeptSet,
    isGlobalAdmin,
    assignedDeptIds,
    leaderDeptIds,
    isPastView,
    includeExpired,
  ]);

  const showQrInputBar =
    qrCameraOpen || scannerInputOpen || Boolean((memberQrPayloadInput || "").trim());

  const sortedEvents = useMemo(
    () => sortEventsNewestFirst(scopedRawEvents),
    [scopedRawEvents]
  );

  const filteredEventsList = useMemo(() => {
    const q = eventSearchQuery.trim().toLowerCase();
    if (!q) return sortedEvents;
    return sortedEvents.filter((ev) => {
      const titleMatch = (ev.title || "").toLowerCase().includes(q);
      const typeMatch = (ev.event_type || "").toLowerCase().includes(q);
      const dateMatch = (ev.event_date || "").toLowerCase().includes(q);
      const branchMatch = (branchNameById?.[String(ev.branch_id)] || "")
        .toLowerCase()
        .includes(q);
      return titleMatch || typeMatch || dateMatch || branchMatch;
    });
  }, [sortedEvents, eventSearchQuery, branchNameById]);

  const hasActiveListFilter = Boolean(eventSearchQuery.trim());

  const scopedEvents = useMemo(() => {
    if (eventScopeMode === "all" || hasActiveListFilter) {
      return filteredEventsList;
    }
    return filteredEventsList.slice(0, RECENT_EVENTS_LIMIT);
  }, [filteredEventsList, eventScopeMode, hasActiveListFilter]);

  const totalEventPages = Math.max(
    1,
    Math.ceil(scopedEvents.length / RECENT_EVENTS_LIMIT)
  );
  const safeEventPage = Math.min(eventPage, totalEventPages);

  const visibleTableEvents = useMemo(() => {
    const startIdx = (safeEventPage - 1) * RECENT_EVENTS_LIMIT;
    return scopedEvents.slice(startIdx, startIdx + RECENT_EVENTS_LIMIT);
  }, [scopedEvents, safeEventPage]);

  const checkInSelectEvents = useMemo(() => {
    const base = showAllEventsInSelect
      ? sortedEvents
      : sortedEvents.slice(0, RECENT_EVENTS_LIMIT);
    if (
      selectedEventId &&
      !base.some((ev) => String(ev.id) === String(selectedEventId))
    ) {
      const selected = sortedEvents.find(
        (ev) => String(ev.id) === String(selectedEventId)
      );
      if (selected) return [selected, ...base];
    }
    return base;
  }, [sortedEvents, showAllEventsInSelect, selectedEventId]);

  const activeSheetEvent = useMemo(() => {
    if (!elapsedSheetEventId) return null;
    if (
      sheetTargetEvent &&
      String(sheetTargetEvent.id) === String(elapsedSheetEventId)
    ) {
      return sheetTargetEvent;
    }
    if (
      selectedEventObj &&
      String(selectedEventObj.id) === String(elapsedSheetEventId)
    ) {
      return selectedEventObj;
    }
    return (
      sortedEvents.find((ev) => String(ev.id) === String(elapsedSheetEventId)) ||
      (Array.isArray(events)
        ? events.find((ev) => String(ev.id) === String(elapsedSheetEventId))
        : null) ||
      null
    );
  }, [elapsedSheetEventId, sheetTargetEvent, selectedEventObj, sortedEvents, events]);

  const filteredAttendees = useMemo(() => {
    return (eventAttendance || []).filter((rec) => {
      const guest = isGuestRecord(rec);
      if (attendeeTypeFilter === "member" && guest) return false;
      if (attendeeTypeFilter === "guest" && !guest) return false;
      if (attendeeStatusFilter && rec.status !== attendeeStatusFilter) return false;
      if (attendeeSearch.trim()) {
        const q = attendeeSearch.trim().toLowerCase();
        const displayName = (
          rec.member_name ||
          rec.guest_name ||
          ""
        ).toLowerCase();
        const displayPhone = (
          rec.member_phone ||
          rec.guest_phone ||
          ""
        ).toLowerCase();
        const badgeText = guest ? "guest" : "member";
        if (
          !displayName.includes(q) &&
          !displayPhone.includes(q) &&
          !badgeText.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [eventAttendance, attendeeTypeFilter, attendeeSearch, attendeeStatusFilter]);

  const sheetStats = useMemo(() => {
    const list = eventAttendance || [];
    let present = 0;
    let late = 0;
    let excused = 0;
    let membersCount = 0;
    let guestsCount = 0;

    for (const r of list) {
      const st = String(r.status || "").toLowerCase();
      if (st === "late") late += 1;
      else if (st === "excused") excused += 1;
      else present += 1;

      if (isGuestRecord(r)) guestsCount += 1;
      else membersCount += 1;
    }
    return {
      total: list.length,
      present,
      late,
      excused,
      membersCount,
      guestsCount,
    };
  }, [eventAttendance]);

  function handleRowClick(ev) {
    const idStr = String(ev.id);
    onSelectEvent(idStr);
    if (isPastView || hasEventElapsed(ev)) {
      setElapsedSheetEventId(idStr);
    } else {
      setElapsedSheetEventId("");
      onClearOpenAttendanceSheet?.();
    }
  }

  function handleManualFormSubmit(e) {
    if (manualCheckInMode === "guest") {
      e.preventDefault();
      const trimmedName = guestName.trim();
      if (!trimmedName) return;
      onRecordManualAttendance(e, {
        attendee_type: "guest",
        guest_name: trimmedName,
        guest_phone: guestPhone.trim() || null,
        status: manualStatus,
      });
      setGuestName("");
      setGuestPhone("");
      return;
    }
    onRecordManualAttendance(e, {
      attendee_type: "member",
      member_id: manualMemberId,
      status: manualStatus,
    });
  }

  function handleExportCsv() {
    const ev = activeSheetEvent || selectedEventObj;
    const rowsToExport =
      filteredAttendees.length > 0 ? filteredAttendees : eventAttendance || [];
    const headers = [
      "Event Title",
      "Event Date",
      "Start Time",
      "Branch",
      "Attendee Type",
      "Attendee Name",
      "Phone",
      "Status",
      "Check-In Method",
      "Check-In Time",
    ];

    const branchLabel = ev?.branch_id
      ? branchNameById?.[String(ev.branch_id)] || ""
      : "";
    const csvLines = [
      headers.map(escapeCsvCell).join(","),
      ...rowsToExport.map((rec) => {
        const guest = isGuestRecord(rec);
        return [
          ev?.title || "",
          ev?.event_date || "",
          ev?.start_time || "",
          branchLabel,
          guest ? "Guest" : "Member",
          rec.member_name || rec.guest_name || "",
          rec.member_phone || rec.guest_phone || "",
          rec.status || "",
          rec.check_in_method || "",
          formatCheckInTime(rec.checked_in_at),
        ]
          .map(escapeCsvCell)
          .join(",");
      }),
    ];

    const blob = new Blob([csvLines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeTitle = (ev?.title || "event-attendance")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    link.href = url;
    link.download = `${safeTitle || "event-attendance"}-${
      ev?.event_date || "sheet"
    }.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function handlePrintPdf() {
    window.print();
  }

  function renderExpiredToggleButton() {
    return (
      <button
        type="button"
        onClick={handleToggleExpired}
        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 shrink-0"
      >
        {includeExpired
          ? "Hide Older Events (> 1 Month)"
          : "Include Older Events (> 1 Month)"}
      </button>
    );
  }

  function renderViewSwitchButton() {
    if (isPastView) {
      return (
        <button
          type="button"
          onClick={() => handleSetEventsViewMode("upcoming")}
          className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 shrink-0"
        >
          ← Back to Current & Upcoming Events
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => handleSetEventsViewMode("past")}
        className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs sm:text-sm font-medium hover:bg-slate-50 shrink-0"
      >
        Past Events & Attendance{pastEventsCount > 0 ? ` (${pastEventsCount})` : ""}
      </button>
    );
  }

  function renderPersonalAttendanceSection(title = "My Attendance", subtitle = "") {
    const emptyMessage = !hasLinkedMemberProfile
      ? "This account is not linked to any member profile."
      : isPastView
      ? "No past events to display."
      : "No current or upcoming events to display.";

    const nextBatchCount = Math.min(
      PERSONAL_ATTENDANCE_PAGE_SIZE,
      remainingPersonalCount
    );

    return (
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900">{title}</h3>
            <p className="text-sm text-slate-600">
              {!hasLinkedMemberProfile
                ? "This account is not linked to any member profile."
                : subtitle ||
                  (isPastView
                    ? `Showing ${displayedPersonalEvents.length} of ${personalVisibleEvents.length} past event(s).`
                    : "Current and upcoming branch and department events. View previous services on the Past Events page.")}
            </p>
          </div>
          {!isStaffCheckInOperator &&
            isPastView &&
            hasLinkedMemberProfile &&
            renderExpiredToggleButton()}
        </div>

        {/* Mobile Personal Attendance Cards */}
        <div className="md:hidden space-y-2.5">
          {displayedPersonalEvents.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200/80 p-6 text-center text-sm text-slate-500 shadow-2xs">
              {emptyMessage}
            </div>
          ) : (
            displayedPersonalEvents.map((ev) => {
              const { badgeLabel, badgeClass } = getPersonalAttendanceBadge(
                ev,
                memberAttendanceByEventId,
                memberJoinedAt
              );
              const branchLabel = branchNameById[String(ev.branch_id)] || "—";
              return (
                <div
                  key={ev.id}
                  className="bg-white rounded-xl border border-slate-200/80 p-3.5 space-y-2 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900">
                        {ev.title}
                        {ev.department_id && (
                          <span className="ml-2 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                            Department
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {ev.event_date}
                        {ev.start_time ? ` • ${ev.start_time}` : ""}
                      </div>
                    </div>
                    <span
                      className={`inline-block text-xs font-semibold px-2.5 py-0.5 rounded-full shrink-0 ${badgeClass}`}
                    >
                      {badgeLabel}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1 border-t border-slate-100">
                    <span className="capitalize">Type: {ev.event_type || "service"}</span>
                    <span>Branch: {branchLabel}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Personal Attendance Table */}
        <div className="hidden md:block bg-white rounded-xl border border-slate-200/80 overflow-x-auto shadow-2xs">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200/80 text-xs text-slate-700">
              <tr>
                <th className="py-3 px-4 whitespace-nowrap">Event</th>
                <th className="py-3 px-4 whitespace-nowrap">Date & Time</th>
                <th className="py-3 px-4 whitespace-nowrap">Type</th>
                <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">
                  My Attendance
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedPersonalEvents.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-6 px-4 text-center text-slate-500"
                  >
                    {emptyMessage}
                  </td>
                </tr>
              ) : (
                displayedPersonalEvents.map((ev) => {
                  const { badgeLabel, badgeClass } = getPersonalAttendanceBadge(
                    ev,
                    memberAttendanceByEventId,
                    memberJoinedAt
                  );

                  return (
                    <tr key={ev.id} className="hover:bg-slate-50/80">
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        <span>{ev.title}</span>
                        {ev.department_id && (
                          <span className="ml-2 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                            Department
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {ev.event_date}
                        {ev.start_time ? ` • ${ev.start_time}` : ""}
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {ev.event_type}
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        {branchNameById[String(ev.branch_id)] || "—"}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <span
                          className={`inline-block text-xs font-semibold px-2.5 py-0.5 rounded-full ${badgeClass}`}
                        >
                          {badgeLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Load More / Show Less Controls */}
        {hasLinkedMemberProfile &&
          personalVisibleEvents.length > PERSONAL_ATTENDANCE_PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {remainingPersonalCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setPersonalAttendanceLimit(
                      (prev) => prev + PERSONAL_ATTENDANCE_PAGE_SIZE
                    )
                  }
                  className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 shadow-2xs"
                >
                  Load more (+{nextBatchCount} of {remainingPersonalCount} remaining)
                </button>
              )}
              {personalAttendanceLimit > PERSONAL_ATTENDANCE_PAGE_SIZE && (
                <button
                  type="button"
                  onClick={() =>
                    setPersonalAttendanceLimit(PERSONAL_ATTENDANCE_PAGE_SIZE)
                  }
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 text-xs font-medium hover:bg-slate-100"
                >
                  Show last {PERSONAL_ATTENDANCE_PAGE_SIZE}
                </button>
              )}
            </div>
          )}
      </div>
    );
  }

  if (!isStaffCheckInOperator) {
    return (
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isPastView ? "Past Events & Attendance" : "Events"}
            </h2>
          </div>
          {renderViewSwitchButton()}
        </div>
        {renderPersonalAttendanceSection(
          isPastView ? "Past Events Attendance" : "Upcoming Events & My Attendance"
        )}
      </section>
    );
  }

  // Dedicated Attendance Sheet Page for a Past / Selected Event
  if (elapsedSheetEventId) {
    const sheetTitle = activeSheetEvent?.title || "Event Attendance Sheet";
    const sheetDate = activeSheetEvent?.event_date || "";
    const sheetTime = activeSheetEvent?.start_time || "";
    const sheetBranch = activeSheetEvent?.branch_id
      ? branchNameById?.[String(activeSheetEvent.branch_id)] || "—"
      : "—";

    return (
      <section className="space-y-5">
        <style>{`
          @media print {
            body * {
              visibility: hidden;
            }
            #elapsed-attendance-sheet,
            #elapsed-attendance-sheet * {
              visibility: visible;
            }
            #elapsed-attendance-sheet {
              position: static !important;
              width: 100% !important;
              box-shadow: none !important;
              border: none !important;
              padding: 0 !important;
            }
            .no-print {
              display: none !important;
            }
          }
        `}</style>

        <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => {
              const shouldReturnToDept = Boolean(hasDepartmentBackTarget);
              setElapsedSheetEventId("");
              if (shouldReturnToDept && typeof onBackFromAttendanceSheet === "function") {
                onBackFromAttendanceSheet();
              } else {
                onClearOpenAttendanceSheet?.();
              }
            }}
            className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
          >
            {hasDepartmentBackTarget
              ? "← Back to Department"
              : isPastView
              ? "← Back to Past Events"
              : "← Back to Events & Attendance"}
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="w-full sm:w-auto px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
            >
              Print / Save PDF
            </button>
          </div>
        </div>

        <div
          id="elapsed-attendance-sheet"
          className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-6 space-y-5 shadow-2xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <span className="inline-block text-[11px] font-semibold uppercase px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                Event Attendance Sheet
              </span>
              <h2 className="text-xl font-bold text-slate-900">
                {sheetTitle}
              </h2>
              <p className="text-xs text-slate-600">
                {sheetDate}
                {sheetTime ? ` • ${sheetTime}` : ""} • Branch: {sheetBranch}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-900 font-semibold">
                Total: {sheetStats.total}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 font-medium">
                Members: {sheetStats.membersCount}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-900 border border-sky-200 font-medium">
                Guests: {sheetStats.guestsCount}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
                Late: {sheetStats.late}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
                Excused: {sheetStats.excused}
              </span>
            </div>
          </div>

          <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: "all", label: `All (${sheetStats.total})` },
                { key: "member", label: `Members (${sheetStats.membersCount})` },
                { key: "guest", label: `Guests (${sheetStats.guestsCount})` },
              ].map((pill) => {
                const active = attendeeTypeFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setAttendeeTypeFilter(pill.key)}
                    className={`px-3 py-1.5 sm:py-1 rounded-lg text-xs font-medium border transition ${
                      active
                        ? "bg-emerald-700 border-emerald-700 text-white"
                        : "bg-white border-slate-200 text-slate-800 hover:bg-slate-50"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={attendeeSearch}
                onChange={(e) => onChangeAttendeeSearch(e.target.value)}
                placeholder="Search name, phone, or guest..."
                className="w-full sm:w-auto border border-slate-200 rounded-lg px-2.5 py-1.5 sm:py-1 text-xs"
              />
              <select
                value={attendeeStatusFilter}
                onChange={(e) => onChangeAttendeeStatusFilter(e.target.value)}
                className="w-full sm:w-auto border border-slate-200 rounded-lg px-2 py-1.5 sm:py-1 text-xs bg-white"
              >
                <option value="">All Statuses</option>
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="excused">Excused</option>
              </select>
            </div>
          </div>

          {/* Mobile Attendee Cards */}
          <div className="md:hidden divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
            {filteredAttendees.length === 0 ? (
              <div className="py-6 px-4 text-center text-xs text-slate-500">
                No attendance records match the current filter.
              </div>
            ) : (
              filteredAttendees.map((rec, idx) => {
                const guest = isGuestRecord(rec);
                const nameText = rec.member_name || rec.guest_name || "Attendee";
                const phoneText = rec.member_phone || rec.guest_phone || "—";
                return (
                  <div key={rec.id} className="p-3.5 space-y-1.5 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-sm text-slate-900">
                        <span className="text-xs text-slate-500 mr-1.5">#{idx + 1}</span>
                        {nameText}
                      </div>
                      <span
                        className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                          guest
                            ? "bg-sky-100 text-sky-900 border border-sky-200"
                            : "bg-emerald-100 text-emerald-900 border border-emerald-200"
                        }`}
                      >
                        {guest ? "Guest" : "Member"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span>Phone: {phoneText}</span>
                      <span className="font-semibold capitalize">{rec.status}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>Method: {rec.check_in_method || "—"}</span>
                      <span>{formatCheckInTime(rec.checked_in_at)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Attendee Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs text-slate-700">
                <tr>
                  <th className="py-3 px-4 whitespace-nowrap">#</th>
                  <th className="py-3 px-4 whitespace-nowrap">Attendee</th>
                  <th className="py-3 px-4 whitespace-nowrap">Type</th>
                  <th className="py-3 px-4 whitespace-nowrap">Phone</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap">Method</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">
                    Check-In Time
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAttendees.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-6 px-4 text-center text-slate-500"
                    >
                      No attendance records match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredAttendees.map((rec, idx) => {
                    const guest = isGuestRecord(rec);
                    const nameText =
                      rec.member_name || rec.guest_name || "Attendee";
                    const phoneText = rec.member_phone || rec.guest_phone || "—";
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                          {nameText}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              guest
                                ? "bg-sky-100 text-sky-900 border border-sky-200"
                                : "bg-emerald-100 text-emerald-900 border border-emerald-200"
                            }`}
                          >
                            {guest ? "Guest" : "Member"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {phoneText}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium capitalize whitespace-nowrap">
                          {rec.status}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                          {rec.check_in_method || "—"}
                        </td>
                        <td className="py-3 px-4 text-right text-xs text-slate-600 whitespace-nowrap">
                          {formatCheckInTime(rec.checked_in_at)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isPastView ? "Past Events & Attendance" : "Events & Attendance"}
          </h2>
          <p className="text-sm text-slate-600">
            {isPastView
              ? "Historical events and their recorded attendance sheets. Tap any past event to view, export, or print its full attendance roster."
              : isDeptOnlyOperator
              ? "Current and upcoming events for your assigned department(s). View historical attendance on the Past Events page."
              : "Current and upcoming branch events and live check-in. View completed events and attendance sheets on the Past Events page."}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          {isPastView && renderExpiredToggleButton()}
          {renderViewSwitchButton()}
          {!isPastView && canWriteEvents && (
            <button
              type="button"
              onClick={() => onOpenCreateEventModal("", lockedBranchId || "")}
              className="w-full sm:w-auto px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 shrink-0"
            >
              Create Event
            </button>
          )}
        </div>
      </div>

      {lockedBranchId && (
        <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs shadow-2xs">
          <span className="text-slate-600 font-medium">Scoped Branch</span>
          <input
            type="text"
            readOnly
            aria-readonly="true"
            value={lockedBranchDisplayName}
            className="w-full sm:w-auto border border-slate-200 bg-slate-50 text-slate-900 rounded-lg px-2.5 py-1.5 sm:py-1 text-xs font-medium cursor-not-allowed"
          />
        </div>
      )}

      {attendanceMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-all">
          {attendanceMsg}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            {
              key: "recent",
              label: `Recent (${Math.min(
                RECENT_EVENTS_LIMIT,
                filteredEventsList.length
              )})`,
            },
            {
              key: "all",
              label: `${isPastView ? "All Past Events" : "All Upcoming"} (${filteredEventsList.length})`,
            },
          ].map((scope) => {
            const active = eventScopeMode === scope.key && !hasActiveListFilter;
            return (
              <button
                key={scope.key}
                type="button"
                onClick={() => {
                  setEventScopeMode(scope.key);
                  setEventPage(1);
                }}
                className={`px-3 py-1 rounded-lg text-xs font-medium border ${
                  active
                    ? "bg-emerald-700 border-emerald-700 text-white"
                    : "bg-white border-slate-200 text-slate-800 hover:bg-slate-50"
                }`}
              >
                {scope.label}
              </button>
            );
          })}
        </div>

        <input
          type="text"
          value={eventSearchQuery}
          onChange={(e) => {
            setEventSearchQuery(e.target.value);
            setEventPage(1);
          }}
          placeholder={`Filter ${isPastView ? "past" : "upcoming"} events by title, date, or branch...`}
          className="w-full sm:w-72 border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white"
        />
      </div>

      {/* Mobile Events Cards */}
      <div className="md:hidden space-y-2.5">
        {visibleTableEvents.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200/80 p-6 text-center text-sm text-slate-500 shadow-2xs">
            {sortedEvents.length === 0
              ? isPastView
                ? "No past events found for this filter."
                : isDeptOnlyOperator
                ? "No upcoming department events scheduled yet."
                : "No current or upcoming branch events scheduled."
              : "No events match your current filter."}
          </div>
        ) : (
          visibleTableEvents.map((ev) => {
            const elapsed = hasEventElapsed(ev);
            const isSelected = String(selectedEventId) === String(ev.id);
            return (
              <div
                key={ev.id}
                onClick={() => handleRowClick(ev)}
                className={`cursor-pointer rounded-xl border p-3.5 space-y-2 transition shadow-2xs ${
                  isSelected
                    ? "bg-emerald-50/60 border-emerald-300"
                    : "bg-white border-slate-200/80 hover:bg-slate-50/80"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900">
                      {ev.title}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {ev.event_date}
                      {ev.start_time ? ` • ${ev.start_time}` : ""}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-900 text-xs font-bold shrink-0">
                    {ev.attendance_count ?? 0} attended
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-1 border-t border-slate-100">
                  <span>
                    {ev.event_type} • {branchNameById[String(ev.branch_id)] || "—"}
                  </span>
                  {isPastView || elapsed ? (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                      View Attendance Sheet →
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-emerald-700">
                      Tap to Check In →
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}

        {scopedEvents.length > RECENT_EVENTS_LIMIT && (
          <div className="bg-white rounded-xl border border-slate-200/80 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Page {safeEventPage}/{totalEventPages} ({scopedEvents.length} total)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeEventPage <= 1}
                onClick={() => setEventPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white font-medium disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={safeEventPage >= totalEventPages}
                onClick={() =>
                  setEventPage((p) => Math.min(totalEventPages, p + 1))
                }
                className="px-2.5 py-1 rounded border border-slate-200 bg-white font-medium disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Events Table */}
      <div className="hidden md:block bg-white rounded-xl border border-slate-200/80 overflow-x-auto shadow-2xs">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 border-b border-slate-200/80 text-xs text-slate-700">
            <tr>
              <th className="py-3 px-4 whitespace-nowrap">Event</th>
              <th className="py-3 px-4 whitespace-nowrap">Date</th>
              <th className="py-3 px-4 whitespace-nowrap">Type</th>
              <th className="py-3 px-4 whitespace-nowrap">Branch</th>
              <th className="py-3 px-4 text-right whitespace-nowrap">
                Attendance
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleTableEvents.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="py-6 px-4 text-center text-slate-500"
                >
                  {sortedEvents.length === 0
                    ? isPastView
                      ? "No past events found for this filter."
                      : isDeptOnlyOperator
                      ? "No upcoming department events scheduled yet."
                      : "No current or upcoming branch events scheduled."
                    : "No events match your current filter."}
                </td>
              </tr>
            ) : (
              visibleTableEvents.map((ev) => {
                const elapsed = hasEventElapsed(ev);
                return (
                  <tr
                    key={ev.id}
                    onClick={() => handleRowClick(ev)}
                    className={`cursor-pointer hover:bg-slate-50/80 ${
                      String(selectedEventId) === String(ev.id)
                        ? "bg-emerald-50/40"
                        : ""
                    }`}
                  >
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                      <span>{ev.title}</span>
                      {(isPastView || elapsed) && (
                        <span className="ml-2 text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          View Attendance Sheet
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {ev.event_date}
                      {ev.start_time ? ` • ${ev.start_time}` : ""}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {ev.event_type}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {branchNameById[String(ev.branch_id)] || "—"}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-slate-900 whitespace-nowrap">
                      {ev.attendance_count ?? 0}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {scopedEvents.length > RECENT_EVENTS_LIMIT && (
          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Showing {(safeEventPage - 1) * RECENT_EVENTS_LIMIT + 1}–
              {Math.min(
                safeEventPage * RECENT_EVENTS_LIMIT,
                scopedEvents.length
              )}{" "}
              of {scopedEvents.length} events
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeEventPage <= 1}
                onClick={() => setEventPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white font-medium disabled:opacity-40"
              >
                Prev
              </button>
              <span>
                Page {safeEventPage} of {totalEventPages}
              </span>
              <button
                type="button"
                disabled={safeEventPage >= totalEventPages}
                onClick={() =>
                  setEventPage((p) => Math.min(totalEventPages, p + 1))
                }
                className="px-2.5 py-1 rounded border border-slate-200 bg-white font-medium disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {!isPastView && selectedEventId && sortedEvents.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <h3 className="font-semibold text-base text-slate-900">
              Event Check-In ({(eventAttendance || []).length} checked in)
            </h3>
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
              {selectedEventObj && hasEventElapsed(selectedEventObj) && (
                <button
                  type="button"
                  onClick={() =>
                    setElapsedSheetEventId(String(selectedEventObj.id))
                  }
                  className="w-full sm:w-auto px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                >
                  Open Attendance Sheet
                </button>
              )}
              {selectedEventObj?.qr_token && (
                <button
                  type="button"
                  onClick={() => onCopyUsherCheckInLink(selectedEventObj)}
                  className="w-full sm:w-auto px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                >
                  Copy Usher Check-In Link
                </button>
              )}
              <select
                value={selectedEventId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  onSelectEvent(nextId);
                  const found = sortedEvents.find(
                    (item) => String(item.id) === String(nextId)
                  );
                  if (found && hasEventElapsed(found)) {
                    setElapsedSheetEventId(String(found.id));
                  } else {
                    setElapsedSheetEventId("");
                    onClearOpenAttendanceSheet?.();
                  }
                }}
                className="w-full sm:w-auto border border-slate-200 rounded-lg px-3 py-1.5 text-sm bg-white"
              >
                {checkInSelectEvents.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} ({ev.event_date})
                  </option>
                ))}
              </select>
              {sortedEvents.length > RECENT_EVENTS_LIMIT && (
                <button
                  type="button"
                  onClick={() => setShowAllEventsInSelect((v) => !v)}
                  className="w-full sm:w-auto px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs hover:bg-slate-50"
                >
                  {showAllEventsInSelect
                    ? "Recent Only"
                    : `All (${sortedEvents.length})`}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-4 pt-3 border-t border-slate-100">
            {/* Row 1: QR Code Check-In */}
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-900">
                  QR Code Check-In
                </label>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setScannerInputOpen((v) => !v)}
                    className="flex-1 sm:flex-initial px-2.5 py-1.5 sm:py-1 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50"
                  >
                    {scannerInputOpen
                      ? "Hide Scanner Input"
                      : "Scanner / Payload"}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleQrCamera}
                    className="flex-1 sm:flex-initial px-3 py-1.5 sm:py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    {qrCameraOpen ? "Close Camera" : "Scan with Camera"}
                  </button>
                </div>
              </div>

              <CameraQrScanner
                active={qrCameraOpen}
                onDetected={onSubmitScannedQrPayload}
                onStop={onToggleQrCamera}
              />

              {showQrInputBar && (
                <form
                  onSubmit={onScanMemberQr}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    value={memberQrPayloadInput}
                    onChange={(e) => onChangeMemberQrPayloadInput(e.target.value)}
                    placeholder="Camera auto-fills or use scanner..."
                    className="w-full sm:flex-1 border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white"
                  />
                  <div className="flex gap-2">
                    <select
                      value={scanStatus}
                      onChange={(e) => onChangeScanStatus(e.target.value)}
                      className="flex-1 sm:flex-initial border border-slate-200 rounded-lg px-2.5 py-2 sm:py-1.5 text-xs bg-white"
                    >
                      <option value="present">Present</option>
                      <option value="late">Late</option>
                      <option value="excused">Excused</option>
                    </select>
                    <button
                      type="submit"
                      className="flex-1 sm:flex-initial px-3.5 py-2 sm:py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 shrink-0"
                    >
                      Check In
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Row 2: Manual Attendance Check-In */}
            <form
              onSubmit={handleManualFormSubmit}
              className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 sm:p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-900">
                  Manual Attendance Check-In
                </label>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setManualCheckInMode("member")}
                    className={`px-2.5 py-0.5 rounded-md font-medium ${
                      manualCheckInMode === "member"
                        ? "bg-emerald-700 text-white"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    Member
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualCheckInMode("guest")}
                    className={`px-2.5 py-0.5 rounded-md font-medium ${
                      manualCheckInMode === "guest"
                        ? "bg-sky-700 text-white"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    Guest
                  </button>
                </div>
              </div>

              {manualCheckInMode === "guest" ? (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    required
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Guest full name *"
                    className="w-full sm:flex-1 border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white"
                  />
                  <input
                    type="text"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="Phone (optional)"
                    className="w-full sm:w-44 border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white"
                  />
                  <div className="flex gap-2">
                    <select
                      value={manualStatus}
                      onChange={(e) => onChangeManualStatus(e.target.value)}
                      className="flex-1 sm:flex-initial border border-slate-200 rounded-lg px-2.5 py-2 sm:py-1.5 text-xs bg-white"
                    >
                      <option value="present">Present</option>
                      <option value="late">Late</option>
                      <option value="excused">Excused</option>
                    </select>
                    <button
                      type="submit"
                      className="flex-1 sm:flex-initial px-3.5 py-2 sm:py-1.5 rounded-lg bg-sky-700 text-white text-xs font-medium hover:bg-sky-800 shrink-0"
                    >
                      Check In Guest
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={manualMemberId}
                    onChange={(e) => onChangeManualMemberId(e.target.value)}
                    className="w-full sm:flex-1 border border-slate-200 rounded-lg px-3 py-2 sm:py-1.5 text-xs bg-white"
                  >
                    {(members || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {formatMemberFullName(m)}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <select
                      value={manualStatus}
                      onChange={(e) => onChangeManualStatus(e.target.value)}
                      className="flex-1 sm:flex-initial border border-slate-200 rounded-lg px-2.5 py-2 sm:py-1.5 text-xs bg-white"
                    >
                      <option value="present">Present</option>
                      <option value="late">Late</option>
                      <option value="excused">Excused</option>
                    </select>
                    <button
                      type="submit"
                      className="flex-1 sm:flex-initial px-3.5 py-2 sm:py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 shrink-0"
                    >
                      Record
                    </button>
                  </div>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {renderPersonalAttendanceSection()}

      {!isPastView && isGlobalAdmin && (
        <div className="bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 space-y-3 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-base text-slate-900">
                Attendance Tracking & Truancy Follow-Up
              </h3>
              <p className="text-xs text-slate-600">
                Active members who missed consecutive events and need follow-up.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-600">Missed streak ≥</label>
              <select
                value={truancyStreakFilter}
                onChange={(e) =>
                  onChangeTruancyStreakFilter(Number(e.target.value))
                }
                className="border border-slate-200 rounded-lg px-2.5 py-1.5 sm:py-1 text-xs bg-white"
              >
                <option value={1}>1 event</option>
                <option value={2}>2 events</option>
                <option value={3}>3 events</option>
                <option value={4}>4+ events</option>
              </select>
            </div>
          </div>

          {(truantMembers || []).length === 0 ? (
            <p className="text-sm text-slate-500 py-2">
              No truant members match a streak of {truancyStreakFilter} or more
              missed events.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {truantMembers.map((tm) => (
                <div
                  key={tm.member_id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-medium text-slate-900">
                      {tm.full_name}
                    </span>
                    <span className="text-xs text-slate-600 ml-2">
                      {tm.phone}
                    </span>
                    <span className="ml-2 text-xs font-medium px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                      Missed {tm.missed_streak} in a row
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      Last attended:{" "}
                      {tm.last_attended_date || "No prior check-in"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onFollowUpTruantMember(tm)}
                    className="w-full sm:w-auto px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                  >
                    Follow Up (Welfare)
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}