// 画面の試作を1ファイルの HTML にまとめる。
// 入力: mock-days.json（実記事2件の解析・判定結果）、stations-draft.json（仮の位置）、tiles/（地理院タイル 淡色）
// 出力: dist/akashio-ui.html
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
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

const days = JSON.parse(readFileSync("prototype/mock-days.json", "utf8")) as DayFile[];
const draft = JSON.parse(readFileSync("prototype/stations-draft.json", "utf8")) as Draft;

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
function positionsFor(stations: Omit<StationView, "pos">[]): StationView[] {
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

const allKeys = new Set<string>();
const viewDays = days.map((day) => {
  const stations = positionsFor(groupStations(day));
  stations.forEach((s) => allKeys.add(s.key));
  return {
    date: day.date,
    comment: day.entries.flatMap((e) => e.comment),
    sourceUrls: day.entries.map((e) => e.sourceUrl),
    summary: day.summary,
    stations,
  };
});

const tiles = readdirSync("prototype/tiles")
  .filter((name) => name.endsWith(".png"))
  .map((name) => {
    const [, x, y] = name.replace(".png", "").split("-").map(Number);
    return { x, y, src: `data:image/png;base64,${readFileSync(`prototype/tiles/${name}`).toString("base64")}` };
  });

const thresholds = JSON.parse(readFileSync("config/thresholds.json", "utf8")) as { species: Record<string, { advisory: number; warning: number }>; unknownSpeciesAs: string };
const data = { days: viewDays, workplace: draft.workplace, thresholds, areaGroups: draft.areaGroups };
const html = readFileSync("prototype/ui-template.html", "utf8")
  .replace("/*DATA*/null", JSON.stringify(data))
  .replace("/*TILES*/null", JSON.stringify(tiles));
// Artifact 公開時は文書の骨組みが自動で付くが、VPS などにそのまま置く版には自分で付ける
const STANDALONE_HEAD = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<style>body { margin: 0; }</style></head><body>
`;
mkdirSync("prototype/dist/standalone", { recursive: true });
writeFileSync("prototype/dist/akashio-ui.html", html);
writeFileSync("prototype/dist/standalone/index.html", `${STANDALONE_HEAD}${html}\n</body></html>\n`);
process.stdout.write(`days ${viewDays.length}, stations ${allKeys.size}, tiles ${tiles.length}, html ${(html.length / 1024).toFixed(0)} KB\n`);
