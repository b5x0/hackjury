// Deadlines are stored as UTC epoch milliseconds. The organizer types a wall
// clock time and picks the IANA time zone it belongs to.
const DAY = 86_400_000;

export const ZONES = ['UTC', ...Intl.supportedValuesOf('timeZone').filter((z) => z !== 'UTC')];

/** The zone's name as Intl knows it, or null if it is not a time zone. */
export function cleanZone(value) {
  if (ZONES.includes(value)) return value;
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** What a clock in `zone` shows at `time`, written as if it were UTC. */
function wallClock(time, zone) {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const p = Object.fromEntries(format.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/**
 * Turn a datetime-local value into epoch milliseconds, or null if it is not a
 * real date. A time skipped by a clock change moves forward by the size of the
 * gap. A time that happens twice means the first one.
 */
export function zonedTime(local, zone) {
  const match = /^([2-9]\d{3})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(local);
  if (!match) return null;
  const [, y, month, d, h, min] = match.map(Number);
  const wall = Date.UTC(y, month - 1, d, h, min);
  if (new Date(wall).toISOString().slice(0, 16) !== local) return null;
  // The offsets in force a day either side cover both sides of a clock change.
  const guesses = [wall - DAY, wall + DAY].map((near) => wall - (wallClock(near, zone) - near));
  const exact = guesses.filter((time) => wallClock(time, zone) === wall);
  return exact.length ? Math.min(...exact) : guesses[0];
}

/** The value of a datetime-local input showing `time` in `zone`. */
export const localInput = (time, zone) => new Date(wallClock(time, zone)).toISOString().slice(0, 16);

export const formatTime = (time, zone, lang) => new Intl.DateTimeFormat(`${lang}-u-nu-latn`, {
  timeZone: zone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset',
}).format(time);

/** The one rule for whether teams can submit and edit. */
export const submissionsOpen = (event, now = Date.now()) => Boolean(event.submissions_open) && (event.deadline === null || now < event.deadline);
