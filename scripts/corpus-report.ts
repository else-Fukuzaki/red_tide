import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadStationsConfig } from "../src/config";
import { entryUrl } from "../src/ingest/blog";
import { compareToBaseline, parseBaseline, summarizeCorpus } from "../src/ingest/corpus";
import { dataPaths, listRawEntryNos, readRaw } from "../src/ingest/files";
import { parseEntry } from "../src/parse/parseEntry";
import type { ParsedEntry } from "../src/types";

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
const summary = summarizeCorpus(parsed.filter((e): e is ParsedEntry => e !== null));
out(`記事 ${summary.entries}（観測あり ${summary.withObservations}）、読めた ${summary.ok} 件、要確認 ${summary.review} 件`);

if (isCheck) {
  const baseline = parseBaseline(JSON.parse(await readFile(baselineFile, "utf8")));
  const problems = compareToBaseline(summary, baseline);
  problems.forEach((problem) => process.stderr.write(`悪化: ${problem}\n`));
  if (problems.length > 0) process.exitCode = 1;
} else {
  await mkdir(join(root, "reports"), { recursive: true });
  await writeFile(baselineFile, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  out(`基準を書きました: ${baselineFile}`);
}
