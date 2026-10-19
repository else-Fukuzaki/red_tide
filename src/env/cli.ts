import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { runEnv } from "./run";

const REQUEST_TIMEOUT_MS = 30_000; // 応答のないリクエストで止まらないようにする
// IPv4 の接続を待つ時間。既定の 250ms では、日本からドイツの Open-Meteo への接続（約 340ms）を待たずに
// IPv6 に切り替え、IPv6 が使えない回線では失敗する（2026-10-19 確認）
const IPV4_ATTEMPT_TIMEOUT_MS = 2000;

setDefaultAutoSelectFamilyAttemptTimeout(IPV4_ATTEMPT_TIMEOUT_MS);

const log = (message: string): void => {
  process.stdout.write(`${message}\n`);
};

try {
  const result = await runEnv({
    fetchFn: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
    dataDir: join(process.cwd(), "data"),
    now: () => new Date(),
    sleep: async (ms) => {
      await sleep(ms);
    },
    log,
  });
  log(`保存 ${result.written.length} 日、取れなかったデータ ${result.errors.length} 件`);
  if (result.errors.length > 0) process.exitCode = 1;
} catch (error: unknown) {
  process.stderr.write(`環境データの取得に失敗: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
}
