import { describe, expect, it } from "vitest";
import { parseEntry } from "../../src/parse/parseEntry";
import type { Observation } from "../../src/types";
import { loadFixture } from "../helpers";

function parseFixture(entryNo: number) {
  const parsed = parseEntry(loadFixture(`entry-${entryNo}.html`), {
    entryNo,
    sourceUrl: `https://kanriakashiwo.blog.fc2.com/blog-entry-${entryNo}.html`,
    stationReplacements: [["幤", "幣"]],
  });
  if (!parsed) throw new Error(`entry-${entryNo} を解析できない`);
  return parsed;
}

function countBy(observations: Observation[], key: (o: Observation) => string): Record<string, number> {
  return observations.reduce<Record<string, number>>((acc, o) => ({ ...acc, [key(o)]: (acc[key(o)] ?? 0) + 1 }), {});
}

function find(observations: Observation[], station: string, time?: string): Observation {
  const found = observations.find((o) => o.station === station && (time === undefined || o.time === time));
  if (!found) throw new Error(`${station} ${time ?? ""} が無い`);
  return found;
}

// 期待件数は記事を目で数えたもの（docs/research の書式調査と同じ規則）
describe.each([
  [7, { ok: 80 }, { "offshore/chattonella": 12, "fisher/chattonella": 68 }],
  [30, { needs_review: 6 }, { "unknown/cochlodinium": 4, "unknown/karenia": 2 }],
  // 32: 括弧なしの値（"12:15 小伊唐東 10000・6000・2500・900"）。"0・2・500?※再度…" は読めない行として要確認
  [32, { ok: 49, needs_review: 1 }, { "offshore/karenia": 10, "fisher/karenia": 40 }],
  [40, { ok: 76, needs_review: 3 }, { "offshore/karenia": 21, "fisher/karenia": 58 }],
  // 100: 楠浦湾のシャトネラ (2,4,6,1,2) は8層の宣言の先頭5層とみなして ok（深さの推定）
  [100, { ok: 47, needs_review: 4 }, { "offshore/chattonella": 9, "offshore/karenia": 2, "fisher/chattonella": 40 }],
  [150, {}, {}],
  [155, { ok: 39 }, { "fisher/chattonella": 39 }],
  [
    188,
    { ok: 123, needs_review: 3 },
    {
      "unknown/chattonella": 62,
      "unknown/cochlodinium": 31,
      "offshore/chattonella": 17,
      "offshore/cochlodinium": 15,
      "offshore/karenia": 1,
    },
  ],
  [216, { ok: 38 }, { "unknown/unknown": 38 }],
  [200, { ok: 65 }, { "offshore/chattonella": 14, "fisher/chattonella": 51 }],
  [246, { ok: 60, needs_review: 1 }, { "fisher/karenia": 61 }],
  [264, { ok: 69 }, { "offshore/unknown": 29, "fisher/unknown": 40 }],
  [280, { ok: 36, needs_review: 4 }, { "fisher/chattonella": 40 }],
  [281, { ok: 47 }, { "offshore/unknown": 19, "fisher/unknown": 28 }],
])("entry-%i の件数", (entryNo, statusCounts, categorySpeciesCounts) => {
  it("状態ごとの件数", () => {
    expect(countBy(parseFixture(entryNo).observations, (o) => o.status)).toEqual(statusCounts);
  });

  it("区分・種ごとの件数", () => {
    expect(countBy(parseFixture(entryNo).observations, (o) => `${o.category}/${o.species}`)).toEqual(categorySpeciesCounts);
  });
});

