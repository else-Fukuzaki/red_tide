import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildUi } from "../../prototype/build-ui";
import type { DayFile } from "../../src/types";

const repo = process.cwd();
let root: string;

function dayFile(date: string, comment = "コメント"): DayFile {
  return {
    date,
    entries: [{ entryNo: 1, title: "赤潮調査情報", sourceUrl: "https://example.com/1", comment: [comment] }],
    observations: [
      {
        date,
        time: "6:00",
        station: "琵琶首",
        category: "offshore",
        species: "chattonella",
        depths: [{ depth: 0, value: 5, level: "advisory" }],
        depthsAssumed: false,
        trend: null,
        status: "ok",
        reviewReason: null,
        raw: "琵琶首 5",
        sourceUrl: "https://example.com/1",
        level: "advisory",
      },
    ],
    summary: { date, maxLevel: "advisory", recordCount: 1, reviewCount: 0 },
  };
}

async function putDay(date: string, comment?: string): Promise<void> {
  await writeFile(join(root, `data/observations/${date}.json`), JSON.stringify(dayFile(date, comment)));
}

const pagePath = (): string => join(root, "prototype/dist/standalone/index.html");

function embeddedDays(html: string): { date: string; comment: string[] }[] {
  const line = html.split("\n").find((l) => l.startsWith("const DATA = "));
  if (!line) throw new Error("DATA が無い");
  return (JSON.parse(line.slice("const DATA = ".length, -1)) as { days: { date: string; comment: string[] }[] }).days;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "red-tide-ui-"));
  await mkdir(join(root, "data/observations"), { recursive: true });
  await mkdir(join(root, "prototype/tiles"), { recursive: true });
  await mkdir(join(root, "config"));
  await cp(join(repo, "prototype/ui-template.html"), join(root, "prototype/ui-template.html"));
  await cp(join(repo, "prototype/stations-draft.json"), join(root, "prototype/stations-draft.json"));
  await cp(join(repo, "config/thresholds.json"), join(root, "config/thresholds.json"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("buildUi", () => {
  it("全観測日を古い順に画面へ入れる", async () => {
    await putDay("2026-06-22");
    await putDay("2021-07-07");
    await putDay("2025-07-08");
    expect(buildUi(root).days).toBe(3);
    const html = await readFile(pagePath(), "utf8");
    expect(embeddedDays(html).map((d) => d.date)).toEqual(["2021-07-07", "2025-07-08", "2026-06-22"]);
  });

  it("新しい観測日が増えたら、作り直しで画面に入る", async () => {
    await putDay("2026-06-22");
    buildUi(root);
    await putDay("2027-06-01");
    buildUi(root);
    expect(embeddedDays(await readFile(pagePath(), "utf8")).at(-1)?.date).toBe("2027-06-01");
  });

  it("記事の文に script の終わりや $& があっても画面を壊さない", async () => {
    const comment = "</script><script>alert(1)</script> $& $'";
    await putDay("2026-06-22", comment);
    buildUi(root);
    const html = await readFile(pagePath(), "utf8");
    expect(html).not.toContain("<script>alert(1)");
    expect(embeddedDays(html)[0]?.comment).toEqual([comment]);
  });

  it.each([
    ["壊れた JSON", "{"],
    ["形が違う JSON", "{}"],
  ])("%s があれば失敗し、前の画面を残す", async (_name, content) => {
    await putDay("2026-06-22");
    buildUi(root);
    const before = await readFile(pagePath(), "utf8");
    await writeFile(join(root, "data/observations/2026-06-23.json"), content);
    expect(() => buildUi(root)).toThrow("2026-06-23.json");
    expect(await readFile(pagePath(), "utf8")).toBe(before);
    expect(await readdir(join(root, "prototype/dist/standalone"))).toEqual(["index.html"]);
  });

  it("観測日が1日も無ければ失敗し、前の画面を残す", async () => {
    await putDay("2026-06-22");
    buildUi(root);
    const before = await readFile(pagePath(), "utf8");
    await rm(join(root, "data/observations/2026-06-22.json"));
    expect(() => buildUi(root)).toThrow("観測日");
    expect(await readFile(pagePath(), "utf8")).toBe(before);
  });
});
