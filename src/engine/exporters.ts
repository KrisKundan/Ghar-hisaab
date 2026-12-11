import type { Col, Report } from "./reports";
import { env, toBase64 } from "./env";
import { formatDate } from "@/lib/dates";
import { formatINR, paiseToRupees } from "@/lib/money";

export type Download = { __download: true; name: string; mime: string; data: Uint8Array };
export const download = (name: string, mime: string, data: Uint8Array): Download => ({ __download: true, name, mime, data });

function cellText(c: Col, v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === "") return "";
  if (c.type === "money") return formatINR(Number(v));
  if (c.type === "date") return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? formatDate(String(v)) : String(v);
  if (c.type === "percent") return `${v}%`;
  return String(v);
}

export function safeFileName(r: Report, ext: string) {
  return `${r.projectName} - ${r.title}`.replace(/[^A-Za-z0-9 _.-]+/g, "").replace(/\s+/g, " ").trim() + "." + ext;
}

export function reportToCSV(r: Report): Uint8Array {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const plain = (c: Col, v: string | number | null | undefined) => {
    if (v === null || v === undefined) return "";
    if (c.type === "money") return (Number(v) / 100).toFixed(2);
    if (c.type === "date") return cellText(c, v);
    return String(v);
  };
  const lines: string[] = [esc(`${r.projectName} – ${r.title}`), esc(r.subtitle), ""];
  lines.push(["Group", ...r.columns.map((c) => c.label + (c.type === "money" ? " (₹)" : ""))].map(esc).join(","));
  for (const g of r.groups) {
    for (const row of g.rows) lines.push([g.label, ...r.columns.map((c) => plain(c, row[c.key]))].map(esc).join(","));
    lines.push([`Subtotal – ${g.label}`, ...r.columns.map((c) => plain(c, g.subtotal[c.key]))].map(esc).join(","));
  }
  lines.push(["GRAND TOTAL", ...r.columns.map((c) => plain(c, r.grandTotal[c.key]))].map(esc).join(","));
  return new TextEncoder().encode("﻿" + lines.join("\r\n") + "\r\n");
}

const INR_FMT = '[>=10000000]"₹"##\\,##\\,##\\,##0.00;[>=100000]"₹"##\\,##\\,##0.00;"₹"#,##0.00';

export async function reportToXLSX(r: Report): Promise<Uint8Array> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Ghar Hisab";
  const ws = wb.addWorksheet(r.title.slice(0, 31), { pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 }, views: [{ state: "frozen", ySplit: 5 }] });
  const n = r.columns.length;
  ws.columns = r.columns.map((c) => ({ key: c.key, width: Math.max(10, Math.round((c.width ?? 80) / 6)) }));
  ws.mergeCells(1, 1, 1, n);
  ws.getCell(1, 1).value = `${r.projectName} – ${r.title}`;
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.mergeCells(2, 1, 2, n);
  ws.getCell(2, 1).value = r.subtitle;
  ws.mergeCells(3, 1, 3, n);
  ws.getCell(3, 1).value = `Generated ${r.generatedAt}`;
  ws.getCell(3, 1).font = { size: 9, color: { argb: "FF888888" } };
  const header = ws.getRow(5);
  r.columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.label;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
    cell.alignment = { horizontal: c.type === "money" || c.type === "percent" ? "right" : "left" };
  });
  const setCell = (row: import("exceljs").Row, c: Col, i: number, v: string | number | null | undefined) => {
    const cell = row.getCell(i + 1);
    if (v === null || v === undefined || v === "") return;
    if (c.type === "money") (cell.value = paiseToRupees(Number(v))), (cell.numFmt = INR_FMT);
    else if (c.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) {
      const [y, m, d] = String(v).split("-").map(Number);
      cell.value = new Date(Date.UTC(y, m - 1, d));
      cell.numFmt = "dd/mm/yyyy";
    } else if (c.type === "percent") (cell.value = Number(v) / 100), (cell.numFmt = "0.0%");
    else cell.value = v;
  };
  let rowNo = 6;
  for (const g of r.groups) {
    const gh = ws.getRow(rowNo++);
    gh.getCell(1).value = g.label;
    gh.font = { bold: true };
    for (let i = 1; i <= n; i++) gh.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    for (const row of g.rows) {
      const xr = ws.getRow(rowNo++);
      r.columns.forEach((c, i) => setCell(xr, c, i, row[c.key]));
    }
    const st = ws.getRow(rowNo++);
    r.columns.forEach((c, i) => i > 0 && setCell(st, c, i, g.subtotal[c.key]));
    st.getCell(1).value = `Subtotal – ${g.label}`;
    st.font = { bold: true, italic: true };
    rowNo++;
  }
  const gt = ws.getRow(rowNo);
  r.columns.forEach((c, i) => i > 0 && setCell(gt, c, i, r.grandTotal[c.key]));
  gt.getCell(1).value = "GRAND TOTAL";
  gt.font = { bold: true, size: 12 };
  for (let i = 1; i <= n; i++) gt.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFCBD5E1" } };
  const sum = wb.addWorksheet("Summary");
  sum.columns = [{ width: 30 }, { width: 40 }];
  sum.addRow([`${r.projectName} – ${r.title}`]).font = { bold: true, size: 14 };
  sum.addRow([r.subtitle]);
  sum.addRow([]);
  for (const s of r.summary) sum.addRow([s.label, s.value]);
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

