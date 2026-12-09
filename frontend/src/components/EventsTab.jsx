import React, { useMemo } from "react";
import { hasEventElapsed, sortEventsNewestFirst } from "../utils/formatters";
import CameraQrScanner from "./CameraQrScanner";

export default function EventsTab({
  events,
  memberAttendanceByEventId,
  isStaffCheckInOperator,
  canWriteEvents,
  isGlobalAdmin,
  branchNameById,
  attendanceMsg,
  onOpenCreateEventModal,
  selectedEventId,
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
  const sortedEvents = useMemo(() => sortEventsNewestFirst(events), [events]);

  const filteredAttendees = useMemo(() => {
    return (eventAttendance || []).filter((rec) => {
      if (attendeeStatusFilter && rec.status !== attendeeStatusFilter) return false;
      if (attendeeSearch.trim()) {
        const q = attendeeSearch.trim().toLowerCase();
        const nameMatch = (rec.member_name || "").toLowerCase().includes(q);
        const phoneMatch = (rec.member_phone || "").toLowerCase().includes(q);
        if (!nameMatch && !phoneMatch) return false;
      }
      return true;
    });
  }, [eventAttendance, attendeeSearch, attendeeStatusFilter]);

  if (!isStaffCheckInOperator) {
    return (
      <section className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Events</h2>
          <p className="text-sm text-emerald-800/80">
            Upcoming and past church events. Your attendance updates automatically to Attended or
            Missed once an event&apos;s date and time pass.
          </p>
        </div>

        <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
              <tr>
                <th className="py-3 px-4 whitespace-nowrap">Event</th>
                <th className="py-3 px-4 whitespace-nowrap">Date & Time</th>
                <th className="py-3 px-4 whitespace-nowrap">Type</th>
                <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">My Attendance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-emerald-50">
              {sortedEvents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-4 text-center text-emerald-800/70">
                    No events scheduled yet.
                  </td>
                </tr>
              ) : (
                sortedEvents.map((ev) => {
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
                    badgeLabel = recordedStatus === "late" ? "Attended (Late)" : "Attended";
                    badgeClass = "bg-emerald-100 text-emerald-900";
                  } else if (recordedStatus === "excused") {
                    badgeLabel = "Excused";
                    badgeClass = "bg-amber-50 text-amber-800";
                  } else if (elapsed) {
                    badgeLabel = "Missed";
                    badgeClass = "bg-rose-50 text-rose-700";
                  }

                  return (
                    <tr key={ev.id} className="hover:bg-emerald-50/40">
                      <td className="py-3 px-4 font-medium whitespace-nowrap">{ev.title}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {ev.event_date}
                        {ev.start_time ? ` • ${ev.start_time}` : ""}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">{ev.event_type}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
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
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-emerald-950">Events & Attendance</h2>
          <p className="text-sm text-emerald-800/80">
            View scheduled events (newest first), scan member QR codes with front/back camera, share
            usher check-in links, and follow up on truant members.
          </p>
        </div>
        {canWriteEvents && (
          <button
            type="button"
            onClick={() => onOpenCreateEventModal("", "")}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700"
          >
            Create Event
          </button>
        )}
      </div>

      {attendanceMsg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm break-all">
          {attendanceMsg}
        </div>
      )}

      <div className="bg-white rounded-xl border border-emerald-100 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-emerald-50/70 border-b border-emerald-100 text-xs text-emerald-900">
            <tr>
              <th className="py-3 px-4 whitespace-nowrap">Event</th>
              <th className="py-3 px-4 whitespace-nowrap">Date</th>
              <th className="py-3 px-4 whitespace-nowrap">Type</th>
              <th className="py-3 px-4 whitespace-nowrap">Branch</th>
              <th className="py-3 px-4 text-right whitespace-nowrap">Attendance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-emerald-50">
            {sortedEvents.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 px-4 text-center text-emerald-800/70">
                  No events scheduled yet.
                </td>
              </tr>
            ) : (
              sortedEvents.map((ev) => (
                <tr
                  key={ev.id}
                  onClick={() => onSelectEvent(String(ev.id))}
                  className={`cursor-pointer hover:bg-emerald-50/40 ${
                    String(selectedEventId) === String(ev.id) ? "bg-emerald-50/60" : ""
                  }`}
                >
                  <td className="py-3 px-4 font-medium whitespace-nowrap">{ev.title}</td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {ev.event_date}
                    {ev.start_time ? ` • ${ev.start_time}` : ""}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">{ev.event_type}</td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {branchNameById[String(ev.branch_id)] || "—"}
                  </td>
                  <td className="py-3 px-4 text-right font-semibold whitespace-nowrap">
                    {ev.attendance_count ?? 0}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selectedEventId && (
        <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-base text-emerald-950">
              Event Check-In & Attendees ({(eventAttendance || []).length})
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {selectedEventObj?.qr_token && (
                <button
                  type="button"
                  onClick={() => onCopyUsherCheckInLink(selectedEventObj)}
                  className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100"
                >
                  Copy Usher Check-In Link
                </button>
              )}
              <select
                value={selectedEventId}
                onChange={(e) => onSelectEvent(e.target.value)}
                className="border border-emerald-200 rounded-lg px-3 py-1.5 text-sm"
              >
                {sortedEvents.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} ({ev.event_date})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-emerald-100">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-emerald-900">
                  QR Code Check-In
                </label>
                <button
                  type="button"
                  onClick={onToggleQrCamera}
                  className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
                >
                  {qrCameraOpen ? "Close Camera" : "Scan with Camera"}
                </button>
              </div>

              <CameraQrScanner
                active={qrCameraOpen}
                onDetected={onSubmitScannedQrPayload}
                onStop={onToggleQrCamera}
              />

              <form onSubmit={onScanMemberQr} className="flex gap-2">
                <input
                  type="text"
                  value={memberQrPayloadInput}
                  onChange={(e) => onChangeMemberQrPayloadInput(e.target.value)}
                  placeholder="Camera auto-fills or use scanner..."
                  className="flex-1 border border-emerald-200 rounded-lg px-3 py-1.5 text-xs"
                />
                <select
                  value={scanStatus}
                  onChange={(e) => onChangeScanStatus(e.target.value)}
                  className="border border-emerald-200 rounded-lg px-2 py-1.5 text-xs"
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="excused">Excused</option>
                </select>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                >
                  Check In
                </button>
              </form>
            </div>

            <form onSubmit={onRecordManualAttendance} className="space-y-2">
              <label className="block text-xs font-medium text-emerald-900">
                Manual Attendance Check-In
              </label>
              <div className="flex gap-2">
                <select
                  value={manualMemberId}
                  onChange={(e) => onChangeManualMemberId(e.target.value)}
                  className="flex-1 border border-emerald-200 rounded-lg px-2 py-1.5 text-xs"
                >
                  {(members || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.first_name} {m.last_name}
                    </option>
                  ))}
                </select>
                <select
                  value={manualStatus}
                  onChange={(e) => onChangeManualStatus(e.target.value)}
                  className="border border-emerald-200 rounded-lg px-2 py-1.5 text-xs"
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="excused">Excused</option>
                </select>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                >
                  Record
                </button>
              </div>
            </form>
          </div>

          <div className="border-t border-emerald-100 pt-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-900">
                Event Attendees ({filteredAttendees.length})
              </span>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={attendeeSearch}
                  onChange={(e) => onChangeAttendeeSearch(e.target.value)}
                  placeholder="Search attendee name or phone..."
                  className="border border-emerald-200 rounded-lg px-2.5 py-1 text-xs"
                />
                <select
                  value={attendeeStatusFilter}
                  onChange={(e) => onChangeAttendeeStatusFilter(e.target.value)}
                  className="border border-emerald-200 rounded-lg px-2 py-1 text-xs"
                >
                  <option value="">All Statuses</option>
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="excused">Excused</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-emerald-50 text-sm">
              {filteredAttendees.length === 0 ? (
                <p className="py-3 text-emerald-800/70">
                  No attendance records for this event yet.
                </p>
              ) : (
                filteredAttendees.map((rec) => (
                  <div key={rec.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-medium">{rec.member_name}</span>
                      {rec.member_phone && (
                        <span className="text-xs text-emerald-800 ml-2">{rec.member_phone}</span>
                      )}
                      <span className="text-xs text-emerald-700 ml-2">
                        {rec.check_in_method} • {rec.status}
                      </span>
                    </div>
                    <span className="text-xs text-emerald-700">{rec.checked_in_at}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {isGlobalAdmin && (
        <div className="bg-white rounded-xl border border-emerald-100 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-base text-emerald-950">
                Attendance Tracking & Truancy Follow-Up
              </h3>
              <p className="text-xs text-emerald-800/80">
                Active members who missed consecutive events and need follow-up.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-emerald-800">Missed streak ≥</label>
              <select
                value={truancyStreakFilter}
                onChange={(e) => onChangeTruancyStreakFilter(Number(e.target.value))}
                className="border border-emerald-200 rounded-lg px-2.5 py-1 text-xs bg-white"
              >
                <option value={1}>1 event</option>
                <option value={2}>2 events</option>
                <option value={3}>3 events</option>
                <option value={4}>4+ events</option>
              </select>
            </div>
          </div>

          {(truantMembers || []).length === 0 ? (
            <p className="text-sm text-emerald-800/70 py-2">
              No truant members match a streak of {truancyStreakFilter} or more missed events.
            </p>
          ) : (
            <div className="divide-y divide-emerald-50 text-sm">
              {truantMembers.map((tm) => (
                <div
                  key={tm.member_id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <span className="font-medium text-emerald-950">{tm.full_name}</span>
                    <span className="text-xs text-emerald-800 ml-2">{tm.phone}</span>
                    <span className="ml-2 text-xs font-medium px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                      Missed {tm.missed_streak} in a row
                    </span>
                    <span className="block text-xs text-emerald-700 mt-0.5">
                      Last attended: {tm.last_attended_date || "No prior check-in"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onFollowUpTruantMember(tm)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700"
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