import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { loadStationsConfig, loadThresholds } from "../config";
import { runIngest } from "./run";

const REQUEST_TIMEOUT_MS = 30_000; // 応答のないリクエストで止まらないようにする
const root = process.cwd();
const log = (message: string): void => {
  process.stdout.write(`${message}\n`);
};

try {
  const [thresholds, stations] = await Promise.all([
    loadThresholds(join(root, "config/thresholds.json")),
    loadStationsConfig(join(root, "config/stations.json")),
  ]);
  const result = await runIngest({
    fetchFn: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
    dataDir: join(root, "data"),
    thresholds,
    stationReplacements: stations.replacements,
    now: () => new Date(),
    sleep: async (ms) => {
      await sleep(ms);
    },
    log,
  });
  log(`保存 ${result.fetched.length} 件、削除済み ${result.deleted.length} 件、失敗 ${result.failures.length} 件`);
  result.failures.forEach((failure) => process.stderr.write(`失敗: ${failure}\n`));
  if (result.failures.length > 0) process.exitCode = 1;
} catch (error: unknown) {
  process.stderr.write(`取り込みに失敗: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
}
