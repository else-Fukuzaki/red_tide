import { describe, expect, it } from "vitest";
import { parseTideYear, tideUrl } from "../../src/env/tide";
import { loadFixture } from "../helpers";

describe("tideUrl", () => {
  it("潮位推算 阿久根（ZJ）の1年分", () => {
    expect(tideUrl(2026)).toBe("https://www.data.jma.go.jp/kaiyou/data/db/tide/suisan/txt/2026/ZJ.txt");
  });
});

describe("parseTideYear", () => {
  const days = parseTideYear(loadFixture("env/tide-ZJ-2026.txt"));

  it("1年分の行を日付ごとに読む", () => {
    expect(days.size).toBe(365);
    expect([...days.keys()][0]).toBe("2026-01-01");
    expect([...days.keys()].at(-1)).toBe("2026-12-31");
  });

  it("毎時の潮位、満潮・干潮（空白入りの時刻）、潮位差", () => {
    expect(days.get("2026-06-22")).toEqual({
      hourlyCm: [229, 238, 233, 214, 187, 157, 131, 116, 114, 127, 150, 176, 197, 209, 209, 196, 175, 150, 127, 113, 113, 127, 152, 182],
      highs: [{ time: "01:07", cm: 238 }, { time: "13:29", cm: 210 }],
      lows: [{ time: "07:37", cm: 113 }, { time: "19:32", cm: 111 }],
      rangeCm: 127,
    });
  });

  it("満潮・干潮が1回の日（9999 の組は無し）と、負の潮位", () => {
    expect(days.get("2026-01-01")?.lows).toEqual([{ time: "12:13", cm: 117 }]);
    expect(days.get("2026-01-02")?.lows[0]).toEqual({ time: "00:29", cm: -11 });
  });

  it("数字でない欄があれば失敗させる", () => {
    const broken = `${"abc".padEnd(72, " ")}26 622ZJ${"9999999".repeat(8)}`;
    expect(() => parseTideYear(broken)).toThrow("潮位表の 1 桁目から読めない");
  });

  it("空行は無視する", () => {
    expect(parseTideYear("\n\n").size).toBe(0);
  });

  it("途中で切れた行は黙って捨てずに失敗させる", () => {
    expect(() => parseTideYear("\n短い行\n")).toThrow("潮位表の行が短い");
  });
});
