import { describe, expect, it } from "vitest";
import { loadThresholds } from "../../src/config";
import { buildDayFiles, buildIndex, isSuspiciousEntry } from "../../src/ingest/build";
import { parseEntry } from "../../src/parse/parseEntry";
import type { Observation, ParsedEntry } from "../../src/types";
import { loadFixture } from "../helpers";

const thresholds = await loadThresholds("config/thresholds.json");

function entry(overrides: Partial<ParsedEntry>): ParsedEntry {
  return {
    entryNo: 1,
    date: "2026-06-22",
    title: "6/22 赤潮調査情報",
    sourceUrl: "https://example.test/1",
    comment: [],
    bodyLineCount: 20,
    observations: [],
    ...overrides,
  };
}

function observation(value: number, status: Observation["status"] = "ok"): Observation {
  return {
    date: "2026-06-22",
    time: null,
    station: "琵琶首",
    category: "offshore",
    species: "chattonella",
    depths: status === "ok" ? [{ depth: 0, value }] : [],
    depthsAssumed: false,
    trend: null,
    status,
    reviewReason: status === "ok" ? null : "x",
    raw: "",
    sourceUrl: "",
  };
}

describe("isSuspiciousEntry", () => {
  it("記事の形でなければ異常", () => {
    expect(isSuspiciousEntry(null)).toBe(true);
  });

  it("調査情報の記事で本文が10行以上なのに0件なら異常", () => {
    expect(isSuspiciousEntry(entry({ bodyLineCount: 10 }))).toBe(true);
  });

  it("まとめ記事・短い記事・読めた記事は正常", () => {
    expect(isSuspiciousEntry(entry({ title: "8/19 赤潮調査まとめ" }))).toBe(false);
    expect(isSuspiciousEntry(entry({ bodyLineCount: 9 }))).toBe(false);
    expect(isSuspiciousEntry(entry({ observations: [observation(1)] }))).toBe(false);
  });
});

describe("buildDayFiles", () => {
  it("同じ日の記事をまとめ、記事番号順に並べ、判定と集計を付ける", () => {
    const days = buildDayFiles(
      [
        entry({ entryNo: 3, title: "まとめ", comment: ["概況"] }),
        entry({ entryNo: 2, observations: [observation(12), observation(0, "needs_review")] }),
        entry({ entryNo: 1, date: "2026-06-21", observations: [observation(3)] }),
      ],
      thresholds,
    );

    expect(days.map((d) => d.date)).toEqual(["2026-06-21", "2026-06-22"]);
    expect(days[1]?.entries.map((e) => e.entryNo)).toEqual([2, 3]);
    expect(days[1]?.entries[1]).toEqual({ entryNo: 3, title: "まとめ", sourceUrl: "https://example.test/1", comment: ["概況"] });
    expect(days[1]?.summary).toEqual({ date: "2026-06-22", maxLevel: "warning", recordCount: 2, reviewCount: 1 });
    expect(days[0]?.summary.maxLevel).toBe("none");
  });

  it("実記事 281 を組み立てられる", () => {
    const parsed = parseEntry(loadFixture("entry-281.html"), { entryNo: 281, sourceUrl: "u" });
    const [day] = buildDayFiles(parsed ? [parsed] : [], thresholds);

    expect(day?.summary).toEqual({ date: "2026-06-22", maxLevel: "warning", recordCount: 47, reviewCount: 0 });
  });
});

describe("buildIndex", () => {
  it("新しい順の日付一覧と最新日", () => {
    const days = buildDayFiles(
      [entry({ entryNo: 1, date: "2026-06-21" }), entry({ entryNo: 2, date: "2026-06-22" })],
      thresholds,
    );

    expect(buildIndex(days, "2026-10-17T10:00:00.000Z")).toEqual({
      generatedAt: "2026-10-17T10:00:00.000Z",
      latestDate: "2026-06-22",
      dates: [
        { date: "2026-06-22", maxLevel: null, recordCount: 0, reviewCount: 0 },
        { date: "2026-06-21", maxLevel: null, recordCount: 0, reviewCount: 0 },
      ],
    });
  });

  it("データが無ければ latestDate は null", () => {
    expect(buildIndex([], "t").latestDate).toBeNull();
  });
});
