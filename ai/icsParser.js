const WINDOWS_TO_IANA = {
  utc: "UTC",
  "coordinated universal time": "UTC",
  "gmt standard time": "Europe/London",
  "greenwich standard time": "Atlantic/Reykjavik",
  "w. europe standard time": "Europe/Berlin",
  "romance standard time": "Europe/Paris",
  "central europe standard time": "Europe/Budapest",
  "india standard time": "Asia/Kolkata",
  "eastern standard time": "America/New_York",
  "central standard time": "America/Chicago",
  "mountain standard time": "America/Denver",
  "pacific standard time": "America/Los_Angeles",
  "alaskan standard time": "America/Anchorage",
  "tokyo standard time": "Asia/Tokyo",
  "china standard time": "Asia/Shanghai",
  "singapore standard time": "Asia/Singapore",
  "aus eastern standard time": "Australia/Sydney",
};

const BYDAY_MAP = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

function toLocalDateKey(date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function toLocalHHMM(date) {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function unescapeIcsText(value = "") {
  return String(value || "")
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .replace(/\s+/g, " ")
    .trim();
}

function unfoldIcsLines(rawText = "") {
  const normalized = String(rawText || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  return normalized.replace(/\n[ \t]/g, "").split("\n");
}

function findUnquotedColonIndex(line) {
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ":" && !inQuotes) return i;
  }
  return -1;
}

function parseIcsLine(line) {
  const colonIdx = findUnquotedColonIndex(line);
  if (colonIdx <= 0) return null;

  const left = line.slice(0, colonIdx);
  const value = line.slice(colonIdx + 1);
  const segments = left.split(";");
  const name = segments[0].trim().toUpperCase();
  const params = {};

  for (let i = 1; i < segments.length; i += 1) {
    const eqIdx = segments[i].indexOf("=");
    if (eqIdx <= 0) continue;
    const pKey = segments[i].slice(0, eqIdx).trim().toUpperCase();
    const pVal = segments[i]
      .slice(eqIdx + 1)
      .trim()
      .replace(/^"(.*)"$/, "$1");
    params[pKey] = pVal;
  }

  return { name, params, value };
}

function resolveTimezoneName(tzid) {
  if (!tzid) return null;
  const clean = String(tzid)
    .trim()
    .replace(/^"(.*)"$/, "$1");
  const mapped = WINDOWS_TO_IANA[clean.toLowerCase()];
  return mapped || clean;
}

function getZonedDateTimeEpoch(year, month, day, hour, minute, second, tzid) {
  const resolvedTz = resolveTimezoneName(tzid);
  if (!resolvedTz) {
    return new Date(year, month - 1, day, hour, minute, second).getTime();
  }

  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: resolvedTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });

    const targetUtc = Date.UTC(year, month - 1, day, hour, minute, second);
    let guess = targetUtc;

    for (let pass = 0; pass < 2; pass += 1) {
      const parts = Object.fromEntries(
        formatter
          .formatToParts(new Date(guess))
          .filter((p) => p.type !== "literal")
          .map((p) => [p.type, Number(p.value)])
      );
      const renderedHour = parts.hour === 24 ? 0 : parts.hour;
      const renderedUtc = Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        renderedHour,
        parts.minute,
        parts.second
      );
      guess += targetUtc - renderedUtc;
    }

    return guess;
  } catch {
    return new Date(year, month - 1, day, hour, minute, second).getTime();
  }
}

function parseIcsDateValue(rawValue, params = {}) {
  const clean = String(rawValue || "").trim();
  const dateOnlyMatch = clean.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnlyMatch || params.VALUE === "DATE") {
    const m = clean.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    return {
      isAllDay: true,
      date: new Date(year, month - 1, day, 0, 0, 0, 0),
    };
  }

  const dtMatch = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i);
  if (!dtMatch) return null;

  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  const second = Number(dtMatch[6]);
  const isUtc = Boolean(dtMatch[7]);

  if (isUtc) {
    return {
      isAllDay: false,
      date: new Date(Date.UTC(year, month - 1, day, hour, minute, second)),
    };
  }

  const epoch = getZonedDateTimeEpoch(year, month, day, hour, minute, second, params.TZID);
  return {
    isAllDay: false,
    date: new Date(epoch),
  };
}

