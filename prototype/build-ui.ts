// 画面の試作を1ファイルの HTML にまとめる。
// 入力: data/observations（全観測日の解析・判定結果）、stations-draft.json（仮の位置）、tiles/（地理院タイル 淡色）
// 出力: dist/akashio-ui.html、dist/standalone/index.html
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DayFile, JudgedObservation, Level } from "../src/types";

interface Point { lat: number; lon: number }
interface Draft {
  workplace: Point & { name: string };
  areas: Record<string, (Point & { basis: string }) | null>;
  offshore: Record<string, Point | null>;
  areaGroups: { name: string; fisherPrefixes: string[]; offshore: string[] }[];
}
interface DepthCell { value: number | null; level: Level | null; species: string | null }
interface StationView {
  key: string;
  name: string;
  category: JudgedObservation["category"];
  time: string | null;
  species: string[];
  main: Record<string, DepthCell>; // "0" | "2" | "5" | "10"
  extra: { depth: string; value: number | null }[];
  trend: JudgedObservation["trend"];
  level: Level | null;
  review: { raw: string; reason: string | null }[];
  pos: Point | null;
}

const MAIN_DEPTHS = [0, 2, 5, 10];
const RANK: Record<Level, number> = { none: 0, advisory: 1, warning: 2 };
const RING_RADIUS = 0.0035; // 同じ地区の地点を円形に少しずらして置く（度）

const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;
// Artifact 公開時は文書の骨組みが自動で付くが、VPS などにそのまま置く版には自分で付ける
const STANDALONE_HEAD = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<style>body { margin: 0; }</style></head><body>
`;

function higher(a: Level | null, b: Level | null): Level | null {
  if (a === null) return b;
  if (b === null) return a;
  return RANK[b] > RANK[a] ? b : a;
}

function maxValue(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}

function groupStations(day: DayFile): Omit<StationView, "pos">[] {
  const keys = [...new Set(day.observations.map((o) => `${o.category}:${o.station}`))];
  return keys.map((key) => {
    const records = day.observations.filter((o) => `${o.category}:${o.station}` === key);
    const ok = records.filter((o) => o.status === "ok");
    const main = Object.fromEntries(
      MAIN_DEPTHS.map((depth) => {
        const cells = ok.flatMap((o) => o.depths.filter((d) => d.depth === depth).map((d) => ({ ...d, species: o.species })));
        // その深さで一番高いレベル（同じなら大きい値）の種を説明に使う
        const cell = cells.reduce<DepthCell>((acc, d) => {
          const stronger =
            acc.value === null ||
            (d.level !== null && (acc.level === null || RANK[d.level] > RANK[acc.level])) ||
            (d.level === acc.level && (d.value ?? -1) > (acc.value ?? -1));
          return {
            value: maxValue(acc.value, d.value),
            level: higher(acc.level, d.level),
            species: stronger && d.value !== null ? d.species : acc.species,
          };
        }, { value: null, level: null, species: null });
        return [String(depth), cell];
      }),
    );
    const extra = ok.flatMap((o) =>
      o.depths.filter((d) => !MAIN_DEPTHS.includes(d.depth as number)).map((d) => ({ depth: String(d.depth), value: d.value })),
    );
    const first = records[0]!;
    return {
      key,
      name: first.station ?? "",
      category: first.category,
      time: first.time,
      species: [...new Set(records.map((o) => o.species))],
      main,
      extra,
      trend: records.find((o) => o.trend !== null)?.trend ?? null,
      level: ok.reduce<Level | null>((acc, o) => higher(acc, o.level), null),
      review: records.filter((o) => o.status !== "ok").map((o) => ({ raw: o.raw, reason: o.reviewReason })),
    };
  });
}

// 位置: 沖合は地点名で、漁業者検鏡は地区名（先頭の一致）で仮の位置を決める
function positionsFor(stations: Omit<StationView, "pos">[], draft: Draft): StationView[] {
  const fisherByArea = new Map<string, string[]>();
  stations
    .filter((s) => s.category === "fisher")
    .forEach((s) => {
      const area = Object.keys(draft.areas).find((a) => s.name.startsWith(a));
      if (area) fisherByArea.set(area, [...(fisherByArea.get(area) ?? []), s.key]);
    });
  return stations.map((s) => {
    if (s.category !== "fisher") return { ...s, pos: draft.offshore[s.name] ?? null };
    const area = Object.keys(draft.areas).find((a) => s.name.startsWith(a));
    const center = area ? draft.areas[area] : null;
    if (!area || !center) return { ...s, pos: null };
    const members = fisherByArea.get(area) ?? [];
    const angle = (2 * Math.PI * members.indexOf(s.key)) / Math.max(members.length, 1);
    return { ...s, pos: { lat: center.lat + RING_RADIUS * Math.sin(angle), lon: center.lon + RING_RADIUS * Math.cos(angle) } };
  });
}

// 記事の文に </script> があっても画面を壊さないよう、< は文字コードで埋め込む
function embedJson(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function readDays(dir: string): DayFile[] {
  const names = readdirSync(dir).filter((name) => DAY_FILE.test(name)).sort();
  if (names.length === 0) throw new Error(`観測日のファイルが無い: ${dir}`);
  return names.map((name) => {
    try {
      const day = JSON.parse(readFileSync(join(dir, name), "utf8")) as DayFile;
      if (`${day.date}.json` !== name || !Array.isArray(day.entries) || !Array.isArray(day.observations) || !day.summary) {
        throw new Error("観測日のデータの形をしていない");
      }
      return day;
    } catch (error: unknown) {
      throw new Error(`${name} を読めない: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
}

