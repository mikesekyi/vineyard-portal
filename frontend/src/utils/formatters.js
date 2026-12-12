export function parseEventStartDateTime(eventDateStr, startTimeStr) {
  if (!eventDateStr) return null;
  const parts = String(eventDateStr).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [year, month, day] = parts;

  let hours = 23;
  let minutes = 59;
  if (startTimeStr && String(startTimeStr).trim()) {
    const rawTime = String(startTimeStr).trim();
    const match = rawTime.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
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

export function getEventElapsedCutoff(ev) {
  if (!ev?.event_date) return null;
  const parts = String(ev.event_date).slice(0, 10).split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [year, month, day] = parts;

  let startHour = null;
  if (ev.start_time && String(ev.start_time).trim()) {
    const rawTime = String(ev.start_time).trim();
    const match = rawTime.match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (match) {
      let h = parseInt(match[1], 10);
      const meridiem = (match[3] || "").toUpperCase();
      if (meridiem === "PM" && h < 12) h += 12;
      if (meridiem === "AM" && h === 12) h = 0;
      if (h >= 0 && h <= 23) startHour = h;
    }
  }

  // Evening programs starting at 6:00 PM (18:00) or later elapse at 23:59:59.999 the next day
  const dayOffset = startHour !== null && startHour >= 18 ? 1 : 0;
  return new Date(year, month - 1, day + dayOffset, 23, 59, 59, 999);
}

export function parseEventDateTime(eventDateStr, startTimeStr) {
  return getEventElapsedCutoff({ event_date: eventDateStr, start_time: startTimeStr });
}

export function hasEventElapsed(ev) {
  const cutoff = getEventElapsedCutoff(ev);
  if (!cutoff) return false;
  return Date.now() > cutoff.getTime();
}

export function sortEventsNewestFirst(list) {
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
    const da = parseEventStartDateTime(a?.event_date, a?.start_time)?.getTime() || 0;
    const db = parseEventStartDateTime(b?.event_date, b?.start_time)?.getTime() || 0;
    if (db !== da) return db - da;
    const ca = a?.created_at ? new Date(a.created_at).getTime() : 0;
    const cb = b?.created_at ? new Date(b.created_at).getTime() : 0;
    return cb - ca;
  });
}

export function sortMembersAlphabetically(list) {
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
    const nameA = `${a?.first_name || ""} ${a?.last_name || ""} ${a?.full_name || ""}`
      .trim()
      .toLowerCase();
    const nameB = `${b?.first_name || ""} ${b?.last_name || ""} ${b?.full_name || ""}`
      .trim()
      .toLowerCase();
    return nameA.localeCompare(nameB);
  });
}