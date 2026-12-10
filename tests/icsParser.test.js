const test = require("node:test");
const assert = require("node:assert/strict");

const { parseIcsEvents, toLocalDateKey } = require("../ai/icsParser");

test("icsParser parses folded VEVENTs, timezones, recurrences, EXDATE, cancellations, and all-day events", () => {
  const base = new Date(2026, 11, 7, 0, 0, 0, 0); // 2026-12-07 (Monday)
  const windowEnd = new Date(2026, 11, 13, 23, 59, 59, 999);

  const sampleIcs = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//LiveOS//Test//EN",
    // Weekly standup on Mon & Wed with folded summary and an EXDATE skipping Wednesday 2026-12-09
    "BEGIN:VEVENT",
    "UID:standup-1",
    "DTSTART:20261207T100000",
    "DTEND:20261207T103000",
    "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=3",
    "EXDATE:20261209T100000",
    "SUMMARY:Engineering Standup\\, Core",
    " location",
    "LOCATION:Zoom Room\\; Link",
    "END:VEVENT",
    // Cancelled event must be skipped
    "BEGIN:VEVENT",
    "UID:cancelled-1",
    "DTSTART:20261207T120000",
    "DTEND:20261207T130000",
    "STATUS:CANCELLED",
    "SUMMARY:Cancelled Sync",
    "END:VEVENT",
    // Transparent ("Free") event must be skipped
    "BEGIN:VEVENT",
    "UID:free-1",
    "DTSTART:20261207T150000",
    "DTEND:20261207T160000",
    "TRANSP:TRANSPARENT",
    "SUMMARY:FYI Birthday Reminder",
    "END:VEVENT",
    // Opaque all-day busy block on Tuesday 2026-12-08
    "BEGIN:VEVENT",
    "UID:offsite-1",
    "DTSTART;VALUE=DATE:20261208",
    "DTEND;VALUE=DATE:20261209",
    "TRANSP:OPAQUE",
    "SUMMARY:Team Offsite",
    "END:VEVENT",
    // Windows TZID timezone conversion check
    "BEGIN:VEVENT",
    "UID:utc-1",
    'DTSTART;TZID="UTC":20261207T140000',
    "DURATION:PT45M",
    "SUMMARY:Global Sync",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const events = parseIcsEvents(sampleIcs, {
    windowStart: base,
    windowEnd,
    calendarId: "test-ics",
  });

  // Standup Mon 12-07 & Mon 12-14? Wait: 12-14 is outside 12-07..12-13, and 12-09 was EXDATE!
  const standups = events.filter((e) => e.label.startsWith("Engineering Standup"));
  assert.strictEqual(standups.length, 1);
  assert.strictEqual(standups[0].eventDate, toLocalDateKey(base));
  assert.strictEqual(standups[0].startTime, "10:00");
  assert.strictEqual(standups[0].endTime, "10:30");
  assert.strictEqual(standups[0].notes, "Zoom Room; Link");

  assert.strictEqual(
    events.some((e) => e.label.includes("Cancelled")),
    false
  );
  assert.strictEqual(
    events.some((e) => e.label.includes("FYI Birthday")),
    false
  );

  const offsite = events.find((e) => e.label === "Team Offsite");
  assert.ok(offsite);
  assert.strictEqual(offsite.eventDate, "2026-12-08");
  assert.strictEqual(offsite.startTime, "00:00");
  assert.strictEqual(offsite.endTime, "23:59");
  assert.ok(offsite.notes.includes("All day"));

  const globalSync = events.find((e) => e.label === "Global Sync");
  assert.ok(globalSync);
  // Check local 45-minute conversion regardless of CI machine timezone
  const expectedStart = new Date(Date.UTC(2026, 11, 7, 14, 0, 0));
  const expectedEnd = new Date(Date.UTC(2026, 11, 7, 14, 45, 0));
  const hhmm = (d) =>
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  assert.strictEqual(globalSync.eventDate, toLocalDateKey(expectedStart));
  assert.strictEqual(globalSync.startTime, hhmm(expectedStart));
  assert.strictEqual(globalSync.endTime, hhmm(expectedEnd));
});
