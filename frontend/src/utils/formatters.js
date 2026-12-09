export function parseEventDateTime(eventDateStr, startTimeStr) {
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

export function hasEventElapsed(ev) {
  const dt = parseEventDateTime(ev?.event_date, ev?.start_time);
  if (!dt) return false;
  return Date.now() > dt.getTime();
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