import { describe, expect, it } from "vitest";
import { errorMessages, jstDate, needsFetch, planEnvDates } from "../../src/env/plan";
import { envDay } from "./fixtures";

describe("jstDate", () => {
  it("日本時間の日付（UTC 15:00 で日付が変わる）", () => {
    expect(jstDate(new Date("2026-06-22T14:59:00Z"))).toBe("2026-06-22");
    expect(jstDate(new Date("2026-06-22T15:00:00Z"))).toBe("2026-06-23");
  });
});

describe("errorMessages", () => {
  it("error のデータ源だけを日付と名前付きで返す", () => {
    const day = envDay("2026-06-01", {
      tide: { status: "error", message: "潮位推算 阿久根: HTTP 503", data: null },
      current: { status: "missing", message: "潮流の値が無い", data: null },
    });
    expect(errorMessages(day)).toEqual(["2026-06-01 tide: 潮位推算 阿久根: HTTP 503"]);
  });
});

describe("needsFetch", () => {
  it("ファイルが無い日は取る", () => {
    expect(needsFetch(undefined, "2021-07-07")).toBe(true);
  });

  it("日付の当日・2日後までに取ったファイルは取り直す", () => {
    const fetchedOn = (date: string, fetchedAt: string) => envDay(date, { fetchedAt });
    expect(needsFetch(fetchedOn("2026-06-21", "2026-06-21T10:00:00.000Z"), "2026-06-21")).toBe(true);
    expect(needsFetch(fetchedOn("2026-06-21", "2026-06-23T10:00:00.000Z"), "2026-06-21")).toBe(true);
  });

  it("日付の3日後以降に取ったファイルは確定として取り直さない", () => {
    expect(needsFetch(envDay("2026-06-20", { fetchedAt: "2026-06-23T10:00:00.000Z" }), "2026-06-20")).toBe(false);
    expect(needsFetch(envDay("2021-07-07", { fetchedAt: "2026-06-23T10:00:00.000Z" }), "2021-07-07")).toBe(false);
  });

  it("fetchedAt が日付として読めなければ取り直す", () => {
    expect(needsFetch(envDay("2021-07-07", { fetchedAt: "not a date" }), "2021-07-07")).toBe(true);
  });

  it("前回 error のデータ源がある日は取り直す。missing だけなら取り直さない", () => {
    const failed = envDay("2026-06-01", { wind: { status: "error", message: "x", data: null } });
    const missing = envDay("2021-07-07", { current: { status: "missing", message: "x", data: null } });
    expect(needsFetch(failed, "2026-06-01")).toBe(true);
    expect(needsFetch(missing, "2021-07-07")).toBe(false);
  });
});

describe("planEnvDates", () => {
  it("取る日を古い順に返す", () => {
    const existing = new Map([["2026-06-01", envDay("2026-06-01")]]);
    expect(planEnvDates(["2026-06-22", "2026-06-01", "2021-07-07"], existing)).toEqual(["2021-07-07", "2026-06-22"]);
  });
});
