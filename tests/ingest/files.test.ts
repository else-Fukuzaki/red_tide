import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dataPaths, listObservationDates, listRawEntryNos, rawFileName, readRaw, writeOutputs, writeRaw } from "../../src/ingest/files";
import type { DayFile } from "../../src/types";

let dataDir = "";

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "red-tide-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function day(date: string): DayFile {
  return { date, entries: [], observations: [], summary: { date, maxLevel: null, recordCount: 0, reviewCount: 0 } };
}

describe("raw の読み書き", () => {
  it("3桁にそろえたファイル名", () => {
    expect(rawFileName(7)).toBe("entry-007.html");
    expect(rawFileName(1234)).toBe("entry-1234.html");
  });

  it("フォルダが無ければ空の一覧", async () => {
    await expect(listRawEntryNos(dataPaths(dataDir).rawDir)).resolves.toEqual([]);
  });

  it("書いた記事を番号順に列挙して読める（他のファイルは無視）", async () => {
    const { rawDir } = dataPaths(dataDir);
    await writeRaw(rawDir, 281, "<html>281</html>");
    await writeRaw(rawDir, 7, "<html>7</html>");
    await writeFile(join(rawDir, "memo.txt"), "x");

    await expect(listRawEntryNos(rawDir)).resolves.toEqual([7, 281]);
    await expect(readRaw(rawDir, 7)).resolves.toBe("<html>7</html>");
  });
});

describe("writeOutputs", () => {
  it("日別ファイルと索引を書き、無くなった日のファイルを消す", async () => {
    const paths = dataPaths(dataDir);
    await mkdir(paths.observationsDir, { recursive: true });
    await writeFile(join(paths.observationsDir, "2020-01-01.json"), "{}");
    await writeFile(join(paths.observationsDir, "README.md"), "keep");

    await writeOutputs(paths, [day("2026-06-22")], { generatedAt: "t", latestDate: "2026-06-22", dates: [] });

    expect((await readdir(paths.observationsDir)).sort()).toEqual(["2026-06-22.json", "README.md"]);
    expect(JSON.parse(await readFile(join(paths.observationsDir, "2026-06-22.json"), "utf8"))).toEqual(day("2026-06-22"));
    expect(await readFile(paths.indexFile, "utf8")).toBe(
      `${JSON.stringify({ generatedAt: "t", latestDate: "2026-06-22", dates: [] }, null, 2)}\n`,
    );
  });

  it("日付の形が正しくなければ何も書かずに失敗する", async () => {
    const paths = dataPaths(dataDir);

    await expect(
      writeOutputs(paths, [day("2026-06-22"), day("../evil")], { generatedAt: "t", latestDate: null, dates: [] }),
    ).rejects.toThrow("日付の形が正しくない: ../evil");

    await expect(readdir(dataDir)).resolves.toEqual([]);
  });

  it("同じ日のファイルが既にあれば上書きする", async () => {
    const paths = dataPaths(dataDir);
    await mkdir(paths.observationsDir, { recursive: true });
    await writeFile(join(paths.observationsDir, "2026-06-22.json"), '{"old":true}');

    await writeOutputs(paths, [day("2026-06-22")], { generatedAt: "t", latestDate: null, dates: [] });

    expect(JSON.parse(await readFile(join(paths.observationsDir, "2026-06-22.json"), "utf8"))).toEqual(day("2026-06-22"));
  });

  it("日別ファイルは改行で終わる", async () => {
    const paths = dataPaths(dataDir);

    await writeOutputs(paths, [day("2026-06-22")], { generatedAt: "t", latestDate: null, dates: [] });

    expect((await readFile(join(paths.observationsDir, "2026-06-22.json"), "utf8")).endsWith("}\n")).toBe(true);
  });
});

describe("listObservationDates", () => {
  it("日別ファイルの日付を古い順に返し、ほかのファイルは無視する。フォルダが無ければ空", async () => {
    const dir = dataPaths(dataDir).observationsDir;
    expect(await listObservationDates(dir)).toEqual([]);
    await mkdir(dir, { recursive: true });
    await Promise.all(["2026-06-22.json", "2021-07-07.json", "index.json", "2026-06-21.txt"].map((name) => writeFile(join(dir, name), "{}")));
    expect(await listObservationDates(dir)).toEqual(["2021-07-07", "2026-06-22"]);
  });
});
