import type { EnvDayFile } from "../types";

// 直近の日は夜の分などが後から埋まるので、日付から3日以上たって取るまで取り直す。実行が抜けた日があっても次の実行で埋まる
export const RECENT_REFETCH_DAYS = 3;
const MS_PER_DAY = 86_400_000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const SECTIONS = ["weather", "wind", "tide", "seaTemp", "current"] as const;

export function jstDate(now: Date): string {
  return new Date(now.getTime() + JST_OFFSET_MS).toISOString().slice(0, 10);
}

function daysBefore(date: string, laterDate: string): number {
  return (Date.parse(laterDate) - Date.parse(date)) / MS_PER_DAY;
}

export function errorMessages(day: EnvDayFile): string[] {
  return SECTIONS.flatMap((key) => (day[key].status === "error" ? [`${day.date} ${key}: ${day[key].message ?? ""}`] : []));
}

// 日付から RECENT_REFETCH_DAYS 日たつ前に取ったファイルは確定していない。fetchedAt が読めなければ取り直す
export function needsFetch(existing: EnvDayFile | undefined, date: string): boolean {
  if (!existing) return true;
  const fetchedAt = new Date(existing.fetchedAt);
  if (Number.isNaN(fetchedAt.getTime())) return true;
  if (daysBefore(date, jstDate(fetchedAt)) < RECENT_REFETCH_DAYS) return true;
  return errorMessages(existing).length > 0;
}

// 環境データを取る観測日（古い順）。ファイルが無い日、取るのが早すぎた日、前回取れなかったデータ源がある日
export function planEnvDates(observationDates: readonly string[], existing: ReadonlyMap<string, EnvDayFile>): string[] {
  return observationDates.filter((date) => needsFetch(existing.get(date), date)).sort();
}
