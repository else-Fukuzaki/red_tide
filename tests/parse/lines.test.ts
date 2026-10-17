import { describe, expect, it } from "vitest";
import { parseContinuation, parseDataLine, parseTimeLine, parseUnreadableLine } from "../../src/parse/lines";

describe("parseTimeLine", () => {
  it.each([
    ["13:00", "13:00"],
    ["6:00~7:00", "6:00~7:00"],
    ["11:00※矢印は昨日比", "11:00"],
  ])("%s", (line, expected) => {
    expect(parseTimeLine(line)).toBe(expected);
  });

  it("時刻で始まるデータ行は時刻行ではない", () => {
    expect(parseTimeLine("12:45 琵琶首 (85,21,12,17)")).toBeNull();
  });
});

describe("parseContinuation", () => {
  it("追加層だけの行", () => {
    expect(parseContinuation("20m - 2")).toEqual([{ depth: 20, value: 2 }]);
  });

  it("地点名がある行は続きの行ではない", () => {
    expect(parseContinuation("薄井 イワシヘタ 0m-1900")).toBeNull();
  });
});

describe("parseDataLine", () => {
  it("矢印・時刻・地点・値・追加層", () => {
    expect(parseDataLine("⬆12:10 幣串漁場 (120,110,130,80)20m-60,25m-50")).toEqual({
      kind: "values",
      trend: "up",
      time: "12:10",
      station: "幣串漁場",
      groups: [{ bracket: "(", values: { kind: "positional", values: [120, 110, 130, 80], extras: [] } }],
      extras: [
        { depth: 20, value: 60 },
        { depth: 25, value: 50 },
      ],
    });
  });

  it("矢印の後に空白があっても読む", () => {
    expect(parseDataLine("➡ 幣 串 片側 (0,0,0,2)")).toMatchObject({ trend: "flat", station: "幣 串 片側" });
  });

  it("値でない括弧は地点名の一部", () => {
    expect(parseDataLine("13:25 湯ノ口沖(薄)(500,1000,2500,750)")).toMatchObject({ station: "湯ノ口沖(薄)" });
    expect(parseDataLine("13:15 湯ノ口沖(濃) (15000,12500,11000,7500)")).toMatchObject({ station: "湯ノ口沖(濃)" });
  });

  it("続く括弧は別の種の値として読む", () => {
    const line = parseDataLine("16:30 横島西 (19,12,7,11,3,1,0) <5m-10,10m-57>");

    expect(line?.kind === "values" && line.groups.map((g) => g.bracket)).toEqual(["(", "<"]);
  });

  it("〈 〉 も値の括弧として読む", () => {
    const line = parseDataLine("10:55 ノサバ (24,23,19,21,13)〔16,88,64,8,32〕〈2,3,2,0,0〉");

    expect(line?.kind === "values" && line.groups.map((g) => g.bracket)).toEqual(["(", "〔", "〈"]);
    expect(line?.kind === "values" && line.groups[2]?.values).toEqual({ kind: "positional", values: [2, 3, 2, 0, 0], extras: [] });
  });

  it("括弧の中の末尾の深さ指定は同じ括弧の追加層", () => {
    expect(parseDataLine("10:10 宮之浦 ダム下 (15,10,13,3,15m-7)")).toMatchObject({
      station: "宮之浦 ダム下",
      groups: [{ bracket: "(", values: { kind: "positional", values: [15, 10, 13, 3], extras: [{ depth: 15, value: 7 }] } }],
      extras: [],
    });
  });

  it("[] は空の値", () => {
    expect(parseDataLine("伊唐 板ノ浦上 []")).toMatchObject({ groups: [{ bracket: "[", values: { kind: "empty" } }] });
  });

  it("括弧が無く深さ付きの値だけの行", () => {
    expect(parseDataLine("薄井 イワシヘタ 0m-1900")).toEqual({
      kind: "values",
      trend: null,
      time: null,
      station: "薄井 イワシヘタ",
      groups: [],
      extras: [{ depth: 0, value: 1900 }],
    });
  });

  it("括弧の無い値（・区切り2つ以上）は括弧の値と同じく位置で読む", () => {
    expect(parseDataLine("12:15 小伊唐東 10000・6000・2500・900")).toEqual({
      kind: "values",
      trend: null,
      time: "12:15",
      station: "小伊唐東",
      groups: [{ bracket: null, values: { kind: "positional", values: [10000, 6000, 2500, 900], extras: [] } }],
      extras: [],
    });
  });

  it("括弧の無い値の後ろの追加層・欠測・矢印も読む", () => {
    expect(parseDataLine("⬇葛輪 黒崎 0・-・3 20m-5")).toMatchObject({
      trend: "down",
      station: "葛輪 黒崎",
      groups: [{ bracket: null, values: { kind: "positional", values: [0, null, 3], extras: [] } }],
      extras: [{ depth: 20, value: 5 }],
    });
  });

  it.each([
    ["脇崎 湾奥 0・2・500?※再度、船上検鏡実施"], // 値の後ろに文字
    ["福ノ浦 大平 1・2"], // 区切りが1つ
    ["御所浦 100,000・2・3"], // 区切りが混在（3桁区切りかもしれない）
    ["⬇本 浦 木ノ根 0・-・0・0)"], // 閉じ括弧だけ
  ])("括弧の無い値として読まない: %s", (line) => {
    expect(parseDataLine(line)).toBeNull();
  });

  it("文章形式", () => {
    expect(parseDataLine("田浦 11細胞/ml")).toEqual({ kind: "textForm", station: "田浦", value: 11 });
  });

  it.each([
    ["本日も漁業者検鏡(11:00)"],
    ["8月5日(月)大潮"],
    ["琵琶首で最大細胞数2000細胞確認。"],
    ["1"],
  ])("データ行ではない: %s", (line) => {
    expect(parseDataLine(line)).toBeNull();
  });
});

describe("parseUnreadableLine", () => {
  it.each([
    ["御所浦湾奥0m-30,000", "御所浦湾奥", null],
    ["1m-100,000", null, null],
    ["(82,86,31)〔800,2500,300〕", null, null],
    ["⬆11:10 姫戸ブイ (33,43,5,1,2,1,0,0,0m泥水-53)", "姫戸ブイ", "11:10"],
    ["ゴニオラックス300~500", "ゴニオラックス", null],
    ["脇崎 湾奥 0・2・500?※再度、船上検鏡実施", "脇崎 湾奥", null],
  ])("数字を含む読めない行: %s", (line, station, time) => {
    expect(parseUnreadableLine(line)).toEqual({ station, time });
  });

  it.each([
    ["※水研との合同調査"],
    ["明日も検鏡を実施。"],
    ["伊唐エビス前でコクロディニウムが1mで最大228細胞確認された。"],
    ["7月20日 沖合検鏡"],
    ["8月12日(火)"],
    ["7/26(月)沖合調査結果"],
    ["2025年の調査"],
    ["11:00 ※矢印は前日比"],
    ["脇崎沖(オールゼロ)"],
    ["1"],
  ])("データらしくない行: %s", (line) => {
    expect(parseUnreadableLine(line)).toBeNull();
  });
});
