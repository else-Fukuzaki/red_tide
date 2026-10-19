import { describe, expect, it } from "vitest";
import { moonAge, newMoonJd, tideName } from "../../src/env/moon";

const toIsoMinute = (jd: number): string => new Date((jd - 2440587.5) * 86_400_000).toISOString().slice(0, 16);

describe("newMoonJd", () => {
  it.each([
    [266, "2021-07-10T01:18"], // 実際は 01:17 UTC
    [307, "2024-11-01T12:49"], // 実際は 12:47 UTC
    [309, "2024-12-30T22:28"], // 実際は 22:27 UTC
  ])("k=%i の新月は %s ごろ", (k, iso) => {
    expect(toIsoMinute(newMoonJd(k))).toBe(iso);
  });
});

describe("moonAge", () => {
  it.each([
    ["2021-07-10", 0.1], // 新月の約2時間後が正午
    ["2026-06-15", 0], // 新月（02:56 UTC）の直後が正午（03:00 UTC）
    ["2026-06-22", 7],
    ["2024-03-10", 29.2], // 正午は新月（09:00 UTC）より前なので前の月の月齢
  ])("%s の正午の月齢は %s", (date, age) => {
    expect(moonAge(date)).toBe(age);
  });

  it("日付の形が正しくなければ失敗させる", () => {
    expect(() => moonAge("2026/06/22")).toThrow("日付の形が正しくない");
  });
});

describe("tideName", () => {
  it.each([
    [0, "spring"],
    [2.9, "spring"],
    [3, "middle"],
    [7, "neap"],
    [10.5, "long"],
    [11, "young"],
    [13.9, "middle"],
    [14, "spring"],
    [17.9, "spring"],
    [18, "middle"],
    [24, "neap"],
    [25, "long"],
    [26, "young"],
    [28, "middle"],
    [29.5, "spring"],
  ])("月齢 %s は %s", (age, name) => {
    expect(tideName(age)).toBe(name);
  });
});
