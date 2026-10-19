import type { FetchLike } from "../ingest/blog";
import { dataPaths, listObservationDates } from "../ingest/files";
import { collectEnvDay } from "./collect";
import { envDir, readEnvDays, writeEnvDay } from "./files";
import { memoizedFetchText, throttle } from "./http";
import { errorMessages, jstDate, planEnvDates } from "./plan";

export interface EnvDeps {
  fetchFn: FetchLike;
  dataDir: string;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  log: (message: string) => void;
}

export interface EnvResult {
  written: string[];
  errors: string[];
}

const REQUEST_INTERVAL_MS = 1000; // どのデータ源にも1秒に1件

// 観測日ごとに環境データを取って data/env/YYYY-MM-DD.json に保存する。1日ずつ書くので途中で止まっても続きから取れる
export async function runEnv(deps: EnvDeps): Promise<EnvResult> {
  const dates = await listObservationDates(dataPaths(deps.dataDir).observationsDir);
  const dir = envDir(deps.dataDir);
  const targets = planEnvDates(dates, await readEnvDays(dir), jstDate(deps.now()));
  deps.log(`観測日 ${dates.length} 日、環境データを取る日 ${targets.length} 日`);
  const get = memoizedFetchText(throttle(deps.fetchFn, deps.sleep, REQUEST_INTERVAL_MS));
  let result: EnvResult = { written: [], errors: [] };
  for (const date of targets) {
    const day = await collectEnvDay(date, get, deps.now().toISOString());
    await writeEnvDay(dir, day);
    const errors = errorMessages(day);
    errors.forEach((message) => deps.log(message));
    result = { written: [...result.written, date], errors: [...result.errors, ...errors] };
  }
  return result;
}
