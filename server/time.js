// Calendar dates are 'YYYY-MM-DD' strings. Every date question is asked in the learner's own timezone,
// because the deadline passes at midnight where they live (R13).

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return typeof timeZone === 'string' && timeZone.length > 0;
  } catch {
    return false;
  }
}

function isCalendarDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function calendarDateInZone(instant, timeZone) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
}

function dateToUtcMilliseconds(dateText) {
  const [year, month, day] = dateText.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function daysBetween(fromDate, toDate) {
  return Math.round((dateToUtcMilliseconds(toDate) - dateToUtcMilliseconds(fromDate)) / MILLISECONDS_PER_DAY);
}

function addDays(dateText, days) {
  return new Date(dateToUtcMilliseconds(dateText) + days * MILLISECONDS_PER_DAY).toISOString().slice(0, 10);
}

function zoneOffsetMilliseconds(instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(instant);
  const value = (type) => Number(parts.find((part) => part.type === type).value);
  const wallClockAsUtc = Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute'), value('second'));
  return wallClockAsUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

// The instant a calendar date begins (00:00) in a timezone, allowing for daylight-saving shifts.
function startOfDateInZone(dateText, timeZone) {
  const midnightAsUtc = dateToUtcMilliseconds(dateText);
  let instant = midnightAsUtc - zoneOffsetMilliseconds(new Date(midnightAsUtc), timeZone);
  const offsetThen = zoneOffsetMilliseconds(new Date(instant), timeZone);
  instant = midnightAsUtc - offsetThen;
  return new Date(instant);
}

// R13: the deadline passes at midnight at the end of the deadline date.
function deadlineMoment(deadline, timeZone) {
  return startOfDateInZone(addDays(deadline, 1), timeZone);
}

module.exports = {
  isValidTimeZone,
  isCalendarDate,
  calendarDateInZone,
  daysBetween,
  addDays,
  startOfDateInZone,
  deadlineMoment,
};