export async function reportToPDF(r: Report): Promise<Uint8Array> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  doc.addFileToVFS("DejaVuSans.ttf", toBase64(await env.loadFont("DejaVuSans.ttf")));
  doc.addFont("DejaVuSans.ttf", "DejaVu", "normal");
  doc.addFileToVFS("DejaVuSans-Bold.ttf", toBase64(await env.loadFont("DejaVuSans-Bold.ttf")));
  doc.addFont("DejaVuSans-Bold.ttf", "DejaVu", "bold");
  doc.setFont("DejaVu", "bold");
  doc.setFontSize(15);
  doc.text(`${r.projectName} – ${r.title}`, 32, 40);
  doc.setFont("DejaVu", "normal");
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(r.subtitle, 32, 56);
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(`Generated ${r.generatedAt}`, 32, 68);
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(r.summary.map((s) => `${s.label}: ${s.value}`).join("    ·    "), 32, 86, { maxWidth: 780 });

  const right = (c: Col) => c.type === "money" || c.type === "percent";
  type Cell = { content: string; colSpan?: number; styles?: Record<string, unknown> };
  const body: Cell[][] = [];
  const n = r.columns.length;
  // A label in the first cell spills into the second when that one is empty.
  const labelRow = (label: string, values: Record<string, string | number | null>, styles: Record<string, unknown>): Cell[] => {
    const span = n > 1 && !cellText(r.columns[1], values[r.columns[1].key]);
    const cells: Cell[] = [{ content: label, colSpan: span ? 2 : 1, styles }];
    r.columns.forEach((c, i) => {
      if (i === 0 || (span && i === 1)) return;
      cells.push({ content: cellText(c, values[c.key]), styles: { ...styles, halign: right(c) ? "right" : "left" } });
    });
    return cells;
  };
  for (const g of r.groups) {
    body.push([{ content: g.label, colSpan: n, styles: { fontStyle: "bold", fillColor: [226, 232, 240] } }]);
    for (const row of g.rows) body.push(r.columns.map((c) => ({ content: cellText(c, row[c.key]), styles: { halign: right(c) ? "right" : "left" } })));
    body.push(labelRow("Subtotal", g.subtotal, { fontStyle: "bold", fillColor: [248, 250, 252] }));
  }
  if (!r.groups.length) body.push([{ content: "No transactions match this report.", colSpan: n, styles: { textColor: [100, 116, 139] } }]);
  const total = labelRow("GRAND TOTAL", r.grandTotal, { fontStyle: "bold", fillColor: [203, 213, 225] });
  const widths = r.columns.map((c) => c.width ?? 80);
  const scale = 778 / widths.reduce((a, b) => a + b, 0);
  autoTable(doc, {
    startY: 100,
    head: [r.columns.map((c) => ({ content: c.label, styles: { halign: right(c) ? "right" : "left" } }))],
    body: body as never,
    foot: [total as never],
    showFoot: "lastPage",
    theme: "grid",
    margin: { left: 32, right: 32, bottom: 36 },
    styles: { font: "DejaVu", fontSize: n > 8 ? 7.2 : 8, cellPadding: 3, lineColor: [226, 232, 240], lineWidth: 0.4, textColor: [15, 23, 42] },
    headStyles: { fillColor: [51, 65, 85], textColor: 255, fontStyle: "bold" },
    footStyles: { textColor: [15, 23, 42] },
    columnStyles: Object.fromEntries(widths.map((w, i) => [i, { cellWidth: w * scale }])),
  });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("DejaVu", "normal");
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(`${r.projectName} · ${r.title} · Page ${i} of ${pages}`, doc.internal.pageSize.getWidth() / 2, doc.internal.pageSize.getHeight() - 16, { align: "center" });
  }
  return new Uint8Array(doc.output("arraybuffer"));
}
