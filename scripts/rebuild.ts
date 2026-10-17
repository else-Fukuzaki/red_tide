// 保存済みの記事（data/raw）だけから data/observations と data/index.json を作り直す。ブログには取りに行かない。
import { join } from "node:path";
import { loadStationsConfig, loadThresholds } from "../src/config";
import { rebuildOutputs } from "../src/ingest/run";

const root = process.cwd();
const log = (message: string): void => {
  process.stdout.write(`${message}\n`);
};

try {
  const [thresholds, stations] = await Promise.all([
    loadThresholds(join(root, "config/thresholds.json")),
    loadStationsConfig(join(root, "config/stations.json")),
  ]);
  const failures = await rebuildOutputs({
    dataDir: join(root, "data"),
    thresholds,
    stationReplacements: stations.replacements,
    now: () => new Date(),
    log,
  });
  failures.forEach((failure) => process.stderr.write(`失敗: ${failure}\n`));
  if (failures.length > 0) process.exitCode = 1;
} catch (error: unknown) {
  process.stderr.write(`作り直しに失敗: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
}
