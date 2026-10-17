import { describe, expect, it } from "vitest";
import { parseThresholds } from "../../src/config";
import { judgeObservation, levelFor, maxLevel } from "../../src/judge/judge";
import type { Observation } from "../../src/types";

const thresholds = parseThresholds({
  unit: "cells/mL",
  species: {
    chattonella: { advisory: 5, warning: 10 },
    karenia: { advisory: 100, warning: 1000 },
    cochlodinium: { advisory: 10, warning: 300 },
  },
  unknownSpeciesAs: "chattonella",
  judgedDepths: [0, 2, 5, 10],
});

function observation(overrides: Partial<Observation>): Observation {
  return {
    date: "2026-06-22",
    time: "12:00",
    station: "琵琶首",
    category: "offshore",
    species: "chattonella",
    depths: [],
    depthsAssumed: false,
    trend: null,
    status: "ok",
    reviewReason: null,
    raw: "",
    sourceUrl: "",
    ...overrides,
  };
}

describe("levelFor（境目は「以上」）", () => {
  it.each([
    ["chattonella", 4, "none"],
    ["chattonella", 5, "advisory"],
    ["chattonella", 9, "advisory"],
    ["chattonella", 10, "warning"],
    ["karenia", 99, "none"],
    ["karenia", 100, "advisory"],
    ["karenia", 999, "advisory"],
    ["karenia", 1000, "warning"],
    ["cochlodinium", 9, "none"],
    ["cochlodinium", 10, "advisory"],
    ["cochlodinium", 299, "advisory"],
    ["cochlodinium", 300, "warning"],
    ["unknown", 5, "advisory"],
    ["unknown", 10, "warning"],
  ] as const)("%s %i → %s", (species, value, expected) => {
    expect(levelFor(value, species, thresholds)).toBe(expected);
  });
});

describe("maxLevel", () => {
  it("最も高いレベルを返し、null は無視する", () => {
    expect(maxLevel(["none", null, "warning", "advisory"])).toBe("warning");
  });

  it("全部 null なら null", () => {
    expect(maxLevel([null, null])).toBeNull();
    expect(maxLevel([])).toBeNull();
  });
});

describe("judgeObservation", () => {
  it("層ごとに判定し、レコードは最高レベル。欠測は判定しない", () => {
    const judged = judgeObservation(
      observation({
        depths: [
          { depth: 0, value: 3 },
          { depth: 2, value: null },
          { depth: 5, value: 12 },
          { depth: 10, value: 6 },
        ],
      }),
      thresholds,
    );

    expect(judged.depths.map((d) => d.level)).toEqual(["none", null, "warning", "advisory"]);
    expect(judged.level).toBe("warning");
  });

  it("0/2/5/10m 以外の層は判定しない（値は残す）", () => {
    const judged = judgeObservation(
      observation({
        depths: [
          { depth: 0, value: 1 },
          { depth: 0.5, value: 1500 },
          { depth: 20, value: 60 },
          { depth: "bottom", value: 99 },
        ],
      }),
      thresholds,
    );

    expect(judged.depths).toEqual([
      { depth: 0, value: 1, level: "none" },
      { depth: 0.5, value: 1500, level: null },
      { depth: 20, value: 60, level: null },
      { depth: "bottom", value: 99, level: null },
    ]);
    expect(judged.level).toBe("none");
  });

  it("全層欠測なら null（0 として扱わない）", () => {
    const judged = judgeObservation(observation({ depths: [{ depth: 0, value: null }] }), thresholds);

    expect(judged.level).toBeNull();
  });

  it("要確認は判定しない", () => {
    const judged = judgeObservation(observation({ status: "needs_review", reviewReason: "x" }), thresholds);

    expect(judged.level).toBeNull();
    expect(judged.depths).toEqual([]);
  });

  it("入力を書き換えない", () => {
    const input = observation({ depths: [{ depth: 0, value: 50 }] });
    judgeObservation(input, thresholds);

    expect(input.depths[0]).toEqual({ depth: 0, value: 50 });
  });

  it("判定する層は設定から読む（judgedDepths が [0] なら 2m は判定しない）", () => {
    const onlySurface = { ...thresholds, judgedDepths: [0] };

    const judged = judgeObservation(
      observation({ depths: [{ depth: 2, value: 50 }] }),
      onlySurface,
    );

    expect(judged.depths[0]?.level).toBeNull();
    expect(judged.level).toBeNull();
  });

  it("値が 0 は欠測ではなく none", () => {
    const judged = judgeObservation(observation({ depths: [{ depth: 0, value: 0 }] }), thresholds);

    expect(judged.depths[0]?.level).toBe("none");
    expect(judged.level).toBe("none");
  });

  it("要確認のレコードは値があっても全層で level null", () => {
    const judged = judgeObservation(
      observation({
        status: "needs_review",
        reviewReason: "読めない",
        depths: [
          { depth: 0, value: 50 },
          { depth: 2, value: 50 },
        ],
      }),
      thresholds,
    );

    expect(judged.depths.map((d) => d.level)).toEqual([null, null]);
    expect(judged.level).toBeNull();
  });
});
