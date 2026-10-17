import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadStationsConfig } from "../src/config";
import { entryUrl } from "../src/ingest/blog";
import { compareToBaseline, type Baseline, parseBaseline, summarizeCorpus } from "../src/ingest/corpus";
import { dataPaths, listRawEntryNos, readRaw } from "../src/ingest/files";
import { parseEntry } from "../src/parse/parseEntry";
import type { ParsedEntry } from "../src/types";

async function loadBaseline(): Promise<Baseline | null> {
  try {
    return parseBaseline(JSON.parse(await readFile(baselineFile, "utf8")));
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(`基準ファイルを読めません。先に npm run corpus:report で作ってください: ${reason}\n`);
    return null;
  }
}

const root = process.cwd();
const baselineFile = join(root, "reports/corpus-baseline.json");
const isCheck = process.argv.includes("--check");
const out = (message: string): void => {
  process.stdout.write(`${message}\n`);
};

const { rawDir } = dataPaths(join(root, "data"));
const { replacements } = await loadStationsConfig(join(root, "config/stations.json"));
const entryNos = await listRawEntryNos(rawDir);
const parsed = await Promise.all(
  entryNos.map(async (no) =>
    parseEntry(await readRaw(rawDir, no), { entryNo: no, sourceUrl: entryUrl(no), stationReplacements: replacements }),
  ),
);
const readable = parsed.filter((e): e is ParsedEntry => e !== null);
const unparsedCount = parsed.length - readable.length;
const summary = summarizeCorpus(readable);
out(`記事 ${summary.entries}（観測あり ${summary.withObservations}）、読めた ${summary.ok} 件、要確認 ${summary.review} 件`);
if (unparsedCount > 0) out(`記事として読めなかった保存ファイル: ${unparsedCount} 件`);

if (isCheck) {
  const baseline = await loadBaseline();
  if (baseline === null) {
    process.exitCode = 1;
  } else {
    const problems = compareToBaseline(summary, baseline);
    problems.forEach((problem) => process.stderr.write(`悪化: ${problem}\n`));
    if (problems.length > 0) process.exitCode = 1;
  }
} else {
  await mkdir(join(root, "reports"), { recursive: true });
  await writeFile(baselineFile, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  out(`基準を書きました: ${baselineFile}`);
}
