import type { EnvDayFile } from "../types";

// 直近の日は、その日の夜の分などが後から埋まるので毎回取り直す
export const RECENT_REFETCH_DAYS = 3;
const MS_PER_DAY = 86_400_000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const SECTIONS = ["weather", "wind", "tide", "seaTemp", "current"] as const;

export function jstDate(now: Date): string {
  return new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

function daysBefore(date: string, today: string): number {
  return (Date.parse(today) - Date.parse(date)) / MS_PER_DAY;
}

export function errorMessages(day: EnvDayFile): string[] {
  return SECTIONS.flatMap((key) => (day[key].status === "error" ? [`${day.date} ${key}: ${day[key].message ?? ""}`] : []));
}

export function needsFetch(existing: EnvDayFile | undefined, date: string, today: string): boolean {
  if (!existing) return true;
  if (daysBefore(date, today) < RECENT_REFETCH_DAYS) return true;
  return errorMessages(existing).length > 0;
}

// 環境データを取る観測日（古い順）。ファイルが無い日、直近の日、前回取れなかったデータ源がある日
export function planEnvDates(observationDates: readonly string[], existing: ReadonlyMap<string, EnvDayFile>, today: string): string[] {
  return observationDates.filter((date) => needsFetch(existing.get(date), date, today)).sort();
}
