import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { envDir, readEnvDays, writeEnvDay } from "../../src/env/files";
import { envDay } from "./fixtures";

let dataDir = "";

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "red-tide-env-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("env files", () => {
  it("書いた日を読み戻せる。フォルダが無ければ空", async () => {
    const dir = envDir(dataDir);
    expect((await readEnvDays(dir)).size).toBe(0);
    await writeEnvDay(dir, envDay("2026-06-22"));
    expect(await readFile(join(dir, "2026-06-22.json"), "utf8")).toMatch(/^\{\n {2}"date": "2026-06-22",[\s\S]*\}\n$/);
    expect((await readEnvDays(dir)).get("2026-06-22")).toEqual(envDay("2026-06-22"));
  });

  it("日付の形が正しくなければ書かない", async () => {
    await expect(writeEnvDay(envDir(dataDir), envDay("../x"))).rejects.toThrow("日付の形が正しくない");
  });

  it("壊れたファイルはファイル名付きで失敗させる。日付名でないファイルは無視する", async () => {
    const dir = envDir(dataDir);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "memo.txt"), "x");
    expect((await readEnvDays(dir)).size).toBe(0);
    await writeFile(join(dir, "2026-06-22.json"), "{");
    await expect(readEnvDays(dir)).rejects.toThrow("2026-06-22.json を読めない");
  });

  it("JSON としては正しいが節が欠けたファイルも、ファイル名付きで失敗させる", async () => {
    const dir = envDir(dataDir);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "2026-06-22.json"), JSON.stringify({ date: "2026-06-22" }));
    await expect(readEnvDays(dir)).rejects.toThrow("2026-06-22.json を読めない");
  });

  it("中の日付がファイル名と違うファイルは失敗させる", async () => {
    const dir = envDir(dataDir);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "2026-06-22.json"), JSON.stringify(envDay("2026-06-21")));
    await expect(readEnvDays(dir)).rejects.toThrow("2026-06-22.json の日付がファイル名と合わない");
  });
});
