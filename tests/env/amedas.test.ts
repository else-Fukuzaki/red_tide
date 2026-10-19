import { describe, expect, it } from "vitest";
import { dailyUrl, hourlyUrl, parseDaily, parseDirection, parseHourlyWind, parseValue, windVector, type HourlyWind } from "../../src/env/amedas";
import { loadFixture } from "../helpers";

describe("URL", () => {
  it("アメダス阿久根の日ごと・時間ごとのページ", () => {
    expect(dailyUrl(2026, 6)).toBe(
      "https://www.data.jma.go.jp/stats/etrn/view/daily_s1.php?prec_no=88&block_no=47823&year=2026&month=6&day=&view=",
    );
    expect(hourlyUrl("2026-06-22")).toBe(
      "https://www.data.jma.go.jp/stats/etrn/view/hourly_s1.php?prec_no=88&block_no=47823&year=2026&month=6&day=22&view=",
    );
  });
});

describe("parseValue", () => {
  it.each([
    ["23.5", 23.5],
    ["-1.5", -1.5],
    ["23.5 )", 23.5], // 準正常値は使う
    ["--", 0], // 現象なし
    ["12.0]", null], // 資料不足値
    ["×", null],
    ["///", null],
    ["3.4#", null],
    ["", null],
  ])("%s → %s", (cell, expected) => {
    expect(parseValue(cell)).toBe(expected);
  });
});

describe("parseDaily", () => {
  it("1か月分の表から日付ごとの気温・降水・日照を読む", () => {
    const days = parseDaily(loadFixture("env/amedas-daily-2026-06.html"), 2026, 6);
    expect(days.size).toBe(30);
    expect(days.get("2026-06-22")).toEqual({ airTempMean: 23, airTempMax: 26.1, airTempMin: 21.2, precipitationMm: 2, sunshineHours: 1.6 });
    expect(days.get("2026-06-01")).toEqual({ airTempMean: 23.5, airTempMax: 28.6, airTempMin: 20.3, precipitationMm: 11, sunshineHours: 3.9 });
  });

  it("表が無いページは空", () => {
    expect(parseDaily("<html></html>", 2026, 6).size).toBe(0);
  });
});

describe("parseDirection", () => {
  it.each([
    ["北西", "北西"],
    ["北西 )", "北西"], // 準正常値は使う
    ["北西)", "北西"],
    ["静穏", "静穏"],
    ["南 ]", ""], // 資料不足値
    ["北 ×", ""], // 欠測
    ["#", ""], // 疑問値
    ["///", ""], // 観測なし
    ["", ""],
  ])("%j → %j", (cell, expected) => {
    expect(parseDirection(cell)).toBe(expected);
  });
});

describe("parseHourlyWind / windVector", () => {
  it("風向の印を読み替える（準正常値は使い、資料不足などは使わない）", () => {
    const row = (hour: number, direction: string): string =>
      `<tr>${[String(hour), "", "", "", "", "", "", "", "2.0", direction].map((c) => `<td>${c}</td>`).join("")}</tr>`;
    const html = `<table id='tablefix1'>${row(1, "北西 )")}${row(2, "南 ]")}${row(3, "静穏")}</table>`;
    expect(parseHourlyWind(html).map((h) => h.direction)).toEqual(["北西", "", "静穏"]);
  });

  it("1日分の表から1〜24時の風を読み、日平均の風ベクトルを出す", () => {
    const hours = parseHourlyWind(loadFixture("env/amedas-hourly-2026-06-22.html"));
    expect(hours).toHaveLength(24);
    expect(hours[0]).toEqual({ hour: 1, speed: 0.6, direction: "南南東" });
    expect(windVector(hours)).toEqual({ u: -2.01, v: -1.61, meanSpeed: 2.8, hours: 24 });
  });

  const hour = (h: number, speed: number | null, direction: string): HourlyWind => ({ hour: h, speed, direction });

  it("北風（北から吹く）は南向きのベクトル。静穏は 0 として数える", () => {
    const hours = [...Array.from({ length: 20 }, (_, i) => hour(i + 1, 2, "北")), ...Array.from({ length: 4 }, (_, i) => hour(i + 21, 0, "静穏"))];
    expect(windVector(hours)).toEqual({ u: 0, v: -1.67, meanSpeed: 1.67, hours: 24 });
  });

  it("欠測や読めない方位の時間を除き、20時間に足りなければ null", () => {
    const hours = [...Array.from({ length: 19 }, (_, i) => hour(i + 1, 3, "東")), hour(20, null, "東"), hour(21, 3, "")];
    expect(windVector(hours)).toBeNull();
  });
});
