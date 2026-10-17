import { describe, expect, it } from "vitest";
import { assignDepths, mergeDepths, parseCount, parseExtras, parseValues } from "../../src/parse/values";

describe("parseCount", () => {
  it("整数を読む", () => expect(parseCount("1500")).toBe(1500));
  it("範囲は上限を採用する", () => expect(parseCount("20000~50000")).toBe(50000));
  it("数でなければ null", () => expect(parseCount("2400.75")).toBeNull());
  it("「以上」は下限の数として読む", () => expect(parseCount("50000以上")).toBe(50000));
});

describe("parseValues", () => {
  it("カンマ区切りの位置指定", () => {
    expect(parseValues("85,21,12,17")).toEqual({ kind: "positional", values: [85, 21, 12, 17], extras: [] });
  });

  it("・区切りと欠測（- と空白付き -）", () => {
    expect(parseValues("1・21・37・20・- ")).toEqual({ kind: "positional", values: [1, 21, 37, 20, null], extras: [] });
  });

  it("途中の空要素は欠測、末尾の空要素は捨てる", () => {
    expect(parseValues("8,,6,10")).toEqual({ kind: "positional", values: [8, null, 6, 10], extras: [] });
    expect(parseValues("2,4,2,2,")).toEqual({ kind: "positional", values: [2, 4, 2, 2], extras: [] });
  });

  it("区切りが無くピリオドが2つ以上ならピリオド区切り", () => {
    expect(parseValues("150.-.38.44")).toEqual({ kind: "positional", values: [150, null, 38, 44], extras: [] });
  });

  it("範囲値は上限", () => {
    expect(parseValues("20000~50000,10")).toEqual({ kind: "positional", values: [50000, 10], extras: [] });
  });

  it("空の括弧は empty", () => {
    expect(parseValues("")).toEqual({ kind: "empty" });
    expect(parseValues(" ")).toEqual({ kind: "empty" });
  });

  it("全部が深さ指定（B = 底層、濃・小数の深さ）", () => {
    expect(parseValues("0m-18,2m-11,5m-1,B-1")).toEqual({
      kind: "depthSpecified",
      depths: [
        { depth: 0, value: 18 },
        { depth: 2, value: 11 },
        { depth: 5, value: 1 },
        { depth: "bottom", value: 1 },
      ],
    });
    expect(parseValues("濃0m-2500")).toEqual({ kind: "depthSpecified", depths: [{ depth: 0, value: 2500 }] });
    expect(parseValues("0.6m-8000")).toEqual({ kind: "depthSpecified", depths: [{ depth: 0.6, value: 8000 }] });
  });

  it("位置指定の後ろに深さ指定だけが続くなら、後ろは同じ地点の追加層", () => {
    expect(parseValues("15,10,13,3,15m-7")).toEqual({
      kind: "positional",
      values: [15, 10, 13, 3],
      extras: [{ depth: 15, value: 7 }],
    });
    expect(parseValues("12000,7500,150,100,0.5m-15000")).toEqual({
      kind: "positional",
      values: [12000, 7500, 150, 100],
      extras: [{ depth: 0.5, value: 15000 }],
    });
    expect(parseValues("4000,2500,2500,500,15m-1000,20m-200")).toEqual({
      kind: "positional",
      values: [4000, 2500, 2500, 500],
      extras: [
        { depth: 15, value: 1000 },
        { depth: 20, value: 200 },
      ],
    });
  });

  it("深さ指定と位置指定がそれ以外の順で混ざるなら invalid", () => {
    const mixed = { kind: "invalid", reason: "深さ指定の値と位置指定の値が混在" };

    expect(parseValues("1,4,12,8m-3,11")).toEqual(mixed);
    expect(parseValues("2m-2,2,3")).toEqual(mixed);
    expect(parseValues("8000,1m-15000,9000,1000,100")).toEqual(mixed);
  });

  it("読めない値は invalid", () => {
    expect(parseValues("1,-3,2")).toEqual({ kind: "invalid", reason: "読めない値「-3」" });
    expect(parseValues("760,380.450")).toEqual({ kind: "invalid", reason: "読めない値「380.450」" });
  });
});

