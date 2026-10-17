import { describe, expect, it } from "vitest";
import { parseCategoryHeading, parseDepthDeclaration, parseSpeciesDeclaration } from "../../src/parse/declarations";

describe("parseDepthDeclaration", () => {
  it.each([
    ["船上検鏡(0,2,5,10,15m)", [0, 2, 5, 10, 15]],
    ["シャトネラ(0m,2m,5m,10m)", [0, 2, 5, 10]],
    ["有害種:シャトネラ(0・2・5・10・15・20m )", [0, 2, 5, 10, 15, 20]],
    ["漁業者検鏡0,5,10m [カレニア]", [0, 5, 10]],
    ["船上検鏡【0,2,5,10,15,20,30m,Bottom】(嵐口は8mも検鏡)", [0, 2, 5, 10, 15, 20, 30, "bottom"]],
    ["【0,5m】", [0, 5]],
  ])("%s", (line, expected) => {
    expect(parseDepthDeclaration(line)).toEqual(expected);
  });

  it.each([
    ["(0,0,0,0,0)"], // m が無い（データ）
    ["幣串 港内(0m-20000)"], // 深さ指定の値
    ["(0m-18,2m-11,5m-1,B-1)"],
    ["⬇薄 井 一先鼻 (0,0,0) 2m-0"],
    ["本日は0,2,5,10mで検鏡しました。"], // 文章
  ])("宣言ではない: %s", (line) => {
    expect(parseDepthDeclaration(line)).toBeNull();
  });
});

describe("parseSpeciesDeclaration", () => {
  it("1種だけ（括弧の形は問わない）", () => {
    expect(parseSpeciesDeclaration("有害種(カレニアミキモトイ)")).toEqual({ species: ["karenia"], byBracket: { "(": "karenia" } });
    expect(parseSpeciesDeclaration("コクロディニウム")).toEqual({ species: ["cochlodinium"], byBracket: {} });
  });

  it("表記ゆれ（シャトネラ・シャトッネラ・コクロデイニウム）", () => {
    expect(parseSpeciesDeclaration("(シャトネラ)")?.species).toEqual(["chattonella"]);
    expect(parseSpeciesDeclaration("(シャトッネラ)")?.species).toEqual(["chattonella"]);
    expect(parseSpeciesDeclaration("〔コクロデイニウム〕")?.species).toEqual(["cochlodinium"]);
  });

  it("複数種は括弧の形と対応付ける", () => {
    expect(parseSpeciesDeclaration("(シャットネラ)〔コクロディニウム〕<カレニアミキモトイ>")).toEqual({
      species: ["chattonella", "cochlodinium", "karenia"],
      byBracket: { "(": "chattonella", "〔": "cochlodinium", "<": "karenia" },
    });
  });

  it("コクロ だけでもコクロディニウム", () => {
    expect(parseSpeciesDeclaration("(シャトネラ)〔コクロ〕")).toEqual({
      species: ["chattonella", "cochlodinium"],
      byBracket: { "(": "chattonella", "〔": "cochlodinium" },
    });
  });

  it("括弧に囲まれていない コクロ は宣言にしない（データ行・注意書き）", () => {
    expect(parseSpeciesDeclaration("コクロ(16・100・88・6)")).toBeNull();
    expect(parseSpeciesDeclaration("カレニアやコクロも散見されているため注意")?.species).toEqual(["karenia"]);
  });

  it("〈 〉 も種の括弧として対応付ける", () => {
    expect(parseSpeciesDeclaration("(シャトネラ)〔コクロ〕〈カレニア〉")).toEqual({
      species: ["chattonella", "cochlodinium", "karenia"],
      byBracket: { "(": "chattonella", "〔": "cochlodinium", "〈": "karenia" },
    });
  });

  it("文章の中の種名は宣言にしない", () => {
    expect(parseSpeciesDeclaration("コクロディニウムが散見された他、田浦・姫戸の表層でカレニアが確認されました。")).toBeNull();
  });
});

describe("parseCategoryHeading", () => {
  it.each([
    ["【沖合】", "offshore"],
    ["沖合調査(0・2・5・10・15m)", "offshore"],
    ["船上検鏡", "offshore"],
    ["【漁業者検鏡】", "fisher"],
    ["漁業者検鏡 (0,5,10m)", "fisher"],
    ["漁業者自主検鏡", "fisher"],
  ])("%s → %s", (line, expected) => {
    expect(parseCategoryHeading(line)).toBe(expected);
  });

  it.each([
    ["本日漁業者検鏡および自主調査を実施"], // 行頭が見出し語ではない
    ["漁業者検鏡および船上検鏡結果を更新していきます。"], // 文章
    ["沖合を漁協が調査"],
  ])("見出しではない: %s", (line) => {
    expect(parseCategoryHeading(line)).toBeNull();
  });
});
