import { decodeHTML } from "entities";

const ROW = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
const CELL = /<td[^>]*>([\s\S]*?)<\/td>/g;
const TAG = /<[^>]+>/g;

// id で指定した表の、行ごとのセルの文字。td の無い行（見出し行）は除く
export function tableRows(html: string, tableId: string): string[][] {
  const start = html.search(new RegExp(`<table[^>]*\\bid=["']${tableId}["']`));
  if (start < 0) return [];
  const end = html.indexOf("</table>", start);
  const table = html.slice(start, end < 0 ? undefined : end);
  return [...table.matchAll(ROW)]
    .map((row) => [...(row[1] ?? "").matchAll(CELL)].map((cell) => decodeHTML((cell[1] ?? "").replace(TAG, "")).trim()))
    .filter((cells) => cells.length > 0);
}
