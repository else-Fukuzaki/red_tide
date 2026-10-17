import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadThresholds } from "../../src/config";
import { entryUrl, type FetchLike } from "../../src/ingest/blog";
import { dataPaths, readRaw, writeRaw } from "../../src/ingest/files";
import { rebuildOutputs, runIngest, type IngestDeps } from "../../src/ingest/run";
import type { IndexFile } from "../../src/types";
import { loadFixture } from "../helpers";

const thresholds = await loadThresholds("config/thresholds.json");
const RSS_URL = "https://kanriakashiwo.blog.fc2.com/?xml";
const BROKEN_HTML =
  '<p class="entry_date">2026/06/22</p><h2>6/22 赤潮調査情報</h2>' +
  Array.from({ length: 10 }, (_, i) => `<div>文章${i}</div>`).join("") +
  '<div class="fc2_footer"></div>';

let dataDir = "";

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "red-tide-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function fakeFetch(entries: Record<number, () => Response>): FetchLike {
  return async (url: string) => {
    if (url === RSS_URL) return new Response(loadFixture("rss.xml"), { status: 200 });
    const found = Object.entries(entries).find(([no]) => entryUrl(Number(no)) === url);
    if (!found) throw new Error(`unexpected ${url}`);
    return found[1]();
  };
}

function deps(fetchFn: FetchLike, overrides: Partial<IngestDeps> = {}): IngestDeps {
  return {
    fetchFn,
    dataDir,
    thresholds,
    stationReplacements: [["幤", "幣"]],
    now: () => new Date("2026-10-17T10:00:00.000Z"),
    sleep: vi.fn(async () => {}),
    log: vi.fn(),
    ...overrides,
  };
}

describe("runIngest", () => {
  it("新しい記事と最新3件を取得し、削除済みを飛ばし、日別ファイルと索引を作る", async () => {
    const { rawDir, observationsDir, indexFile } = dataPaths(dataDir);
    await writeRaw(rawDir, 280, "古い 280");
    const options = deps(
      fakeFetch({
        279: () => new Response(null, { status: 302, headers: { location: "https://error.fc2.com/blog/e/404/" } }),
        280: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        281: () => new Response(loadFixture("entry-281.html"), { status: 200 }),
      }),
    );

    const result = await runIngest(options);

    expect(result).toEqual({ fetched: [280, 281], deleted: [279], failures: [] });
    // sleep は 取得対象数 - 1 回（最初の1件の前は待たない）。対象は 279〜281 の3件
    expect(options.sleep).toHaveBeenCalledTimes(2);
    expect(options.sleep).toHaveBeenCalledWith(1000);
    expect(await readRaw(rawDir, 280)).toBe(loadFixture("entry-280.html"));
    const index = JSON.parse(await readFile(indexFile, "utf8")) as IndexFile;
    expect(index.generatedAt).toBe("2026-10-17T10:00:00.000Z");
    expect(index.dates.map((d) => [d.date, d.recordCount, d.reviewCount])).toEqual([
      ["2026-06-22", 47, 0],
      ["2026-06-21", 40, 4],
    ]);
    const day = JSON.parse(await readFile(join(observationsDir, "2026-06-22.json"), "utf8"));
    expect(day.entries[0].sourceUrl).toBe(entryUrl(281));
  });

  it("取り直した記事が読めなければ保存済みを上書きせず前回のままにし、失敗として返す", async () => {
    const { rawDir } = dataPaths(dataDir);
    await writeRaw(rawDir, 279, loadFixture("entry-280.html"));
    await writeRaw(rawDir, 280, loadFixture("entry-280.html"));
    await writeRaw(rawDir, 281, loadFixture("entry-281.html"));
    const options = deps(
      fakeFetch({
        279: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        280: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        281: () => new Response(BROKEN_HTML, { status: 200 }),
      }),
    );

    const result = await runIngest(options);

    const message = "blog-entry-281: 本文はあるのに観測を1件も読めないため保存せず前回のまま";
    expect(result.failures).toEqual([message]);
    expect(options.log).toHaveBeenCalledWith(message);
    expect(await readRaw(rawDir, 281)).toBe(loadFixture("entry-281.html"));
  });

  it("保存していない新しい記事が読めなければ、保存したうえで失敗として返す（パーサ修正後に読み直せるように）", async () => {
    const { rawDir } = dataPaths(dataDir);
    await writeRaw(rawDir, 279, loadFixture("entry-280.html"));
    await writeRaw(rawDir, 280, loadFixture("entry-280.html"));
    const options = deps(
      fakeFetch({
        279: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        280: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        281: () => new Response(BROKEN_HTML, { status: 200 }),
      }),
    );

    const result = await runIngest(options);

    const message = "blog-entry-281: 本文はあるのに観測を1件も読めない（保存はした）";
    expect(result.failures).toEqual([message]);
    expect(options.log).toHaveBeenCalledWith(message);
    expect(result.fetched).toEqual([279, 280]);
    expect(await readRaw(rawDir, 281)).toBe(BROKEN_HTML);
  });

  it("追いつき中の古い記事（最新3件より前）が読めなくても、保存して失敗として返し、残りの取得を続ける", async () => {
    const { rawDir } = dataPaths(dataDir);
    await writeRaw(rawDir, 276, loadFixture("entry-280.html"));
    const options = deps(
      fakeFetch({
        277: () => new Response(BROKEN_HTML, { status: 200 }),
        278: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        279: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        280: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        281: () => new Response(loadFixture("entry-281.html"), { status: 200 }),
      }),
    );

    const result = await runIngest(options);

    expect(result.failures).toEqual(["blog-entry-277: 本文はあるのに観測を1件も読めない（保存はした）"]);
    expect(result.fetched).toEqual([278, 279, 280, 281]);
    expect(await readRaw(rawDir, 277)).toBe(BROKEN_HTML);
  });

  it("記事の形でない HTML は保存せず、そこで取得を止めて次回に再取得させる", async () => {
    const requested: number[] = [];
    const track = (no: number, make: () => Response) => () => {
      requested.push(no);
      return make();
    };
    const options = deps(
      fakeFetch({
        279: track(279, () => new Response("<html>maintenance</html>", { status: 200 })),
        280: track(280, () => new Response(loadFixture("entry-280.html"), { status: 200 })),
        281: track(281, () => new Response(loadFixture("entry-281.html"), { status: 200 })),
      }),
    );
    await writeRaw(dataPaths(dataDir).rawDir, 278, loadFixture("entry-280.html"));

    const result = await runIngest(options);

    expect(result.failures).toEqual(["blog-entry-279: 記事の形をしていない（保存しない）"]);
    expect(result.fetched).toEqual([]);
    expect(requested).toEqual([279]);
    expect(options.log).toHaveBeenCalledWith("blog-entry-279: 記事の形をしていない（保存しない）");
  });

  it("途中でネットワーク/HTTP エラーになっても、そこで止めて日別ファイルと索引を作り直す", async () => {
    const requested: number[] = [];
    const track = (no: number, make: () => Response) => () => {
      requested.push(no);
      return make();
    };
    const { rawDir, indexFile } = dataPaths(dataDir);
    await writeRaw(rawDir, 278, loadFixture("entry-280.html"));
    const options = deps(
      fakeFetch({
        279: track(279, () => new Response(loadFixture("entry-280.html"), { status: 200 })),
        280: track(280, () => new Response("error", { status: 500 })),
        281: track(281, () => new Response(loadFixture("entry-281.html"), { status: 200 })),
      }),
    );

    const result = await runIngest(options);

    expect(result.fetched).toEqual([279]);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toContain("blog-entry-280");
    expect(result.failures[0]).toContain("HTTP 500");
    expect(requested).toEqual([279, 280]);
    const index = JSON.parse(await readFile(indexFile, "utf8")) as IndexFile;
    expect(index.dates.map((d) => d.date)).toContain("2026-06-21");
  });

  it("解析できない保存済み HTML は失敗として返してログに残し、実行は最後まで進む", async () => {
    const { rawDir, indexFile } = dataPaths(dataDir);
    await writeRaw(rawDir, 278, "<html>broken</html>");
    const options = deps(
      fakeFetch({
        279: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        280: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        281: () => new Response(loadFixture("entry-281.html"), { status: 200 }),
      }),
    );

    const result = await runIngest(options);

    const message = "blog-entry-278: 保存済みの HTML を解析できない";
    expect(result.failures).toEqual([message]);
    expect(options.log).toHaveBeenCalledWith(message);
    expect(result.fetched).toEqual([279, 280, 281]);
    const index = JSON.parse(await readFile(indexFile, "utf8")) as IndexFile;
    expect(index.dates.length).toBeGreaterThan(0);
  });
});

