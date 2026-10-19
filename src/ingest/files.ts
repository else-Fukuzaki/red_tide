import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DayFile, IndexFile } from "../types";

export interface DataPaths {
  rawDir: string;
  observationsDir: string;
  indexFile: string;
}

const RAW_FILE = /^entry-(\d+)\.html$/;
const DATE_FORMAT = /^\d{4}-\d{2}-\d{2}$/;
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;

export function dataPaths(dataDir: string): DataPaths {
  return {
    rawDir: join(dataDir, "raw"),
    observationsDir: join(dataDir, "observations"),
    indexFile: join(dataDir, "index.json"),
  };
}

export function rawFileName(entryNo: number): string {
  return `entry-${String(entryNo).padStart(3, "0")}.html`;
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT";
}

async function listFiles(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (error: unknown) {
    if (isNotFound(error)) return [];
    throw error;
  }
}

export async function listRawEntryNos(rawDir: string): Promise<number[]> {
  const names = await listFiles(rawDir);
  return names
    .flatMap((name) => {
      const match = RAW_FILE.exec(name);
      return match ? [Number(match[1])] : [];
    })
    .sort((a, b) => a - b);
}

// 日別ファイルがある観測日（古い順）
export async function listObservationDates(observationsDir: string): Promise<string[]> {
  const names = await listFiles(observationsDir);
  return names
    .filter((name) => DAY_FILE.test(name))
    .map((name) => name.slice(0, -".json".length))
    .sort();
}

export async function readRaw(rawDir: string, entryNo: number): Promise<string> {
  return readFile(join(rawDir, rawFileName(entryNo)), "utf8");
}

export async function writeRaw(rawDir: string, entryNo: number, html: string): Promise<void> {
  await mkdir(rawDir, { recursive: true });
  await writeFile(join(rawDir, rawFileName(entryNo)), html, "utf8");
}

async function writeJson(path: string, data: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

// 日別ファイルは毎回すべて作り直す。先に新しいファイルを書き、そのあと raw から消えた日のファイルを削除する。
export async function writeOutputs(paths: DataPaths, days: readonly DayFile[], index: IndexFile): Promise<void> {
  const invalid = days.find((d) => !DATE_FORMAT.test(d.date));
  if (invalid) throw new Error(`日付の形が正しくない: ${invalid.date}`);
  await mkdir(paths.observationsDir, { recursive: true });
  await Promise.all(days.map((d) => writeJson(join(paths.observationsDir, `${d.date}.json`), d)));
  const keep = new Set(days.map((d) => `${d.date}.json`));
  const stale = (await listFiles(paths.observationsDir)).filter((name) => DAY_FILE.test(name) && !keep.has(name));
  await Promise.all(stale.map((name) => rm(join(paths.observationsDir, name))));
  await writeJson(paths.indexFile, index);
}
