// Optional receipt scanning. Runs entirely in the browser with tesseract.js.
// The first scan downloads the OCR engine and English language data (~10 MB) from the
// jsDelivr CDN, so it needs internet once; nothing about your bill is sent anywhere else.
// Extracted values are suggestions only — the user confirms them before anything is saved.

export type OcrResult = { text: string; amountPaise: number | null; date: string | null; supplier: string | null; confidence: number };

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

function validISO(y: number, m: number, d: number) {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  if (y < 2000 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Pure parser — exported so it can be tested without OCR. Indian bills: DD/MM/YYYY, ₹ / Rs. */
export function parseReceiptText(text: string): Omit<OcrResult, "text" | "confidence"> {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  // Date: prefer DD/MM/YYYY (Indian), then "12 Mar 2026"
  let date: string | null = null;
  for (const l of lines) {
    const m = /(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/.exec(l);
    if (m) {
      date = validISO(+m[3], +m[2], +m[1]);
      if (date) break;
    }
    const n = /(\d{1,2})[\s-]*(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s,-]*(\d{2,4})/i.exec(l);
    if (n) {
      date = validISO(+n[3], MONTHS[n[2].toLowerCase()], +n[1]);
      if (date) break;
    }
  }

  // Amount: numbers on lines mentioning total / amount / net / payable; else the largest money-like number.
  const num = (s: string) => {
    const v = parseFloat(s.replace(/,/g, ""));
    return Number.isFinite(v) ? Math.round(v * 100) : null;
  };
  const moneyRe = /(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{1,2}|\d{2,9})/gi;
  let amount: number | null = null;
  const keyLines = lines.filter((l) => /(grand\s*total|net\s*(amount|payable)|total\s*(amount|payable)?|amount\s*payable|bill\s*amount|balance\s*due)/i.test(l));
  const pick = (ls: string[]) => {
    let best: number | null = null;
    for (const l of ls) {
      if (/gst(in)?\s*[:#]?\s*\d{2}[a-z]{5}/i.test(l) || /phone|mob|tel|\+91/i.test(l)) continue;
      for (const m of l.matchAll(moneyRe)) {
        const v = num(m[1]);
        if (v !== null && v > 0 && v < 1e12 && (best === null || v > best)) best = v;
      }
    }
    return best;
  };
  amount = pick(keyLines.slice(-3)) ?? pick(lines.filter((l) => /₹|rs\.?|inr|amount|total/i.test(l))) ?? null;

  // Supplier: first line with mostly letters, not a generic header word.
  const supplier =
    lines.find((l) => /[a-z]{3,}/i.test(l) && l.replace(/[^a-z]/gi, "").length >= 4 && !/(tax\s*)?invoice|bill|receipt|cash\s*memo|gstin|date|phone|mob|original|duplicate|estimate/i.test(l) && l.length <= 60) ?? null;

  return { amountPaise: amount, date, supplier: supplier ? supplier.replace(/\s{2,}/g, " ").replace(/^[^a-z0-9]+|[^a-z0-9.)]+$/gi, "") : null };
}

export async function scanReceipt(file: File, onProgress?: (p: number) => void): Promise<OcrResult> {
  if (!file.type.startsWith("image/")) throw new Error("Scanning works on photos (JPG/PNG). For PDFs, enter the details by hand.");
  const Tesseract = await import("tesseract.js");
  const worker = await Tesseract.createWorker("eng", 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === "recognizing text") onProgress?.(m.progress);
    },
  });
  try {
    const { data } = await worker.recognize(file);
    return { text: data.text, confidence: data.confidence, ...parseReceiptText(data.text) };
  } finally {
    await worker.terminate();
  }
}