describe("rebuildOutputs", () => {
  it("取得せずに保存済みの記事だけから日別ファイルと索引を作り直し、解析できない記事を失敗として返す", async () => {
    const { rawDir, observationsDir, indexFile } = dataPaths(dataDir);
    await writeRaw(rawDir, 278, "<html>broken</html>");
    await writeRaw(rawDir, 280, loadFixture("entry-280.html"));
    await writeRaw(rawDir, 281, loadFixture("entry-281.html"));
    const log = vi.fn();

    const failures = await rebuildOutputs({
      dataDir,
      thresholds,
      stationReplacements: [["幤", "幣"]],
      now: () => new Date("2026-10-17T10:00:00.000Z"),
      log,
    });

    expect(failures).toEqual(["blog-entry-278: 保存済みの HTML を解析できない"]);
    expect(log).toHaveBeenCalledWith("blog-entry-278: 保存済みの HTML を解析できない");
    expect((await readdir(observationsDir)).sort()).toEqual(["2026-06-21.json", "2026-06-22.json"]);
    const index = JSON.parse(await readFile(indexFile, "utf8")) as IndexFile;
    expect(index).toMatchObject({ generatedAt: "2026-10-17T10:00:00.000Z", latestDate: "2026-06-22" });
    expect(index.dates.map((d) => [d.date, d.recordCount, d.reviewCount])).toEqual([
      ["2026-06-22", 47, 0],
      ["2026-06-21", 40, 4],
    ]);
  });

  it("保存済みの記事が無ければ空の索引を作る", async () => {
    const failures = await rebuildOutputs({ dataDir, thresholds, stationReplacements: [], now: () => new Date(0), log: vi.fn() });

    expect(failures).toEqual([]);
    const index = JSON.parse(await readFile(dataPaths(dataDir).indexFile, "utf8")) as IndexFile;
    expect(index).toEqual({ generatedAt: "1970-01-01T00:00:00.000Z", latestDate: null, dates: [] });
  });
});
