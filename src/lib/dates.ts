// Dates are stored as ISO "YYYY-MM-DD" strings and always shown as DD/MM/YYYY.

export const APP_TZ = "Asia/Kolkata";

export function isISODate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** "2026-03-05" → "05/03/2026" */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const s = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return iso;
  const [y, m, d] = s.split("-");
  return `${d}/${m}/${y}`;
}

/** "2026-03-05T10:20:00Z" (UTC timestamp) → "05/03/2026, 3:50 pm" in app time zone */
export function formatDateTime(ts: string | null | undefined, tz = APP_TZ): string {
  if (!ts) return "—";
  const d = new Date(ts.includes("T") || ts.endsWith("Z") ? ts : ts.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return ts;
  const date = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-IN", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true }).format(d);
  return `${date}, ${time}`;
}

/** Parse "5/3/2026", "05-03-2026", "05.03.26" or ISO "2026-03-05" → ISO, or null if invalid. */
export function parseDateInput(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = input.trim();
  if (isISODate(s)) return s;
  const m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})$/.exec(s);
  if (!m) return null;
  let y = parseInt(m[3], 10);
  if (m[3].length === 2) y += 2000;
  const iso = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return isISODate(iso) ? iso : null;
}

/** Today's date in the app time zone as ISO. */
export function todayISO(tz = APP_TZ): string {
  return isoInTz(new Date(), tz);
}

export function isoInTz(d: Date, tz = APP_TZ): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function toUTC(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function fromUTC(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  const d = toUTC(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUTC(d);
}

/** Monday of the week containing `iso`. */
export function startOfWeek(iso: string): string {
  const d = toUTC(iso);
  const dow = (d.getUTCDay() + 6) % 7; // Mon=0
  d.setUTCDate(d.getUTCDate() - dow);
  return fromUTC(d);
}

export function startOfMonth(iso: string): string {
  return iso.slice(0, 8) + "01";
}

export function endOfMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number);
  return fromUTC(new Date(Date.UTC(y, m, 0)));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86400000);
}

export function dayOfWeek(iso: string): number {
  return (toUTC(iso).getUTCDay() + 6) % 7; // Mon=0
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-03" → "Mar 2026" */
export function formatMonth(ym: string, long = false): string {
  const [y, m] = ym.split("-").map(Number);
  return `${(long ? MONTHS_LONG : MONTHS)[m - 1]} ${y}`;
}

export function monthKey(iso: string) {
  return iso.slice(0, 7);
}

/** Inclusive list of month keys between two ISO dates. */
export function monthRange(fromISO: string, toISO: string): string[] {
  const out: string[] = [];
  let [y, m] = fromISO.split("-").map(Number);
  const [ty, tm] = toISO.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    if (out.length > 600) break;
  }
  return out;
}
