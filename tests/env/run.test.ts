import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyUrl } from "../../src/env/amedas";
import { envDir, writeEnvDay } from "../../src/env/files";
import { runEnv, type EnvDeps } from "../../src/env/run";
import { tideUrl } from "../../src/env/tide";
import type { FetchLike } from "../../src/ingest/blog";
import { dataPaths } from "../../src/ingest/files";
import type { EnvDayFile } from "../../src/types";
import { envDay } from "./fixtures";
import { savedResponses } from "./sources";

let dataDir = "";

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "red-tide-env-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

async function addObservationDays(dates: readonly string[]): Promise<void> {
  const dir = dataPaths(dataDir).observationsDir;
  await mkdir(dir, { recursive: true });
  await Promise.all(dates.map((date) => writeFile(join(dir, `${date}.json`), "{}")));
}

function fakeFetch(responses: ReadonlyMap<string, string>): FetchLike & { urls: string[] } {
  const urls: string[] = [];
  const fetchFn = async (url: string): Promise<Response> => {
    urls.push(url);
    const body = responses.get(url);
    return body === undefined ? new Response("", { status: 404 }) : new Response(body, { status: 200 });
  };
  return Object.assign(fetchFn, { urls });
}

function deps(fetchFn: FetchLike, overrides: Partial<EnvDeps> = {}): EnvDeps {
  return {
    fetchFn,
    dataDir,
    now: () => new Date("2026-06-23T10:00:00Z"),
    sleep: async () => undefined,
    log: () => undefined,
    ...overrides,
  };
}

async function readDay(date: string): Promise<EnvDayFile> {
  return JSON.parse(await readFile(join(envDir(dataDir), `${date}.json`), "utf8")) as EnvDayFile;
}

describe("runEnv", () => {
  it("観測日ごとに環境データを保存し、同じページは1度だけ取って、取得の間に1秒待つ", async () => {
    await addObservationDays(["2021-07-07", "2026-06-22"]);
    const responses = new Map(savedResponses());
    responses.set(dailyUrl(2021, 7), responses.get(dailyUrl(2026, 6)) ?? ""); // 2021-07-07 の行は無い → missing
    const fetchFn = fakeFetch(responses);
    const sleep = vi.fn(async () => undefined);
    const result = await runEnv(deps(fetchFn, { sleep }));

    expect(result.written).toEqual(["2021-07-07", "2026-06-22"]);
    expect((await readDay("2026-06-22")).seaTemp.data).toEqual({ celsius: 25.07, source: "open-meteo" });
    expect((await readDay("2021-07-07")).seaTemp.data).toEqual({ celsius: 26.85, source: "oisst" });
    expect(new Set(fetchFn.urls).size).toBe(fetchFn.urls.length);
    expect(sleep).toHaveBeenCalledTimes(fetchFn.urls.length - 1);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("同じ月の観測日が2つあっても、日ごとのページと潮位表は1度だけ取る", async () => {
    await addObservationDays(["2026-06-21", "2026-06-22"]); // 2026-06-21 の時間ごとのページなどは保存していない → その分は error
    const fetchFn = fakeFetch(savedResponses());
    await runEnv(deps(fetchFn));
    expect(fetchFn.urls.filter((url) => url === dailyUrl(2026, 6))).toHaveLength(1);
    expect(fetchFn.urls.filter((url) => url === tideUrl(2026))).toHaveLength(1);
  });

  it("取れなかったデータ源を errors に返し、ログに出す", async () => {
    await addObservationDays(["2021-07-07"]); // 2021 年の潮位表と時間ごとのページは保存していない
    const log = vi.fn();
    const result = await runEnv(deps(fakeFetch(savedResponses()), { log }));
    expect(result.errors.map((m) => m.split(":")[0])).toEqual(["2021-07-07 weather", "2021-07-07 wind", "2021-07-07 tide"]);
    expect(log).toHaveBeenCalledWith(result.errors[0]);
  });

  it("取得済みで error の無い古い日は取り直さない", async () => {
    await addObservationDays(["2026-06-01"]);
    await writeEnvDay(envDir(dataDir), envDay("2026-06-01"));
    const fetchFn = fakeFetch(savedResponses());
    const result = await runEnv(deps(fetchFn));
    expect(result).toEqual({ written: [], errors: [] });
    expect(fetchFn.urls).toEqual([]);
    expect(await readdir(envDir(dataDir))).toEqual(["2026-06-01.json"]);
  });

  it("観測日が無ければ何もしない", async () => {
    expect(await runEnv(deps(fakeFetch(new Map())))).toEqual({ written: [], errors: [] });
  });
});
