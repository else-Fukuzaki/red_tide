import { dailyUrl, hourlyUrl } from "../../src/env/amedas";
import { marineUrl } from "../../src/env/marine";
import { oisstUrl } from "../../src/env/oisst";
import { tideUrl } from "../../src/env/tide";
import { loadFixture } from "../helpers";

// 保存済みの応答（URL → 本文）。2026-06-22 と 2021-07-07 の分
export function savedResponses(): Map<string, string> {
  return new Map([
    [dailyUrl(2026, 6), loadFixture("env/amedas-daily-2026-06.html")],
    [hourlyUrl("2026-06-22"), loadFixture("env/amedas-hourly-2026-06-22.html")],
    [tideUrl(2026), loadFixture("env/tide-ZJ-2026.txt")],
    [marineUrl("2026-06-22"), loadFixture("env/marine-2026-06-22.json")],
    [marineUrl("2021-07-07"), loadFixture("env/marine-2021-07-07.json")],
    [oisstUrl("2021-07-07"), loadFixture("env/oisst-2021-07-07.csv")],
  ]);
}
