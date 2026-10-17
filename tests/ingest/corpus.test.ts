import { describe, expect, it } from "vitest";
import { compareToBaseline, parseBaseline, summarizeCorpus } from "../../src/ingest/corpus";
import type { Observation, ParsedEntry } from "../../src/types";

function observation(status: Observation["status"], raw = ""): Observation {
  return {
    date: "2026-06-22",
    time: null,
    station: "琵琶首",
    category: "offshore",
    species: "unknown",
    depths: [],
    depthsAssumed: false,
    trend: null,
    status,
    reviewReason: status === "ok" ? null : "理由",
    raw,
    sourceUrl: "",
  };
}

function entry(entryNo: number, observations: Observation[]): ParsedEntry {
  return { entryNo, date: "2026-06-22", title: "t", sourceUrl: "", comment: [], bodyLineCount: 20, observations };
}

describe("summarizeCorpus", () => {
  it("記事ごと・全体の件数と要確認の行を集計する", () => {
    const summary = summarizeCorpus([
      entry(1, [observation("ok"), observation("needs_review", "(1,-3,2)")]),
      entry(2, []),
    ]);

    expect(summary).toEqual({
      entries: 2,
      withObservations: 1,
      ok: 1,
      review: 1,
      byEntry: { "1": { ok: 1, review: 1 }, "2": { ok: 0, review: 0 } },
      reviewLines: [{ entryNo: 1, reason: "理由", raw: "(1,-3,2)" }],
    });
  });
});

describe("compareToBaseline", () => {
  const baseline = { byEntry: { "1": { ok: 10, review: 1 }, "2": { ok: 5, review: 0 } } };

  it("悪化が無ければ空", () => {
    const current = summarizeCorpus([entry(1, Array.from({ length: 10 }, () => observation("ok"))), entry(2, Array.from({ length: 6 }, () => observation("ok")))]);

    expect(compareToBaseline(current, baseline)).toEqual([]);
  });

  it("読めた件数の減少・要確認の増加・記事の消失を報告する", () => {
    const current = summarizeCorpus([entry(1, [...Array.from({ length: 9 }, () => observation("ok")), observation("needs_review"), observation("needs_review")])]);

    expect(compareToBaseline(current, baseline)).toEqual([
      "blog-entry-1: 読めた件数 10 → 9",
      "blog-entry-1: 要確認 1 → 2",
      "blog-entry-2: 基準にあるが今回は無い",
    ]);
  });
});

describe("parseBaseline", () => {
  it("形が違えば拒否する", () => {
    expect(() => parseBaseline({ byEntry: { "1": { ok: "x" } } })).toThrow();
  });
});