function parseIcsDurationMs(rawDuration = "") {
  const match = String(rawDuration || "")
    .trim()
    .match(/^(-)?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!match) return null;
  const sign = match[1] ? -1 : 1;
  const weeks = Number(match[2] || 0);
  const days = Number(match[3] || 0);
  const hours = Number(match[4] || 0);
  const mins = Number(match[5] || 0);
  const secs = Number(match[6] || 0);
  const totalSec = (((weeks * 7 + days) * 24 + hours) * 60 + mins) * 60 + secs;
  return sign * totalSec * 1000;
}

function parseRRule(rawRule = "") {
  const out = {};
  for (const part of String(rawRule || "").split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = part.slice(0, eq).trim().toUpperCase();
    const v = part
      .slice(eq + 1)
      .trim()
      .toUpperCase();
    out[k] = v;
  }
  return out;
}

function addMonthsClamped(date, months) {
  const next = new Date(date.getTime());
  const origDay = next.getDate();
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  const maxDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(origDay, maxDay));
  return next;
}

function parseByDaySpecs(rawByDay) {
  if (!rawByDay) return null;
  const specs = rawByDay
    .split(",")
    .map((token) => {
      const m = String(token || "")
        .trim()
        .match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/i);
      if (!m) return null;
      const dow = BYDAY_MAP[m[2].toUpperCase()];
      if (dow === undefined) return null;
      const ordinal = m[1] !== undefined ? Number(m[1]) : null;
      return { dow, ordinal: Number.isInteger(ordinal) && ordinal !== 0 ? ordinal : null };
    })
    .filter(Boolean);
  return specs.length > 0 ? specs : null;
}

function getMonthlyByDayDates(year, month, specs, hours, minutes, seconds) {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const matchedDays = new Set();

  for (const spec of specs) {
    const matching = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      if (new Date(year, month, day).getDay() === spec.dow) {
        matching.push(day);
      }
    }
    if (spec.ordinal === null) {
      for (const day of matching) matchedDays.add(day);
    } else if (spec.ordinal > 0 && spec.ordinal <= matching.length) {
      matchedDays.add(matching[spec.ordinal - 1]);
    } else if (spec.ordinal < 0) {
      const idx = matching.length + spec.ordinal;
      if (idx >= 0 && idx < matching.length) matchedDays.add(matching[idx]);
    }
  }

  return [...matchedDays]
    .sort((a, b) => a - b)
    .map((day) => new Date(year, month, day, hours, minutes, seconds, 0));
}

