import type { DepthValue, Trend } from "../types";
import type { BracketOpen } from "./declarations";
import { parseExtras, parseValues, type ParsedValues } from "./values";

// 正規化済みの行を前提にする（normalizeLine を通したもの）

export interface ValueGroup {
  bracket: BracketOpen | null; // null = 括弧の無い値（"小伊唐東 10000・6000・2500・900"）
  values: ParsedValues;
}

export type DataLine =
  | { kind: "values"; trend: Trend; time: string | null; station: string; groups: ValueGroup[]; extras: DepthValue[] }
  | { kind: "textForm"; station: string; value: number };

const TIME = String.raw`\d{1,2}:\d{2}(?:~\d{1,2}:\d{2})?`;
const TIME_LINE = new RegExp(`^(${TIME})(?:※.*)?$`);
const LINE_HEAD = new RegExp(`^([➡⬆⬇→↑↓])?\\s*(${TIME})?\\s*(.*)$`);
const CONTINUATION = /^(?:濃?\d+(?:\.\d+)?m\s*-\s*\d+(?:~\d+)?\s*,?\s*)+$/i;
const SPEC_ONLY = /^(\D.*?)\s*((?:濃?\d+(?:\.\d+)?m\s*-\s*\d+(?:~\d+)?\s*,?\s*)+)$/i;
const TEXT_FORM = /^(\S+)\s+(\d+)細胞\/ml$/i;
const VALUE_CONTENT = /^(?:[\d\s,・、.\-~mbB濃底]|以上)*$/;
// 括弧の無い値の行（"小伊唐東 10000・6000・2500・900 20m-5"）。値は数か欠測 - で、区切りが2つ以上
const BARE_VALUE = String.raw`(?:\d+(?:~\d+)?(?:以上)?|-)`;
const BARE_VALUES = new RegExp(
  String.raw`^(\D.*?)\s*(${BARE_VALUE}(?:\s*[,・、]\s*${BARE_VALUE}){2,})\s*((?:濃?\d+(?:\.\d+)?m\s*-\s*\d+(?:~\d+)?\s*,?\s*)*)$`,
  "i",
);
// 読めない行のうちデータらしいもの：括弧の中の数字、"1・2" のような数の並び、3桁以上の数
const DATA_LIKE = [/[(<[〔〈][^)>\]〕〉]*\d/, /\d\s*[,・、]\s*\d/, /\d{3,}/] as const;
const YEAR = /\d{4}年/g;
const UNREADABLE_STATION = /^[^\d(<[〔〈]*/;
const HAS_VALUE_MARK = /[\d-]/;

const CLOSE_OF: Readonly<Record<BracketOpen, string>> = { "(": ")", "<": ">", "[": "]", "〔": "〕", "〈": "〉" };
const TRENDS: Readonly<Record<string, Trend>> = { "➡": "flat", "→": "flat", "⬆": "up", "↑": "up", "⬇": "down", "↓": "down" };

interface BracketMatch {
  open: BracketOpen;
  content: string;
  start: number;
  end: number; // 閉じ括弧の次の位置
}

export function parseTimeLine(line: string): string | null {
  return TIME_LINE.exec(line)?.[1] ?? null;
}

// 前の行に続く追加層だけの行（"20m - 2"）
export function parseContinuation(line: string): DepthValue[] | null {
  return CONTINUATION.test(line) ? parseExtras(line) : null;
}

function isValueContent(content: string): boolean {
  return content.trim() === "" || (VALUE_CONTENT.test(content) && HAS_VALUE_MARK.test(content));
}

// 値らしい括弧を左から探す。"(薄)" のように値でない括弧は飛ばす。
function findValueBracket(text: string, from: number): BracketMatch | null {
  for (let i = from; i < text.length; i += 1) {
    const open = text[i] as BracketOpen;
    const close = CLOSE_OF[open];
    if (!close) continue;
    const end = text.indexOf(close, i + 1);
    if (end < 0) continue;
    const content = text.slice(i + 1, end);
    if (isValueContent(content)) return { open, content, start: i, end: end + 1 };
  }
  return null;
}

// 最初の値の括弧のすぐ後ろに続く括弧も、別の種の値として読む（"(19,12) <5m-10>"）
function collectGroups(text: string, first: BracketMatch): { groups: ValueGroup[]; rest: string } {
  const toGroup = (match: BracketMatch): ValueGroup => ({ bracket: match.open, values: parseValues(match.content) });
  let groups = [toGroup(first)];
  let position = first.end;
  for (;;) {
    const next = findValueBracket(text, position);
    if (!next || text.slice(position, next.start).trim() !== "") break;
    groups = [...groups, toGroup(next)];
    position = next.end;
  }
  return { groups, rest: text.slice(position) };
}

// 区切りが1種類のときだけ読む。"100,000・2・3" は 3桁区切りのカンマかもしれないので読まない
function hasSingleSeparatorKind(values: string): boolean {
  return new Set(values.match(/[,・、]/g)).size === 1;
}

function parseBareValues(body: string): { station: string; group: ValueGroup; extras: DepthValue[] } | null {
  const match = BARE_VALUES.exec(body);
  if (!match || !hasSingleSeparatorKind(match[2]!)) return null;
  return { station: match[1]!, group: { bracket: null, values: parseValues(match[2]!) }, extras: parseExtras(match[3]!) };
}

export interface UnreadableLine {
  station: string | null;
  time: string | null;
}

// どの形でも読めないがデータらしい行（数字の並び・括弧の中の数字・3桁以上の数）。捨てずに要確認にするために使う。
// 文（。を含む）と年（2025年）は数えない。地点は先頭の数字・括弧より前の文字。
export function parseUnreadableLine(line: string): UnreadableLine | null {
  if (line.includes("。")) return null;
  const withoutYears = line.replace(YEAR, "");
  if (!DATA_LIKE.some((pattern) => pattern.test(withoutYears))) return null;
  const [, , time, body = ""] = LINE_HEAD.exec(line) ?? [];
  const station = UNREADABLE_STATION.exec(body)?.[0].trim() ?? "";
  return { station: station === "" ? null : station, time: time ?? null };
}

export function parseDataLine(line: string): DataLine | null {
  const head = LINE_HEAD.exec(line);
  const [, arrow, time, body = ""] = head ?? [];
  const trend = arrow ? (TRENDS[arrow] ?? null) : null;
  const first = findValueBracket(body, 0);
  if (first) {
    const station = body.slice(0, first.start).trim();
    if (station === "" || /^\d/.test(station)) return null;
    const { groups, rest } = collectGroups(body, first);
    return { kind: "values", trend, time: time ?? null, station, groups, extras: parseExtras(rest) };
  }
  const bare = parseBareValues(body);
  if (bare) return { kind: "values", trend, time: time ?? null, station: bare.station, groups: [bare.group], extras: bare.extras };
  const specOnly = SPEC_ONLY.exec(body);
  if (specOnly) {
    // "薄井 イワシヘタ 0m-1900" のように括弧が無く深さ付きの値だけの行
    return { kind: "values", trend, time: time ?? null, station: specOnly[1]!, groups: [], extras: parseExtras(specOnly[2]!) };
  }
  const textForm = TEXT_FORM.exec(line);
  if (textForm) return { kind: "textForm", station: textForm[1]!, value: Number(textForm[2]) };
  return null;
}
