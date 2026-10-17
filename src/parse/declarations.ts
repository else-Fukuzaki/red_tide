import type { Category, Depth, Species } from "../types";

// 正規化済みの行を前提にする（normalizeLine を通したもの）

export type BracketOpen = "(" | "<" | "[" | "〔" | "〈"; // 〈 〉(U+3008/U+3009) は NFKC で変わらない

export interface SpeciesDeclaration {
  species: Species[]; // 宣言の順
  byBracket: Partial<Record<BracketOpen, Species>>; // 2種以上のときの括弧の形との対応
}

const SPECIES_PATTERNS: ReadonlyArray<readonly [Exclude<Species, "unknown">, RegExp]> = [
  ["chattonella", /シャッ?トッ?ネラ/g],
  ["karenia", /カレニア(?:ミキモトイ)?|ミキモトイ/g],
  // 「〔コクロ〕」のように括弧で囲んだ略記も読む。括弧の外の「コクロ」はデータ行（"コクロ(16・100・88・6)"）や
  // 注意書き（"カレニアやコクロも散見"）に出てくるので宣言にしない。
  ["cochlodinium", /コクロデ[ィイ]ニウム|(?<=[(<[〔〈]\s*)コクロ/g],
];

const BRACKET_OPENS: readonly BracketOpen[] = ["(", "<", "[", "〔", "〈"];

const CATEGORY_HEADINGS: ReadonlyArray<readonly [string, Category]> = [
  ["【沖合】", "offshore"],
  ["沖合調査", "offshore"],
  ["船上検鏡", "offshore"],
  ["【漁業者検鏡】", "fisher"],
  ["漁業者自主検鏡", "fisher"],
  ["漁業者検鏡", "fisher"],
];

const MAX_HEADING_LENGTH = 60;
const DEPTH_LIST = /(?<![\d.])0\s*m?(?:\s*[,・、]\s*(?:\d+(?:\.\d+)?\s*m?|bottom|b|底))+(?!\s*-)/i;

function isSentence(line: string): boolean {
  return line.includes("。") || line.length > MAX_HEADING_LENGTH;
}

// "0,2,5,10,15m" / "0m,2m,5m,10m" / "0,2,5,10,15,20,30m,Bottom" を読む。0 から始まり浅い順で m を含むものだけ。
export function parseDepthDeclaration(line: string): Depth[] | null {
  if (isSentence(line)) return null;
  const match = DEPTH_LIST.exec(line);
  if (!match || !/m/i.test(match[0].replace(/bottom/i, ""))) return null;
  const depths: Depth[] = match[0].split(/[,・、]/).map((part) => {
    const text = part.trim().toLowerCase();
    return text === "bottom" || text === "b" || text === "底" ? "bottom" : Number(text.replace("m", "").trim());
  });
  const numbers = depths.filter((depth): depth is number => depth !== "bottom");
  const increasing = numbers.every((depth, i) => i === 0 || depth > numbers[i - 1]!);
  if (!increasing || numbers.some(Number.isNaN)) return null;
  return depths;
}

// 種名の直前の括弧の形を探す（"(シャットネラ)〔コクロディニウム〕<カレニアミキモトイ>"）
function bracketBefore(line: string, index: number): BracketOpen | null {
  const before = line.slice(0, index).trimEnd();
  const last = before.at(-1);
  return BRACKET_OPENS.find((open) => open === last) ?? null;
}

export function parseSpeciesDeclaration(line: string): SpeciesDeclaration | null {
  if (isSentence(line)) return null;
  const found = SPECIES_PATTERNS.flatMap(([species, pattern]) =>
    [...line.matchAll(pattern)].map((match) => ({ species, index: match.index, bracket: bracketBefore(line, match.index) })),
  ).sort((a, b) => a.index - b.index);
  if (found.length === 0) return null;
  const species = [...new Set(found.map((item) => item.species))];
  const byBracket = found.reduce<Partial<Record<BracketOpen, Species>>>(
    (acc, item) => (item.bracket ? { ...acc, [item.bracket]: item.species } : acc),
    {},
  );
  return { species, byBracket };
}

export function parseCategoryHeading(line: string): Category | null {
  if (isSentence(line)) return null;
  const heading = CATEGORY_HEADINGS.find(([keyword]) => line.startsWith(keyword));
  return heading ? heading[1] : null;
}