function expandRRuleOccurrences({ dtStart, rrule, isAllDay, windowEnd }) {
  if (!rrule || !rrule.FREQ) {
    return [dtStart];
  }

  const freq = rrule.FREQ;
  const interval = Math.max(1, Number(rrule.INTERVAL || 1));
  const count = rrule.COUNT ? Math.max(1, Number(rrule.COUNT)) : null;
  const untilParsed = rrule.UNTIL ? parseIcsDateValue(rrule.UNTIL) : null;
  let untilMs = untilParsed ? untilParsed.date.getTime() : windowEnd.getTime();
  if (untilParsed?.isAllDay) {
    untilMs = new Date(
      untilParsed.date.getFullYear(),
      untilParsed.date.getMonth(),
      untilParsed.date.getDate(),
      23,
      59,
      59,
      999
    ).getTime();
  }
  const hardEndMs = Math.min(windowEnd.getTime(), untilMs);
  const byDaySpecs = parseByDaySpecs(rrule.BYDAY);

  const hours = isAllDay ? 0 : dtStart.getHours();
  const minutes = isAllDay ? 0 : dtStart.getMinutes();
  const seconds = isAllDay ? 0 : dtStart.getSeconds();

  const occurrences = [];
  const maxIterations = 20_000;

  if (freq === "WEEKLY" && byDaySpecs) {
    const startSunday = new Date(
      dtStart.getFullYear(),
      dtStart.getMonth(),
      dtStart.getDate() - dtStart.getDay(),
      hours,
      minutes,
      seconds,
      0
    );
    const sortedDays = [...new Set(byDaySpecs.map((s) => s.dow))].sort((a, b) => a - b);

    let weekIndex = 0;
    while (weekIndex < maxIterations) {
      const weekBase = new Date(
        startSunday.getFullYear(),
        startSunday.getMonth(),
        startSunday.getDate() + weekIndex * interval * 7,
        hours,
        minutes,
        seconds,
        0
      );
      if (weekBase.getTime() > hardEndMs) break;

      for (const dow of sortedDays) {
        const cand = new Date(
          weekBase.getFullYear(),
          weekBase.getMonth(),
          weekBase.getDate() + dow,
          hours,
          minutes,
          seconds,
          0
        );
        if (cand.getTime() < dtStart.getTime()) continue;
        if (cand.getTime() > hardEndMs) return occurrences;
        occurrences.push(cand);
        if (count && occurrences.length >= count) return occurrences;
      }
      weekIndex += 1;
    }
    return occurrences;
  }

  if (freq === "MONTHLY" && byDaySpecs) {
    const startYear = dtStart.getFullYear();
    const startMonth = dtStart.getMonth();
    for (let step = 0; step < maxIterations; step += 1) {
      const monthAnchor = new Date(
        startYear,
        startMonth + step * interval,
        1,
        hours,
        minutes,
        seconds,
        0
      );
      if (monthAnchor.getTime() > hardEndMs) break;

      const candidates = getMonthlyByDayDates(
        monthAnchor.getFullYear(),
        monthAnchor.getMonth(),
        byDaySpecs,
        hours,
        minutes,
        seconds
      );
      for (const cand of candidates) {
        if (cand.getTime() < dtStart.getTime()) continue;
        if (cand.getTime() > hardEndMs) return occurrences;
        occurrences.push(cand);
        if (count && occurrences.length >= count) return occurrences;
      }
    }
    return occurrences;
  }

  const dailyByDaySet =
    freq === "DAILY" && byDaySpecs ? new Set(byDaySpecs.map((s) => s.dow)) : null;
  let cursor = new Date(
    dtStart.getFullYear(),
    dtStart.getMonth(),
    dtStart.getDate(),
    hours,
    minutes,
    seconds,
    0
  );
  for (let i = 0; i < maxIterations; i += 1) {
    if (cursor.getTime() > hardEndMs) break;
    if (!dailyByDaySet || dailyByDaySet.has(cursor.getDay())) {
      occurrences.push(new Date(cursor.getTime()));
      if (count && occurrences.length >= count) break;
    }

    if (freq === "DAILY") {
      cursor = new Date(
        cursor.getFullYear(),
        cursor.getMonth(),
        cursor.getDate() + interval,
        hours,
        minutes,
        seconds,
        0
      );
    } else if (freq === "WEEKLY") {
      cursor = new Date(
        cursor.getFullYear(),
        cursor.getMonth(),
        cursor.getDate() + interval * 7,
        hours,
        minutes,
        seconds,
        0
      );
    } else if (freq === "MONTHLY") {
      cursor = addMonthsClamped(cursor, interval);
    } else if (freq === "YEARLY") {
      cursor = addMonthsClamped(cursor, interval * 12);
    } else {
      break;
    }

    if (isAllDay) {
      cursor.setHours(0, 0, 0, 0);
    }
  }

  return occurrences;
}

