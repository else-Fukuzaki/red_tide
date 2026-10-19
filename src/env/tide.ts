import type { TideDay, TideEvent } from "../types";

const TIDE_BASE = "https://www.data.jma.go.jp/kaiyou/data/db/tide/suisan/txt";
const STATION = "ZJ"; // 潮位推算 阿久根
const LINE_LENGTH = 136;
const HOURS = 24;
const EVENT_SLOTS = 4; // 満潮・干潮はそれぞれ最大4組
const EVENT_WIDTH = 7; // 時刻4桁 + 潮位3桁
const HIGHS_START = 80;
const LOWS_START = 108;
const NO_EVENT = "9999";

export function tideUrl(year: number): string {
  return `${TIDE_BASE}/${year}/${STATION}.txt`;
}

// 固定幅の欄。空白で詰めた数字（"-27"、" 1" など）
function field(line: string, start: number, width: number): number {
  const text = line.slice(start, start + width).trim();
  const n = text === "" ? NaN : Number(text);
  if (!Number.isFinite(n)) throw new Error(`潮位表の ${start + 1} 桁目から読めない: "${line.slice(start, start + width)}"`);
  return n;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function events(line: string, start: number): TideEvent[] {
  return Array.from({ length: EVENT_SLOTS }, (_, i) => start + i * EVENT_WIDTH)
    .filter((at) => line.slice(at, at + 4) !== NO_EVENT)
    .map((at) => ({ time: `${pad2(field(line, at, 2))}:${pad2(field(line, at + 2, 2))}`, cm: field(line, at + 4, 3) }));
}

function tideDay(line: string): TideDay {
  const highs = events(line, HIGHS_START);
  const lows = events(line, LOWS_START);
  const rangeCm =
    highs.length > 0 && lows.length > 0 ? Math.max(...highs.map((e) => e.cm)) - Math.min(...lows.map((e) => e.cm)) : null;
  return { hourlyCm: Array.from({ length: HOURS }, (_, h) => field(line, h * 3, 3)), highs, lows, rangeCm };
}

// 1年分の潮位表（1日1行、固定幅）→ 日付ごとの潮位
// 1〜72桁: 0〜23時の潮位（cm）、73〜78桁: 年（下2桁）月日、79〜80桁: 地点記号、81〜108桁: 満潮、109〜136桁: 干潮
export function parseTideYear(text: string): ReadonlyMap<string, TideDay> {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  for (const line of lines) {
    if (line.length < LINE_LENGTH) throw new Error(`潮位表の行が短い（${line.length} 文字）: "${line.slice(0, 20)}"`);
  }
  return new Map(
    lines.map((line) => {
      const date = `20${pad2(field(line, 72, 2))}-${pad2(field(line, 74, 2))}-${pad2(field(line, 76, 2))}`;
      return [date, tideDay(line)];
    }),
  );
}
