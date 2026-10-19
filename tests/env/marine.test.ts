import { describe, expect, it } from "vitest";
import { marineUrl, parseMarine } from "../../src/env/marine";
import { loadFixture } from "../helpers";

const json = (name: string): unknown => JSON.parse(loadFixture(name));

describe("marineUrl", () => {
  it("諸浦に一番近い海上の格子の1日分", () => {
    expect(marineUrl("2026-06-22")).toBe(
      "https://marine-api.open-meteo.com/v1/marine?latitude=32.2917&longitude=130.2083&hourly=sea_surface_temperature,ocean_current_velocity,ocean_current_direction&timezone=Asia%2FTokyo&start_date=2026-06-22&end_date=2026-06-22&cell_selection=sea",
    );
  });
});

describe("parseMarine", () => {
  it("日平均の水温と、時間ごとの潮流（km/h → m/s）", () => {
    const day = parseMarine(json("env/marine-2026-06-22.json"));
    expect(day.seaTemp).toBe(25.07);
    expect(day.currents).toHaveLength(24);
    expect(day.currents[0]).toEqual({ hour: 0, speedMs: 0.11, towardDeg: 207 });
    expect(day.currents[23]).toEqual({ hour: 23, speedMs: 0.19, towardDeg: 270 });
  });

  it("2021 年は水温・潮流とも値が無い", () => {
    expect(parseMarine(json("env/marine-2021-07-07.json"))).toEqual({ seaTemp: null, currents: [] });
  });

  it("水温の値がある時間が20時間に足りなければ null", () => {
    const time = Array.from({ length: 24 }, (_, h) => `2026-06-22T${String(h).padStart(2, "0")}:00`);
    const temps = Array.from({ length: 24 }, (_, h) => (h < 19 ? 25 : null));
    const none = Array.from({ length: 24 }, () => null);
    const day = parseMarine({ hourly: { time, sea_surface_temperature: temps, ocean_current_velocity: none, ocean_current_direction: none } });
    expect(day.seaTemp).toBeNull();
  });

  it("時刻の形が違う応答は失敗させる", () => {
    const none = [null];
    expect(() =>
      parseMarine({ hourly: { time: ["2026-06-22 00:00"], sea_surface_temperature: none, ocean_current_velocity: none, ocean_current_direction: none } }),
    ).toThrow();
  });

  it("時刻と値の数が合わない応答は失敗させる", () => {
    const time = ["2026-06-22T00:00", "2026-06-22T01:00"];
    expect(() =>
      parseMarine({ hourly: { time, sea_surface_temperature: [25, 25], ocean_current_velocity: [1], ocean_current_direction: [90, 90] } }),
    ).toThrow("時刻と値の数が合わない");
  });

  it("形の違う応答は失敗させる", () => {
    expect(() => parseMarine({ error: true, reason: "x" })).toThrow();
  });
});