function sliceTimedEventIntoLocalDays({
  startDateObj,
  endDateObj,
  isAllDay = false,
  summary = "Calendar Event",
  location = "",
  externalId = null,
  calendarId = null,
  windowStart,
  windowEnd,
}) {
  if (!(startDateObj instanceof Date) || Number.isNaN(startDateObj.getTime())) return [];
  if (!(endDateObj instanceof Date) || Number.isNaN(endDateObj.getTime())) return [];
  if (endDateObj.getTime() <= startDateObj.getTime()) return [];
  if (
    endDateObj.getTime() <= windowStart.getTime() ||
    startDateObj.getTime() > windowEnd.getTime()
  ) {
    return [];
  }

  const clampedStartMs = Math.max(startDateObj.getTime(), windowStart.getTime());
  // Exclusive end instant minus 1ms prevents midnight-ending events from bleeding onto the next day
  const inclusiveEndMs = Math.min(endDateObj.getTime() - 1, windowEnd.getTime());
  if (inclusiveEndMs < clampedStartMs) return [];

  const firstDay = new Date(clampedStartMs);
  firstDay.setHours(0, 0, 0, 0);
  const lastDay = new Date(inclusiveEndMs);
  lastDay.setHours(0, 0, 0, 0);

  const label =
    String(summary || "Calendar Event")
      .trim()
      .slice(0, 140) || "Calendar Event";
  const baseNotes = [isAllDay ? "All day" : null, location ? String(location).trim() : null]
    .filter(Boolean)
    .join(" · ");

  const segments = [];
  const cursor = new Date(firstDay.getTime());
  while (cursor.getTime() <= lastDay.getTime()) {
    const dayStart = new Date(cursor.getTime());
    const dayEnd = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate(),
      23,
      59,
      59,
      999
    );

    const segStartMs = Math.max(startDateObj.getTime(), dayStart.getTime());
    const segEndMs = Math.min(endDateObj.getTime(), dayEnd.getTime());

    let startTime = toLocalHHMM(new Date(segStartMs));
    let endTime =
      segEndMs >= dayEnd.getTime() ||
      (new Date(segEndMs).getHours() === 0 &&
        new Date(segEndMs).getMinutes() === 0 &&
        segEndMs > dayStart.getTime())
        ? "23:59"
        : toLocalHHMM(new Date(segEndMs));

    if (isAllDay) {
      startTime = "00:00";
      endTime = "23:59";
    }

    if (endTime > startTime) {
      const eventDate = toLocalDateKey(dayStart);
      segments.push({
        label,
        startTime,
        endTime,
        eventDate,
        notes: baseNotes || null,
        externalId: externalId ? `${externalId}:${eventDate}` : null,
        calendarId: calendarId || null,
      });
    }

    cursor.setDate(cursor.getDate() + 1);
  }

  return segments;
}

