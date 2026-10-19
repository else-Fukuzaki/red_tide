import { z } from "zod";
import type { CurrentHour } from "../types";
import { round2 } from "./round";

const MARINE_BASE = "https://marine-api.open-meteo.com/v1/marine";
// 諸浦（仕事場）に一番近い海上の格子（1/12 度。約5.5km、獅子島側。2026-10-19 福崎さん了承）
export const SEA_POINT = { lat: 32.2917, lon: 130.2083 } as const;
const HOURLY = "sea_surface_temperature,ocean_current_velocity,ocean_current_direction";
const MIN_SEA_TEMP_HOURS = 20; // 日平均の水温に使う時間がこれより少なければ出さない
const KMH_PER_MS = 3.6;

const nullableNumbers = z.array(z.number().nullable());
const marineSchema = z.object({
  hourly: z
    .object({
      time: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)),
      sea_surface_temperature: nullableNumbers,
      ocean_current_velocity: nullableNumbers, // km/h
      ocean_current_direction: nullableNumbers, // 流れていく向き（北 0°、時計回り）
    })
    .refine(
      (h) => [h.sea_surface_temperature, h.ocean_current_velocity, h.ocean_current_direction].every((values) => values.length === h.time.length),
      "時刻と値の数が合わない",
    ),
});

export interface MarineDay {
  seaTemp: number | null; // 日平均（℃）
  currents: CurrentHour[];
}


export function marineUrl(date: string): string {
  return `${MARINE_BASE}?latitude=${SEA_POINT.lat}&longitude=${SEA_POINT.lon}&hourly=${HOURLY}&timezone=Asia%2FTokyo&start_date=${date}&end_date=${date}&cell_selection=sea`;
}

export function parseMarine(json: unknown): MarineDay {
  const { hourly } = marineSchema.parse(json);
  const temps = hourly.sea_surface_temperature.filter((t): t is number => t !== null);
  const seaTemp = temps.length >= MIN_SEA_TEMP_HOURS ? round2(temps.reduce((a, b) => a + b, 0) / temps.length) : null;
  const currents = hourly.time.flatMap((time, i) => {
    const speed = hourly.ocean_current_velocity[i] ?? null;
    const toward = hourly.ocean_current_direction[i] ?? null;
    return speed === null || toward === null ? [] : [{ hour: Number(time.slice(11, 13)), speedMs: round2(speed / KMH_PER_MS), towardDeg: toward }];
  });
  return { seaTemp, currents };
}