describe("parseEntry の中身", () => {
  it("281: 宣言が無いので深さを値の数から推定し、追加層を足す", () => {
    const { observations, comment, date } = parseFixture(281);
    const station = find(observations, "幣串漁場", "12:10");

    expect(date).toBe("2026-06-22");
    expect(comment).toHaveLength(5);
    expect(station.depthsAssumed).toBe(true);
    expect(station.depths).toEqual([
      { depth: 0, value: 120 },
      { depth: 2, value: 110 },
      { depth: 5, value: 130 },
      { depth: 10, value: 80 },
      { depth: 20, value: 60 },
      { depth: 25, value: 50 },
      { depth: 30, value: 27 },
    ]);
    expect(find(observations, "姫戸").depths.map((d) => d.depth)).toEqual([0, 2, 5, 10, 15]);
  });

  it("281: 漁業者検鏡の時刻・矢印・欠測・地点名の空白除去", () => {
    const station = find(parseFixture(281).observations, "葛輪黒崎");

    expect(station).toMatchObject({ time: "6:00~7:00", trend: "down", category: "fisher", species: "unknown" });
    expect(station.depths.map((d) => d.value)).toEqual([1, null, 0, 0]);
  });

  it("280: 宣言の種・深さ、U+2010 の欠測、値の数が合わない行は要確認", () => {
    const { observations } = parseFixture(280);

    expect(find(observations, "葛輪黒崎").depths.map((d) => d.value)).toEqual([0, null, 3, 0]);
    expect(find(observations, "御所浦1号").species).toBe("chattonella");
    expect(find(observations, "福ノ浦大平")).toMatchObject({
      status: "needs_review",
      depths: [],
      reviewReason: "値の数(3)が宣言した深さの数(4)と合わない",
    });
  });

  it("264: 続きの行（20m - 2）を直前の地点に足す", () => {
    const station = find(parseFixture(264).observations, "幣串漁場", "8:30");

    expect(station.depths.at(-1)).toEqual({ depth: 20, value: 2 });
    expect(station.raw).toContain("20ｍ - 2");
  });

  it("246: [] はレコードを作らず、括弧なしの深さ値の行は読む", () => {
    const { observations } = parseFixture(246);

    expect(observations.filter((o) => o.station === "伊唐板ノ浦上")).toHaveLength(1);
    expect(find(observations, "薄井イワシヘタ").depths).toEqual([{ depth: 0, value: 1900 }]);
    expect(find(observations, "薄井一先鼻", "9:00").depths.map((d) => d.depth)).toEqual([0, 2, 5, 10]);
  });

  it("100: 3種の宣言を括弧の形で振り分け、底層を読む", () => {
    const { observations } = parseFixture(100);

    expect(observations.filter((o) => o.station === "横島西").map((o) => [o.species, o.status])).toEqual([
      ["chattonella", "needs_review"],
      ["karenia", "ok"],
    ]);
    expect(find(observations, "戸馳沖").depths.at(-1)).toEqual({ depth: "bottom", value: 1 });
    expect(find(observations, "嵐口").reviewReason).toBe("深さ指定の値と位置指定の値が混在");
  });

  it("7: 区分の前の宣言を持ち越し、幤 を 幣 に置き換える", () => {
    const { observations } = parseFixture(7);

    expect(find(observations, "姫戸")).toMatchObject({ time: "10:25", category: "offshore" });
    expect(find(observations, "幣串長鼻").depths.at(-1)).toEqual({ depth: 15, value: 0 });
  });

  it("155: 宣言 0,2,5,10,15m の下の4個の値は 0,2,5,10m とみなす", () => {
    const station = find(parseFixture(155).observations, "幣串漁場", "12:00");

    expect(station).toMatchObject({ status: "ok", depthsAssumed: true, species: "chattonella", category: "fisher" });
    expect(station.depths).toEqual([
      { depth: 0, value: 0 },
      { depth: 2, value: null },
      { depth: 5, value: 0 },
      { depth: 10, value: 1 },
    ]);
  });

  it("216: 宣言が無い3個の値は 0,5,10m とみなす", () => {
    const station = find(parseFixture(216).observations, "葛輪木ノ根");

    expect(station).toMatchObject({ status: "ok", depthsAssumed: true });
    expect(station.depths).toEqual([
      { depth: 0, value: 0 },
      { depth: 5, value: 0 },
      { depth: 10, value: 0 },
    ]);
  });

  it("188: (シャトネラ)〔コクロ〕〈カレニア〉 を括弧の形で振り分ける", () => {
    const { observations } = parseFixture(188);
    const kuzurezaki = observations.filter((o) => o.station === "宮ノ浦崩崎" && o.time === "14:30");

    expect(kuzurezaki.map((o) => [o.species, o.status, o.depthsAssumed])).toEqual([
      ["chattonella", "ok", true],
      ["cochlodinium", "ok", true],
    ]);
    expect(kuzurezaki[1]?.depths).toEqual([
      { depth: 0, value: 2000 },
      { depth: 5, value: 100 },
      { depth: 10, value: 30 },
    ]);
    const nosaba = observations.filter((o) => o.station === "ノサバ");
    expect(nosaba.map((o) => o.species)).toEqual(["chattonella", "cochlodinium", "karenia"]);
    expect(nosaba[2]).toMatchObject({ status: "ok", category: "offshore", depthsAssumed: false });
    expect(nosaba[2]?.depths.map((d) => d.value)).toEqual([2, 3, 2, 0, 0]);
  });

  it("150: まとめ記事は 0 件でコメントだけ", () => {
    const parsed = parseFixture(150);

    expect(parsed.observations).toHaveLength(0);
    expect(parsed.comment[0]).toBe("本日も漁業者検鏡と沖合調査を実施。");
  });

  it("32: 括弧なしの値を宣言した深さの順に読む", () => {
    const { observations } = parseFixture(32);
    const station = find(observations, "小伊唐東", "12:15");

    expect(station).toMatchObject({ status: "ok", category: "offshore", species: "karenia", depthsAssumed: false });
    expect(station.depths).toEqual([
      { depth: 0, value: 10000 },
      { depth: 2, value: 6000 },
      { depth: 5, value: 2500 },
      { depth: 10, value: 900 },
    ]);
    expect(find(observations, "伊唐エビス前")).toMatchObject({ time: "10:30", category: "fisher" });
    expect(find(observations, "伊唐エビス前").depths).toEqual([
      { depth: 0, value: 1 },
      { depth: 5, value: 152 },
      { depth: 10, value: 180 },
    ]);
  });

  it("32: 数字を含むのに読めない行は捨てずに要確認として残す", () => {
    expect(find(parseFixture(32).observations, "脇崎湾奥")).toMatchObject({
      status: "needs_review",
      reviewReason: "読めない行",
      time: "10:30",
      category: "fisher",
      species: "karenia",
      depths: [],
      raw: "脇崎　　湾奥　　　0・2・500？※再度、船上検鏡実施",
    });
  });

  it("記事の形でなければ null", () => {
    expect(parseEntry("<html></html>", { entryNo: 1, sourceUrl: "x" })).toBeNull();
  });
});

