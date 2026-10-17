import { describe, expect, it } from "vitest";
import { loadStationsConfig, loadThresholds, parseStationsConfig, parseThresholds } from "../src/config";

const valid = {
  unit: "cells/mL",
  species: {
    chattonella: { advisory: 5, warning: 10 },
    karenia: { advisory: 100, warning: 1000 },
    cochlodinium: { advisory: 10, warning: 300 },
  },
  unknownSpeciesAs: "chattonella",
  judgedDepths: [0, 2, 5, 10],
};

describe("parseThresholds", () => {
  it("正しい設定を受け付ける", () => {
    expect(parseThresholds(valid)).toEqual(valid);
  });

  it("注意報が警報より大きい設定を拒否する", () => {
    const broken = { ...valid, species: { ...valid.species, karenia: { advisory: 2000, warning: 1000 } } };

    expect(() => parseThresholds(broken)).toThrow("advisory は warning 以下にする");
  });

  it("判定する層が空の設定を拒否する", () => {
    expect(() => parseThresholds({ ...valid, judgedDepths: [] })).toThrow();
  });

  it("種が欠けた設定を拒否する", () => {
    const { cochlodinium: _omit, ...species } = valid.species;

    expect(() => parseThresholds({ ...valid, species })).toThrow();
  });
});

describe("parseStationsConfig", () => {
  it("置き換え表を受け付ける", () => {
    expect(parseStationsConfig({ replacements: [["幤", "幣"]], stations: [] }).replacements).toEqual([["幤", "幣"]]);
  });

  it("置き換え元が空文字なら拒否する", () => {
    expect(() => parseStationsConfig({ replacements: [["", "幣"]], stations: [] })).toThrow();
  });
});

describe("ファイルからの読み込み", () => {
  it("リポジトリの config を読める", async () => {
    await expect(loadThresholds("config/thresholds.json")).resolves.toMatchObject({
      unknownSpeciesAs: "chattonella",
      judgedDepths: [0, 2, 5, 10],
    });
    await expect(loadStationsConfig("config/stations.json")).resolves.toMatchObject({ replacements: [["幤", "幣"]] });
  });

  it("ファイルが無ければパスを含むエラー", async () => {
    await expect(loadThresholds("config/none.json")).rejects.toThrow("config/none.json を読めない");
  });
});
