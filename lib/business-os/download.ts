import { escapeCsvCell } from "@/lib/business-os/finance/csv";

type Cell = string | number | null;

/**
 * Rows as CSV that Excel opens correctly: a byte-order mark for Cyrillic, CRLF lines.
 * Numbers are written raw; only text is escaped, so a negative figure stays a number.
 */
export function toCsv(rows: Cell[][]): string {
  const cell = (value: Cell) => (value === null ? "" : typeof value === "number" ? String(value) : escapeCsvCell(value));
  return `﻿${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** Rows as tab-separated text, for pasting into a spreadsheet. */
export function toTsv(rows: Cell[][]): string {
  const cell = (value: Cell) => (value === null ? "" : String(value).replace(/[\t\r\n]+/g, " "));
  return rows.map((row) => row.map(cell).join("\t")).join("\n");
}

/** Saves a file from the browser. */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