// 書いている途中の画面を見せないよう、別名で書いてから入れ替える
function replaceFile(path: string, content: string): void {
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, content);
  renameSync(temporary, path);
}

export interface BuildResult { days: number; latestDate: string; sizeKb: number }

// 読み込みと組み立てがすべて済んでから書く。途中で失敗したら前の画面が残る
export function buildUi(root: string): BuildResult {
  const days = readDays(join(root, "data/observations"));
  const draft = JSON.parse(readFileSync(join(root, "prototype/stations-draft.json"), "utf8")) as Draft;
  const viewDays = days.map((day) => ({
    date: day.date,
    comment: day.entries.flatMap((e) => e.comment),
    sourceUrls: day.entries.map((e) => e.sourceUrl),
    summary: day.summary,
    stations: positionsFor(groupStations(day), draft),
  }));
  const tilesDir = join(root, "prototype/tiles");
  const tiles = readdirSync(tilesDir)
    .filter((name) => name.endsWith(".png"))
    .map((name) => {
      const [, x, y] = name.replace(".png", "").split("-").map(Number);
      return { x, y, src: `data:image/png;base64,${readFileSync(join(tilesDir, name)).toString("base64")}` };
    });
  const thresholds: unknown = JSON.parse(readFileSync(join(root, "config/thresholds.json"), "utf8"));
  const data = { days: viewDays, workplace: draft.workplace, thresholds, areaGroups: draft.areaGroups };
  // 置き換える文字列に $& などがあっても、そのまま入るように関数で渡す
  const html = readFileSync(join(root, "prototype/ui-template.html"), "utf8")
    .replace("/*DATA*/null", () => embedJson(data))
    .replace("/*TILES*/null", () => embedJson(tiles));

  const dist = join(root, "prototype/dist");
  mkdirSync(join(dist, "standalone"), { recursive: true });
  replaceFile(join(dist, "akashio-ui.html"), html);
  replaceFile(join(dist, "standalone/index.html"), `${STANDALONE_HEAD}${html}\n</body></html>\n`);
  return { days: days.length, latestDate: days.at(-1)!.date, sizeKb: Math.round(Buffer.byteLength(html) / 1024) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const result = buildUi(process.cwd());
    process.stdout.write(`画面を作成: ${result.days} 日分、最新 ${result.latestDate}、${result.sizeKb} KB\n`);
  } catch (error: unknown) {
    process.stderr.write(`画面の作成に失敗: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