function entryHtml(lines: string[]): string {
  return `<p class="entry_date">2026/07/01</p><h2>7/1 赤潮調査情報</h2>${lines.map((l) => `<div>${l}</div>`).join("")}<div class="fc2_footer"></div>`;
}

function parseLines(lines: string[]) {
  const parsed = parseEntry(entryHtml(lines), { entryNo: 1, sourceUrl: "x" });
  if (!parsed) throw new Error("解析できない");
  return parsed;
}

describe("読めない行", () => {
  it("構造行の後の数字を含む読めない行は要確認として残す（地点は先頭の文字）", () => {
    const { observations, comment } = parseLines([
      "本日も検鏡を実施（12000細胞）",
      "有害種：シャットネラ",
      "0・2・5・10ｍ",
      "11:00",
      "御所浦湾奥0m-30,000",
      "1m-100,000",
      "(82,86,31)〔800,2500,300〕",
    ]);

    expect(comment).toEqual(["本日も検鏡を実施（12000細胞）"]);
    expect(observations.map((o) => [o.station, o.status, o.reviewReason, o.time, o.species, o.depths])).toEqual([
      ["御所浦湾奥", "needs_review", "読めない行", "11:00", "chattonella", []],
      [null, "needs_review", "読めない行", "11:00", "chattonella", []],
      [null, "needs_review", "読めない行", "11:00", "chattonella", []],
    ]);
    expect(observations[1]?.raw).toBe("1m-100,000");
  });

  it("構造行の後でも普通の文章は捨てる（レコードにもコメントにもしない）", () => {
    const { observations } = parseLines([
      "有害種：シャットネラ",
      "※水研との合同調査",
      "明日も検鏡を実施。",
      "伊唐エビス前でコクロディニウムが1mで最大228細胞確認された。",
      "7月20日 沖合検鏡",
      "8月12日(火)",
      "2025年の調査",
    ]);

    expect(observations).toEqual([]);
  });

  it("「以上」の付いた値は下限の数として読む", () => {
    const { observations } = parseLines(["0,2,5,10m", "↑12:00 湯ノ口沖(50000以上,30000,8500,3000)"]);

    expect(observations[0]).toMatchObject({ station: "湯ノ口沖", status: "ok", trend: "up" });
    expect(observations[0]?.depths.map((d) => d.value)).toEqual([50000, 30000, 8500, 3000]);
  });
});
