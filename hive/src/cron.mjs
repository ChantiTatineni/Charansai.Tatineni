// Five-field cron expressions: minute hour day-of-month month day-of-week.
// Supports *, numbers, ranges (1-5), lists (1,3), steps (*/15, 0-30/5) and 7 = Sunday.
const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'day of week', min: 0, max: 7 },
];

function parseField(text, { name, min, max }) {
  const values = new Set();
  for (const part of text.split(',')) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
    if (!m) throw new Error(`bad ${name} field "${text}"`);
    const step = m[2] ? Number(m[2]) : 1;
    if (step < 1) throw new Error(`bad step in ${name} field "${text}"`);
    let lo; let hi;
    if (m[1] === '*') { lo = min; hi = max; } else {
      [lo, hi] = m[1].split('-').map(Number);
      if (hi === undefined) hi = m[2] ? max : lo;
    }
    if (lo < min || hi > max || lo > hi) throw new Error(`${name} out of range in "${text}"`);
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return values;
}

export function parseCron(expr) {
  const parts = String(expr).trim().split(/\s+/);
  if (parts.length !== 5) throw new Error(`cron needs 5 fields, got "${expr}"`);
  const [minute, hour, dom, month, dow] = parts.map((p, i) => parseField(p, FIELDS[i]));
  if (dow.has(7)) dow.add(0);
  return { minute, hour, dom, month, dow, domStar: parts[2] === '*', dowStar: parts[4] === '*' };
}

// Standard cron rule: if both day fields are restricted, either may match.
export function matches(cron, date) {
  const c = typeof cron === 'string' ? parseCron(cron) : cron;
  if (!c.minute.has(date.getMinutes()) || !c.hour.has(date.getHours()) || !c.month.has(date.getMonth() + 1)) return false;
  const domOk = c.dom.has(date.getDate());
  const dowOk = c.dow.has(date.getDay());
  if (c.domStar && c.dowStar) return true;
  if (c.domStar) return dowOk;
  if (c.dowStar) return domOk;
  return domOk || dowOk;
}

export function nextRun(cron, from = new Date(), limitMinutes = 366 * 24 * 60) {
  const c = parseCron(cron);
  const d = new Date(from);
  d.setSeconds(0, 0);
  for (let i = 0; i < limitMinutes; i++) {
    d.setMinutes(d.getMinutes() + 1);
    if (matches(c, d)) return new Date(d);
  }
  return null;
}
