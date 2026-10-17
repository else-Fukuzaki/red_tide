import type { Depth, DepthValue } from "../types";

// 括弧の中身の読み取り結果
export type ParsedValues =
  | { kind: "empty" } // [] など。その日は未検鏡
  // 宣言した深さの順に並ぶ値。末尾に続く深さ指定（15,10,13,3,15m-7 の 15m-7）は extras
  | { kind: "positional"; values: (number | null)[]; extras: DepthValue[] }
  | { kind: "depthSpecified"; depths: DepthValue[] } // 0m-18,2m-11,B-1 のように深さ付き
  | { kind: "invalid"; reason: string };

export type AssignedDepths =
  | { ok: true; depths: DepthValue[]; assumed: boolean }
  | { ok: false; reason: string };

const DEFAULT_DEPTHS_BY_COUNT: Readonly<Record<number, readonly Depth[]>> = {
  3: [0, 5, 10], // 2024年以降の漁業者検鏡の標準
  4: [0, 2, 5, 10],
  5: [0, 2, 5, 10, 15],
};

const SEPARATORS = /[,・、]/;
// 細胞数1つ。"20000~50000" の範囲と "50000以上" の下限も1つの数として読む
const COUNT_TEXT = String.raw`\d+(?:~\d+)?(?:以上)?`;
const COUNT = /^(\d+)(?:~(\d+))?(?:以上)?$/;
const DEPTH_SPEC = new RegExp(String.raw`^濃?(\d+(?:\.\d+)?)m\s*-\s*(${COUNT_TEXT})$`, "i");
const BOTTOM_SPEC = new RegExp(String.raw`^(?:b|bottom|底)\s*-\s*(${COUNT_TEXT})$`, "i");
const EXTRA_SPEC = new RegExp(String.raw`濃?(\d+(?:\.\d+)?)m\s*-\s*(${COUNT_TEXT})`, "gi");

type Element =
  | { kind: "value"; value: number | null }
  | { kind: "depth"; entry: DepthValue }
  | { kind: "invalid"; text: string };

// "20000~50000" のような範囲は上限を採用する（安全側）。"50000以上" は下限の 50000（それしか分からない）
export function parseCount(text: string): number | null {
  const match = COUNT.exec(text);
  if (!match) return null;
  return Number(match[2] ?? match[1]);
}

function splitElements(content: string): string[] {
  const parts = SEPARATORS.test(content)
    ? content.split(SEPARATORS)
    : (content.match(/\./g) ?? []).length >= 2
      ? content.split(".") // 150.-.38.44 のようなピリオド区切り
      : [content];
  const trimmed = parts.map((part) => part.trim());
  const lastFilled = trimmed.findLastIndex((part) => part !== "");
  return trimmed.slice(0, lastFilled + 1); // 末尾の空要素（2,2,） は捨てる
}

function parseElement(text: string): Element {
  if (text === "" || text === "-") return { kind: "value", value: null };
  const count = parseCount(text);
  if (count !== null) return { kind: "value", value: count };
  const depthSpec = DEPTH_SPEC.exec(text);
  if (depthSpec) return { kind: "depth", entry: { depth: Number(depthSpec[1]), value: parseCount(depthSpec[2]!) } };
  const bottomSpec = BOTTOM_SPEC.exec(text);
  if (bottomSpec) return { kind: "depth", entry: { depth: "bottom", value: parseCount(bottomSpec[1]!) } };
  return { kind: "invalid", text };
}

export function parseValues(content: string): ParsedValues {
  const elements = splitElements(content).map(parseElement);
  if (elements.length === 0) return { kind: "empty" };
  const invalid = elements.find((element) => element.kind === "invalid");
  if (invalid?.kind === "invalid") return { kind: "invalid", reason: `読めない値「${invalid.text}」` };
  const firstDepth = elements.findIndex((element) => element.kind === "depth");
  const leading = firstDepth < 0 ? elements : elements.slice(0, firstDepth);
  const trailing = firstDepth < 0 ? [] : elements.slice(firstDepth);
  const depthEntries = trailing.flatMap((element) => (element.kind === "depth" ? [element.entry] : []));
  if (depthEntries.length !== trailing.length) return { kind: "invalid", reason: "深さ指定の値と位置指定の値が混在" };
  if (leading.length === 0) return { kind: "depthSpecified", depths: depthEntries };
  const values = leading.map((element) => (element.kind === "value" ? element.value : null));
  return { kind: "positional", values, extras: depthEntries };
}

function withDepths(depths: readonly Depth[], values: (number | null)[], assumed: boolean): AssignedDepths {
  return { ok: true, depths: depths.map((depth, i) => ({ depth, value: values[i] ?? null })), assumed };
}

function isPrefixOf(prefix: readonly Depth[], list: readonly Depth[]): boolean {
  return prefix.length <= list.length && prefix.every((depth, i) => depth === list[i]);
}

// 位置指定の値に深さを割り当てる。宣言が無ければ値の数から推定する。
// 宣言より値が少なく、値の数の標準の深さが宣言の先頭と一致するときも標準の深さとみなす
// （沖合の5層の見出しの下で漁業者が4層だけ測った記事など）。
export function assignDepths(values: (number | null)[], declared: readonly Depth[] | null): AssignedDepths {
  const standard = DEFAULT_DEPTHS_BY_COUNT[values.length];
  if (declared) {
    if (values.length === declared.length) return withDepths(declared, values, false);
    if (values.length < declared.length && standard && isPrefixOf(standard, declared)) {
      return withDepths(standard, values, true);
    }
    return { ok: false, reason: `値の数(${values.length})が宣言した深さの数(${declared.length})と合わない` };
  }
  if (!standard) return { ok: false, reason: `深さの宣言が無く、値の数(${values.length})から深さを決められない` };
  return withDepths(standard, values, true);
}

// 行末の追加層 "20m-60,25m-50" / "0.5m-1500" を読む
export function parseExtras(text: string): DepthValue[] {
  return [...text.matchAll(EXTRA_SPEC)].map((match) => ({ depth: Number(match[1]), value: parseCount(match[2]!) }));
}

function depthOrder(depth: Depth): number {
  return depth === "bottom" ? Number.POSITIVE_INFINITY : depth;
}

function maxValue(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}

// 深さごとに1つにまとめて浅い順に並べる。同じ深さが重なったら大きい値を残す（安全側）。
export function mergeDepths(base: readonly DepthValue[], extra: readonly DepthValue[]): DepthValue[] {
  const merged = [...base, ...extra].reduce<Map<Depth, number | null>>(
    (acc, { depth, value }) => new Map(acc).set(depth, acc.has(depth) ? maxValue(acc.get(depth)!, value) : value),
    new Map(),
  );
  return [...merged.entries()]
    .map(([depth, value]) => ({ depth, value }))
    .sort((a, b) => depthOrder(a.depth) - depthOrder(b.depth));
}