describe("assignDepths", () => {
  it("宣言した深さの順に割り当てる", () => {
    expect(assignDepths([47, null, 13, 4], [0, 2, 5, 10])).toEqual({
      ok: true,
      assumed: false,
      depths: [
        { depth: 0, value: 47 },
        { depth: 2, value: null },
        { depth: 5, value: 13 },
        { depth: 10, value: 4 },
      ],
    });
  });

  it("値の数が宣言と合わず、値の数の標準の深さが宣言の先頭と一致しなければ失敗", () => {
    // 3個の標準 0,5,10m は 0,2,5,10m の先頭ではない
    expect(assignDepths([2, 1, 0], [0, 2, 5, 10])).toEqual({
      ok: false,
      reason: "値の数(3)が宣言した深さの数(4)と合わない",
    });
    // 宣言より多いときは推定しない
    expect(assignDepths([1, 2, 3, 4, 5], [0, 2, 5, 10])).toEqual({
      ok: false,
      reason: "値の数(5)が宣言した深さの数(4)と合わない",
    });
    // 標準の深さが無い数
    expect(assignDepths([1, 2], [0, 2, 5, 10])).toEqual({
      ok: false,
      reason: "値の数(2)が宣言した深さの数(4)と合わない",
    });
  });

  it("宣言より少なく、値の数の標準の深さが宣言の先頭と一致すれば標準の深さとみなす", () => {
    expect(assignDepths([1, 2, 3, 4], [0, 2, 5, 10, 15])).toEqual({
      ok: true,
      assumed: true,
      depths: [
        { depth: 0, value: 1 },
        { depth: 2, value: 2 },
        { depth: 5, value: 3 },
        { depth: 10, value: 4 },
      ],
    });
    const five = assignDepths([1, 2, 3, 4, 5], [0, 2, 5, 10, 15, 20, 30, "bottom"]);

    expect(five.ok && five.assumed && five.depths.map((d) => d.depth)).toEqual([0, 2, 5, 10, 15]);
  });

  it("宣言が無いとき 3個は 0,5,10m、4個は 0,2,5,10m、5個は 0,2,5,10,15m とみなす", () => {
    const three = assignDepths([1, 2, 3], null);
    const four = assignDepths([1, 2, 3, 4], null);
    const five = assignDepths([1, 2, 3, 4, 5], null);

    expect(three.ok && three.assumed && three.depths.map((d) => d.depth)).toEqual([0, 5, 10]);
    expect(four.ok && four.assumed && four.depths.map((d) => d.depth)).toEqual([0, 2, 5, 10]);
    expect(five.ok && five.assumed && five.depths.map((d) => d.depth)).toEqual([0, 2, 5, 10, 15]);
  });

  it("宣言が無く 3・4・5 個以外なら失敗", () => {
    expect(assignDepths([1, 2], null)).toEqual({
      ok: false,
      reason: "深さの宣言が無く、値の数(2)から深さを決められない",
    });
  });
});

describe("parseExtras", () => {
  it("行末の追加層を読む", () => {
    expect(parseExtras(" 20m-60,25m-50,30m-27")).toEqual([
      { depth: 20, value: 60 },
      { depth: 25, value: 50 },
      { depth: 30, value: 27 },
    ]);
    expect(parseExtras("0.5m-1500")).toEqual([{ depth: 0.5, value: 1500 }]);
    expect(parseExtras("Bは採水無し。")).toEqual([]);
  });
});

describe("mergeDepths", () => {
  it("浅い順に並べ、底層は最後", () => {
    const merged = mergeDepths([{ depth: "bottom", value: 1 }, { depth: 5, value: 2 }], [{ depth: 2, value: 3 }]);

    expect(merged.map((d) => d.depth)).toEqual([2, 5, "bottom"]);
  });

  it("同じ深さは大きい値を残す（欠測より値を優先）", () => {
    const merged = mergeDepths(
      [{ depth: 0, value: 10 }, { depth: 2, value: null }],
      [{ depth: 0, value: 30 }, { depth: 2, value: 5 }],
    );

    expect(merged).toEqual([
      { depth: 0, value: 30 },
      { depth: 2, value: 5 },
    ]);
  });

  it("入力を書き換えない", () => {
    const base = [{ depth: 5, value: 1 }, { depth: 0, value: 2 }];
    mergeDepths(base, []);

    expect(base.map((d) => d.depth)).toEqual([5, 0]);
  });
});
