// 画面の試作用データ: 実記事（フィクスチャ）を解析・判定して JSON にする
import { readFileSync, writeFileSync } from "node:fs";
import { loadStationsConfig, loadThresholds } from "../src/config";
import { buildDayFiles } from "../src/ingest/build";
import { parseEntry } from "../src/parse/parseEntry";
import type { ParsedEntry } from "../src/types";

const ENTRY_NOS = [280, 281];
const thresholds = await loadThresholds("config/thresholds.json");
const { replacements } = await loadStationsConfig("config/stations.json");
const entries = ENTRY_NOS.map((no) =>
  parseEntry(readFileSync(`tests/fixtures/entry-${no}.html`, "utf8"), {
    entryNo: no,
    sourceUrl: `https://kanriakashiwo.blog.fc2.com/blog-entry-${no}.html`,
    stationReplacements: replacements,
  }),
).filter((e): e is ParsedEntry => e !== null);
const days = buildDayFiles(entries, thresholds);
writeFileSync("prototype/mock-days.json", `${JSON.stringify(days)}\n`);
process.stdout.write([...new Set(days.flatMap((d) => d.observations.map((o) => `${o.category}\t${o.station}`)))].join("\n") + "\n");
