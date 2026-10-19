import type { EnvDayFile, EnvSection } from "../../src/types";

const okSection = <T>(data: T): EnvSection<T> => ({ status: "ok", message: null, data });

// 全データ源が取れた日（テスト用）
export function envDay(date: string, overrides: Partial<EnvDayFile> = {}): EnvDayFile {
  return {
    date,
    fetchedAt: "2026-06-23T10:00:00.000Z",
    moon: { age: 7, tideName: "neap" },
    weather: okSection({ airTempMean: 23, airTempMax: 26.1, airTempMin: 21.2, precipitationMm: 2, sunshineHours: 1.6 }),
    wind: okSection({ u: -2.01, v: -1.61, meanSpeed: 2.8, hours: 24 }),
    tide: okSection({ hourlyCm: [], highs: [], lows: [], rangeCm: 127 }),
    seaTemp: okSection({ celsius: 25.07, source: "open-meteo" as const }),
    current: okSection({ hourly: [] }),
    ...overrides,
  };
}
