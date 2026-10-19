import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { EnvDayFile } from "../types";

const ENV_FILE = /^(\d{4}-\d{2}-\d{2})\.json$/;

const sectionSchema = z.looseObject({
  status: z.enum(["ok", "missing", "error"]),
  message: z.string().nullable(),
  data: z.unknown(),
});

// 保存済みファイルの最低限の形。data の中身までは調べない
const envDayFileSchema = z.looseObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fetchedAt: z.string(),
  moon: z.looseObject({ age: z.number(), tideName: z.string() }),
  weather: sectionSchema,
  wind: sectionSchema,
  tide: sectionSchema,
  seaTemp: sectionSchema,
  current: sectionSchema,
});

async function readEnvDay(path: string): Promise<EnvDayFile> {
  try {
    return envDayFileSchema.parse(JSON.parse(await readFile(path, "utf8"))) as EnvDayFile;
  } catch (error: unknown) {
    throw new Error(`${path} を読めない: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

export function envDir(dataDir: string): string {
  return join(dataDir, "env");
}

async function listNames(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

// 保存済みの環境データ（日付 → 中身）。壊れたファイルは名前を付けて失敗させる
export async function readEnvDays(dir: string): Promise<ReadonlyMap<string, EnvDayFile>> {
  const names = (await listNames(dir)).filter((name) => ENV_FILE.test(name));
  const entries = await Promise.all(
    names.map(async (name): Promise<[string, EnvDayFile]> => {
      const path = join(dir, name);
      const date = name.slice(0, -".json".length);
      const day = await readEnvDay(path);
      if (day.date !== date) throw new Error(`${path} の日付がファイル名と合わない: ${day.date}`);
      return [date, day];
    }),
  );
  return new Map(entries);
}

export async function writeEnvDay(dir: string, day: EnvDayFile): Promise<void> {
  if (!ENV_FILE.test(`${day.date}.json`)) throw new Error(`日付の形が正しくない: ${day.date}`);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${day.date}.json`), `${JSON.stringify(day, null, 2)}\n`, "utf8");
}
