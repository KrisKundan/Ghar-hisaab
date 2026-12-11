// All money is stored and calculated as integer paise (1 rupee = 100 paise).
// Quantities are stored as integer "milli-units" (1 unit = 1000) so that
// decimal quantities such as 12.5 bags never touch floating point maths.

/** Group an integer string the Indian way: 12,34,56,789 */
function groupIndian(intStr: string): string {
  if (intStr.length <= 3) return intStr;
  const last3 = intStr.slice(-3);
  let rest = intStr.slice(0, -3);
  const parts: string[] = [];
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest) parts.unshift(rest);
  return parts.join(",") + "," + last3;
}

/** Format paise as ₹1,23,456.78. Use `compact` to drop .00 for whole rupees. */
export function formatINR(paise: number | null | undefined, opts: { compact?: boolean; symbol?: boolean } = {}): string {
  const symbol = opts.symbol === false ? "" : "₹";
  if (paise === null || paise === undefined || Number.isNaN(paise)) return "—";
  const negative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  let s = symbol + groupIndian(String(rupees));
  if (!(opts.compact && p === 0)) s += "." + String(p).padStart(2, "0");
  return negative ? "-" + s : s;
}

/** Short format for chart axes: ₹1.2L, ₹3.4Cr, ₹12K */
export function formatINRShort(paise: number): string {
  const r = paise / 100;
  const a = Math.abs(r);
  const sign = r < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5)}L`;
  if (a >= 1e3) return `${sign}₹${trim(a / 1e3)}K`;
  return `${sign}₹${Math.round(a)}`;
}
function trim(n: number) {
  return n >= 100 ? n.toFixed(0) : n.toFixed(n >= 10 ? 1 : 2).replace(/\.?0+$/, "");
}

/**
 * Parse user input like "1,23,456.5", "₹ 500", "500.75" into integer paise.
 * Returns null for empty input, NaN for invalid input.
 */
export function parseINR(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return NaN;
    return parseINR(input.toFixed(2));
  }
  const s = input.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
  if (s === "") return null;
  const m = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[2] === "" && !m[3])) return NaN;
  const dec = m[3] ?? "";
  const rupees = m[2] === "" ? 0 : parseInt(m[2], 10);
  let paise = 0;
  if (dec.length) {
    const first3 = (dec + "000").slice(0, 3);
    paise = Math.floor((parseInt(first3, 10) + 5) / 10); // round half up on 3rd decimal
  }
  const total = rupees * 100 + paise;
  if (!Number.isSafeInteger(total)) return NaN;
  return m[1] ? -total : total;
}

/** Paise → plain editable string "123456.50" (no grouping) for form inputs. */
export function paiseToInput(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "";
  const neg = paise < 0;
  const abs = Math.abs(paise);
  const r = Math.floor(abs / 100);
  const p = abs % 100;
  return (neg ? "-" : "") + (p ? `${r}.${String(p).padStart(2, "0")}` : String(r));
}

/** Paise → rupees as a JS number, only for charts / spreadsheets cells. */
export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

/** Parse "12.5" → 12500 milli-units. */
export function parseQuantity(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const s = String(input).replace(/[,\s]/g, "");
  if (s === "") return null;
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[1] === "" && !m[2])) return NaN;
  const whole = m[1] ? parseInt(m[1], 10) : 0;
  const dec = m[2] ?? "";
  const first4 = (dec + "0000").slice(0, 4);
  const milli = Math.floor((parseInt(first4, 10) + 5) / 10);
  const total = whole * 1000 + milli;
  return Number.isSafeInteger(total) ? total : NaN;
}

export function formatQuantity(milli: number | null | undefined): string {
  if (milli === null || milli === undefined) return "";
  const whole = Math.floor(milli / 1000);
  const frac = milli % 1000;
  const w = groupIndian(String(whole));
  if (!frac) return w;
  return w + "." + String(frac).padStart(3, "0").replace(/0+$/, "");
}

/** total = quantity × unit price, rounded half-up to the nearest paisa, integer maths only. */
export function lineTotal(quantityMilli: number, unitPricePaise: number): number {
  const product = BigInt(quantityMilli) * BigInt(unitPricePaise);
  const rounded = (product + 500n) / 1000n;
  return Number(rounded);
}

export type PaymentStatus = "paid" | "partial" | "unpaid";

export function paymentStatus(amount: number, paid: number): PaymentStatus {
  if (amount <= 0 || paid >= amount) return "paid";
  if (paid <= 0) return "unpaid";
  return "partial";
}

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  paid: "Paid",
  partial: "Partially paid",
  unpaid: "Unpaid",
};
