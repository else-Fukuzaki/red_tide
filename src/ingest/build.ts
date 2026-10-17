import type { Thresholds } from "../config";
import { judgeObservation, maxLevel } from "../judge/judge";
import type { DayFile, IndexFile, ParsedEntry } from "../types";

const SUSPICIOUS_MIN_BODY_LINES = 10;

// 記事が取れたのに読めない＝ブログの書式が変わった可能性。既存データを上書きしないために使う。
export function isSuspiciousEntry(entry: ParsedEntry | null): boolean {
  if (!entry) return true;
  return (
    entry.title.includes("調査情報") &&
    entry.bodyLineCount >= SUSPICIOUS_MIN_BODY_LINES &&
    entry.observations.length === 0
  );
}

function buildDayFile(date: string, entries: readonly ParsedEntry[], thresholds: Thresholds): DayFile {
  const sorted = [...entries].sort((a, b) => a.entryNo - b.entryNo);
  const observations = sorted.flatMap((e) => e.observations.map((o) => judgeObservation(o, thresholds)));
  return {
    date,
    entries: sorted.map(({ entryNo, title, sourceUrl, comment }) => ({ entryNo, title, sourceUrl, comment })),
    observations,
    summary: {
      date,
      maxLevel: maxLevel(observations.map((o) => o.level)),
      recordCount: observations.length,
      reviewCount: observations.filter((o) => o.status === "needs_review").length,
    },
  };
}

export function buildDayFiles(entries: readonly ParsedEntry[], thresholds: Thresholds): DayFile[] {
  const dates = [...new Set(entries.map((e) => e.date))].sort();
  return dates.map((date) => buildDayFile(date, entries.filter((e) => e.date === date), thresholds));
}

export function buildIndex(days: readonly DayFile[], generatedAt: string): IndexFile {
  const dates = days.map((d) => d.summary).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { generatedAt, latestDate: dates[0]?.date ?? null, dates };
}
