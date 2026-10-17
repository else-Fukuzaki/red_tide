import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

  describe("壊れたファイル", () => {
    let dir = "";

    beforeEach(async () => {
      dir = await mkdtemp(join(tmpdir(), "red-tide-config-"));
    });

    afterEach(async () => {
      await rm(dir, { recursive: true, force: true });
    });

    it("JSON として壊れていればパスと原因を含むエラー", async () => {
      const path = join(dir, "broken.json");
      await writeFile(path, "{ not json", "utf8");

      const error = await loadThresholds(path).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toContain(`${path} が JSON として正しくない`);
      expect((error as Error).cause).toBeInstanceOf(SyntaxError);
    });

    it("形が正しくない設定はパスを含むエラー（閾値）", async () => {
      const path = join(dir, "thresholds.json");
      await writeFile(path, JSON.stringify({ ...valid, judgedDepths: [] }), "utf8");

      const error = await loadThresholds(path).catch((e: unknown) => e);

      expect((error as Error).message).toContain(`${path} の内容が正しくない`);
      expect((error as Error).cause).toBeDefined();
    });

    it("形が正しくない設定はパスを含むエラー（観測点）", async () => {
      const path = join(dir, "stations.json");
      await writeFile(path, JSON.stringify({ replacements: [["", "x"]], stations: [] }), "utf8");

      await expect(loadStationsConfig(path)).rejects.toThrow(`${path} の内容が正しくない`);
    });
  });
});
