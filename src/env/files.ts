import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EnvDayFile } from "../types";

const ENV_FILE = /^(\d{4}-\d{2}-\d{2})\.json$/;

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
      try {
        return [name.slice(0, -".json".length), JSON.parse(await readFile(path, "utf8")) as EnvDayFile];
      } catch (error: unknown) {
        throw new Error(`${path} を読めない: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }),
  );
  return new Map(entries);
}

export async function writeEnvDay(dir: string, day: EnvDayFile): Promise<void> {
  if (!ENV_FILE.test(`${day.date}.json`)) throw new Error(`日付の形が正しくない: ${day.date}`);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${day.date}.json`), `${JSON.stringify(day, null, 2)}\n`, "utf8");
}