function parseIcsEvents(
  rawIcsText = "",
  { windowStart = null, windowEnd = null, calendarId = "ics" } = {}
) {
  const startBound = windowStart
    ? new Date(windowStart)
    : (() => {
        const d = new Date();
        d.setHours(0, 0, 0, 0);
        return d;
      })();
  const endBound = windowEnd
    ? new Date(windowEnd)
    : (() => {
        const d = new Date(startBound.getTime());
        d.setDate(d.getDate() + 6);
        d.setHours(23, 59, 59, 999);
        return d;
      })();

  const lines = unfoldIcsLines(rawIcsText);
  const rawEvents = [];
  let current = null;
  let insideAlarm = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed === "BEGIN:VEVENT") {
      current = { exdates: [] };
      insideAlarm = false;
      continue;
    }
    if (trimmed === "END:VEVENT") {
      if (current) rawEvents.push(current);
      current = null;
      insideAlarm = false;
      continue;
    }
    if (!current) continue;
    if (trimmed === "BEGIN:VALARM") {
      insideAlarm = true;
      continue;
    }
    if (trimmed === "END:VALARM") {
      insideAlarm = false;
      continue;
    }
    if (insideAlarm) continue;

    const prop = parseIcsLine(line);
    if (!prop) continue;

    if (prop.name === "UID") current.uid = prop.value.trim();
    else if (prop.name === "SUMMARY") current.summary = unescapeIcsText(prop.value);
    else if (prop.name === "LOCATION") current.location = unescapeIcsText(prop.value);
    else if (prop.name === "STATUS") current.status = prop.value.trim().toUpperCase();
    else if (prop.name === "TRANSP") current.transp = prop.value.trim().toUpperCase();
    else if (prop.name === "RRULE") current.rrule = parseRRule(prop.value);
    else if (prop.name === "DURATION") current.durationMs = parseIcsDurationMs(prop.value);
    else if (prop.name === "DTSTART") current.dtStart = parseIcsDateValue(prop.value, prop.params);
    else if (prop.name === "DTEND") current.dtEnd = parseIcsDateValue(prop.value, prop.params);
    else if (prop.name === "RECURRENCE-ID") {
      current.recurrenceId = parseIcsDateValue(prop.value, prop.params);
    } else if (prop.name === "EXDATE") {
      for (const item of prop.value.split(",")) {
        const parsedEx = parseIcsDateValue(item, prop.params);
        if (parsedEx) current.exdates.push(parsedEx);
      }
    }
  }

  // Group overrides by UID so RECURRENCE-ID replaces or cancels base RRULE occurrences
  const overridesByUid = new Map();
  for (const ev of rawEvents) {
    if (ev.uid && ev.recurrenceId) {
      if (!overridesByUid.has(ev.uid)) overridesByUid.set(ev.uid, new Set());
      const recKey = ev.recurrenceId.isAllDay
        ? toLocalDateKey(ev.recurrenceId.date)
        : String(ev.recurrenceId.date.getTime());
      overridesByUid.get(ev.uid).add(recKey);
    }
  }

  const results = [];
  for (const ev of rawEvents) {
    if (!ev.dtStart) continue;
    if (ev.status === "CANCELLED") continue;
    if (ev.transp === "TRANSPARENT") continue;

    const isAllDay = ev.dtStart.isAllDay;
    let durationMs = ev.dtEnd
      ? ev.dtEnd.date.getTime() - ev.dtStart.date.getTime()
      : (ev.durationMs ?? (isAllDay ? 86_400_000 : 3_600_000));
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      durationMs = isAllDay ? 86_400_000 : 3_600_000;
    }

    const exdateKeys = new Set(
      ev.exdates.map((ex) => (ex.isAllDay ? toLocalDateKey(ex.date) : String(ex.date.getTime())))
    );
    const uidOverrides = !ev.recurrenceId && ev.uid ? overridesByUid.get(ev.uid) : null;

    const occStarts = ev.rrule
      ? expandRRuleOccurrences({
          dtStart: ev.dtStart.date,
          rrule: ev.rrule,
          isAllDay,
          windowEnd: endBound,
        })
      : [ev.dtStart.date];

    for (const occStart of occStarts) {
      const occKey = isAllDay ? toLocalDateKey(occStart) : String(occStart.getTime());
      if (exdateKeys.has(occKey)) continue;
      if (uidOverrides && uidOverrides.has(occKey)) continue;

      const allDaySpanDays = Math.max(1, Math.round(durationMs / 86_400_000));
      const occEnd = isAllDay
        ? new Date(
            occStart.getFullYear(),
            occStart.getMonth(),
            occStart.getDate() + allDaySpanDays,
            0,
            0,
            0,
            0
          )
        : new Date(occStart.getTime() + durationMs);
      const baseExtId = ev.uid ? `${ev.uid}:${occStart.getTime()}` : null;

      const segments = sliceTimedEventIntoLocalDays({
        startDateObj: occStart,
        endDateObj: occEnd,
        isAllDay,
        summary: ev.summary || "Calendar Event",
        location: ev.location || "",
        externalId: baseExtId,
        calendarId,
        windowStart: startBound,
        windowEnd: endBound,
      });

      results.push(...segments);
    }
  }

  return results;
}

module.exports = {
  toLocalDateKey,
  toLocalHHMM,
  parseIcsDateValue,
  parseIcsEvents,
  sliceTimedEventIntoLocalDays,
};
