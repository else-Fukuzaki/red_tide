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

// 保存済みの記事から作り直すだけなら取得まわりは要らない
export type RebuildDeps = Pick<IngestDeps, "dataDir" | "thresholds" | "stationReplacements" | "now" | "log">;

export interface IngestResult {
  fetched: number[];
  deleted: number[];
  failures: string[];
}

const REQUEST_INTERVAL_MS = 1000; // ブログに負担をかけないよう1秒に1件

function parse(html: string, entryNo: number, deps: Pick<IngestDeps, "stationReplacements">): ParsedEntry | null {
  return parseEntry(html, { entryNo, sourceUrl: entryUrl(entryNo), stationReplacements: deps.stationReplacements });
}

type FetchOutcome =
  | { kind: "saved" }
  | { kind: "deleted" }
  // stop: true なら以降の対象は取得せず、次回の実行でやり直す
  | { kind: "failed"; message: string; stop: boolean };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 本文はあるのに観測を1件も読めない記事（書式が変わった可能性）。どちらの場合も失敗として知らせて続ける。
// 保存済みがあれば空のデータで上書きしない。保存済みが無ければ、元 HTML が正なので保存しておく
// （以後は取り直さないが、パーサを直したあと npm run rebuild で読み直せる）。
async function handleSuspicious(entryNo: number, html: string, isSaved: boolean, paths: DataPaths): Promise<FetchOutcome> {
  if (isSaved) {
    return { kind: "failed", message: `blog-entry-${entryNo}: 本文はあるのに観測を1件も読めないため保存せず前回のまま`, stop: false };
  }
  await writeRaw(paths.rawDir, entryNo, html);
  return { kind: "failed", message: `blog-entry-${entryNo}: 本文はあるのに観測を1件も読めない（保存はした）`, stop: false };
}

// 1件取得して保存する。保存しなかった理由や読めなかった理由があれば failed を返す。
async function fetchOne(entryNo: number, isSaved: boolean, deps: IngestDeps, paths: DataPaths): Promise<FetchOutcome> {
  const fetched = await fetchEntry(entryNo, deps.fetchFn);
  if (fetched.kind === "deleted") return { kind: "deleted" };
  const parsed = parse(fetched.html, entryNo, deps);
  // 記事でないページを飛ばして後続を保存すると、この記事は再取得されなくなるので止める
  if (!parsed) return { kind: "failed", message: `blog-entry-${entryNo}: 記事の形をしていない（保存しない）`, stop: true };
  if (isSuspiciousEntry(parsed)) return handleSuspicious(entryNo, fetched.html, isSaved, paths);
  await writeRaw(paths.rawDir, entryNo, fetched.html);
  return { kind: "saved" };
}

async function fetchOneSafely(entryNo: number, isSaved: boolean, deps: IngestDeps, paths: DataPaths): Promise<FetchOutcome> {
  try {
    return await fetchOne(entryNo, isSaved, deps, paths);
  } catch (error: unknown) {
    return { kind: "failed", message: `blog-entry-${entryNo}: ${errorMessage(error)}`, stop: true };
  }
}

async function fetchTargets(
  targets: number[],
  savedEntryNos: ReadonlySet<number>,
  deps: IngestDeps,
  paths: DataPaths,
): Promise<IngestResult> {
  let result: IngestResult = { fetched: [], deleted: [], failures: [] };
  for (const [i, entryNo] of targets.entries()) {
    // 待つのは最初の1件を除く 対象数 - 1 回
    if (i > 0) await deps.sleep(REQUEST_INTERVAL_MS);
    const outcome = await fetchOneSafely(entryNo, savedEntryNos.has(entryNo), deps, paths);
    if (outcome.kind === "saved") {
      result = { ...result, fetched: [...result.fetched, entryNo] };
    } else if (outcome.kind === "deleted") {
      result = { ...result, deleted: [...result.deleted, entryNo] };
    } else {
      deps.log(outcome.message);
      result = { ...result, failures: [...result.failures, outcome.message] };
      if (outcome.stop) break;
    }
  }
  return result;
}

// 保存済みの全記事を解析し直して日別ファイルと索引を作り直す（冪等・ネットワークを使わない）。
// 解析できなかった記事の失敗を返す。
export async function rebuildOutputs(deps: RebuildDeps): Promise<string[]> {
  const paths = dataPaths(deps.dataDir);
  const entryNos = await listRawEntryNos(paths.rawDir);
  const parsed = await Promise.all(entryNos.map(async (no) => ({ no, entry: parse(await readRaw(paths.rawDir, no), no, deps) })));
  const failures = parsed.filter((p) => p.entry === null).map((p) => `blog-entry-${p.no}: 保存済みの HTML を解析できない`);
  failures.forEach((message) => deps.log(message));
  const days = buildDayFiles(
    parsed.map((p) => p.entry).filter((e): e is ParsedEntry => e !== null),
    deps.thresholds,
  );
  await writeOutputs(paths, days, buildIndex(days, deps.now().toISOString()));
  deps.log(`解析 ${entryNos.length} 記事 → ${days.length} 日分`);
  return failures;
}

export async function runIngest(deps: IngestDeps): Promise<IngestResult> {
  const paths = dataPaths(deps.dataDir);
  const latest = await fetchLatestEntryNo(deps.fetchFn);
  const saved = await listRawEntryNos(paths.rawDir);
  const targets = planTargets(saved, latest);
  deps.log(`最新の記事 ${latest}、取得 ${targets.length} 件`);
  const result = await fetchTargets(targets, new Set(saved), deps, paths);
  // 取得が途中で止まっても、保存済みの記事から必ず作り直す
  const rebuildFailures = await rebuildOutputs(deps);
  return { ...result, failures: [...result.failures, ...rebuildFailures] };
}
