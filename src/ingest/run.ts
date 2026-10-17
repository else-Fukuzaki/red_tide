import type { Thresholds } from "../config";
import { parseEntry } from "../parse/parseEntry";
import type { ParsedEntry } from "../types";
import { entryUrl, fetchEntry, fetchLatestEntryNo, planTargets, type FetchLike } from "./blog";
import { buildDayFiles, buildIndex, isSuspiciousEntry } from "./build";
import { dataPaths, listRawEntryNos, readRaw, writeOutputs, writeRaw, type DataPaths } from "./files";

export interface IngestDeps {
  fetchFn: FetchLike;
  dataDir: string;
  thresholds: Thresholds;
  stationReplacements: ReadonlyArray<readonly [string, string]>;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  log: (message: string) => void;
}

export interface IngestResult {
  fetched: number[];
  deleted: number[];
  failures: string[];
}

const REQUEST_INTERVAL_MS = 1000; // ブログに負担をかけないよう1秒に1件
const RECENT_COUNT = 3;

function parse(html: string, entryNo: number, deps: IngestDeps): ParsedEntry | null {
  return parseEntry(html, { entryNo, sourceUrl: entryUrl(entryNo), stationReplacements: deps.stationReplacements });
}

// 1件取得して保存する。保存しなかった理由があれば失敗メッセージを返す。
async function fetchOne(entryNo: number, isRecent: boolean, deps: IngestDeps, paths: DataPaths): Promise<"saved" | "deleted" | string> {
  const fetched = await fetchEntry(entryNo, deps.fetchFn);
  if (fetched.kind === "deleted") return "deleted";
  const parsed = parse(fetched.html, entryNo, deps);
  if (!parsed) return `blog-entry-${entryNo}: 記事の形をしていない（保存しない）`;
  if (isRecent && isSuspiciousEntry(parsed)) {
    return `blog-entry-${entryNo}: 本文はあるのに観測を1件も読めない（保存せず前回のまま）`;
  }
  await writeRaw(paths.rawDir, entryNo, fetched.html);
  return "saved";
}

async function fetchTargets(targets: number[], latest: number, deps: IngestDeps, paths: DataPaths): Promise<IngestResult> {
  let result: IngestResult = { fetched: [], deleted: [], failures: [] };
  for (const [i, entryNo] of targets.entries()) {
    if (i > 0) await deps.sleep(REQUEST_INTERVAL_MS);
    const outcome = await fetchOne(entryNo, entryNo > latest - RECENT_COUNT, deps, paths);
    if (outcome === "saved") result = { ...result, fetched: [...result.fetched, entryNo] };
    else if (outcome === "deleted") result = { ...result, deleted: [...result.deleted, entryNo] };
    else result = { ...result, failures: [...result.failures, outcome] };
  }
  return result;
}

// 保存済みの全記事を解析し直して日別ファイルと索引を作り直す（冪等）
async function rebuild(paths: DataPaths, deps: IngestDeps): Promise<void> {
  const entryNos = await listRawEntryNos(paths.rawDir);
  const parsed = await Promise.all(entryNos.map(async (no) => parse(await readRaw(paths.rawDir, no), no, deps)));
  const days = buildDayFiles(parsed.filter((e): e is ParsedEntry => e !== null), deps.thresholds);
  await writeOutputs(paths, days, buildIndex(days, deps.now().toISOString()));
  deps.log(`解析 ${entryNos.length} 記事 → ${days.length} 日分`);
}

export async function runIngest(deps: IngestDeps): Promise<IngestResult> {
  const paths = dataPaths(deps.dataDir);
  const latest = await fetchLatestEntryNo(deps.fetchFn);
  const targets = planTargets(await listRawEntryNos(paths.rawDir), latest);
  deps.log(`最新の記事 ${latest}、取得 ${targets.length} 件`);
  const result = await fetchTargets(targets, latest, deps, paths);
  await rebuild(paths, deps);
  return result;
}
