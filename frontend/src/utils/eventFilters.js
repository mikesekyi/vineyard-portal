export const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000;

export function parseEventDateTime(eventDateStr, startTimeStr) {
  if (!eventDateStr) return null;
  const parts = String(eventDateStr).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [year, month, day] = parts;

  let hours = 23;
  let minutes = 59;
  if (startTimeStr && String(startTimeStr).trim()) {
    const match = String(startTimeStr)
      .trim()
      .match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (match) {
      let h = parseInt(match[1], 10);
      const m = match[2] ? parseInt(match[2], 10) : 0;
      const meridiem = (match[3] || "").toUpperCase();
      if (meridiem === "PM" && h < 12) h += 12;
      if (meridiem === "AM" && h === 12) h = 0;
      hours = h;
      minutes = m;
    }
  }
  return new Date(year, month - 1, day, hours, minutes, 59, 999);
}

export function sortEventsNewestFirst(list) {
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
    const da = parseEventDateTime(a?.event_date, a?.start_time)?.getTime() || 0;
    const db = parseEventDateTime(b?.event_date, b?.start_time)?.getTime() || 0;
    if (db !== da) return db - da;
    const ca = a?.created_at ? new Date(a.created_at).getTime() : 0;
    const cb = b?.created_at ? new Date(b.created_at).getTime() : 0;
    return cb - ca;
  });
}

export function isExpiredOverOneMonth(ev, nowMs = Date.now()) {
  const dt = parseEventDateTime(ev?.event_date, ev?.start_time);
  if (!dt) return false;
  return nowMs - dt.getTime() > ONE_MONTH_MS;
}

export function canUserSeeEvent(
  ev,
  {
    isGlobalAdmin = false,
    assignedDeptIds = new Set(),
    leaderDeptIds = new Set(),
    forAdminGeneralEventsTab = false,
  } = {}
) {
  const deptId = ev?.department_id ? String(ev.department_id) : "";

  if (deptId) {
    if (forAdminGeneralEventsTab && isGlobalAdmin) {
      return false;
    }
    return assignedDeptIds.has(deptId) || leaderDeptIds.has(deptId);
  }

  return true;
}

export function filterVisibleEvents(
  events,
  {
    isGlobalAdmin = false,
    assignedDeptIds = new Set(),
    leaderDeptIds = new Set(),
    forAdminGeneralEventsTab = false,
    includeExpiredOverOneMonth = false,
  } = {}
) {
  const nowMs = Date.now();
  return (Array.isArray(events) ? events : []).filter((ev) => {
    if (
      !canUserSeeEvent(ev, {
        isGlobalAdmin,
        assignedDeptIds,
        leaderDeptIds,
        forAdminGeneralEventsTab,
      })
    ) {
      return false;
    }
    if (!includeExpiredOverOneMonth && isExpiredOverOneMonth(ev, nowMs)) {
      return false;
    }
    return true;
  });
}