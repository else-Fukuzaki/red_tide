import { z } from "zod";
import type { ParsedEntry } from "../types";

const entryCountSchema = z.object({ ok: z.number().int().min(0), review: z.number().int().min(0) });
const baselineSchema = z.object({ byEntry: z.record(z.string(), entryCountSchema) });

export type EntryCount = z.infer<typeof entryCountSchema>;
export type Baseline = z.infer<typeof baselineSchema>;

export interface CorpusSummary extends Baseline {
  entries: number;
  withObservations: number;
  ok: number;
  review: number;
  reviewLines: { entryNo: number; reason: string | null; raw: string }[];
}

export function parseBaseline(input: unknown): Baseline {
  return baselineSchema.parse(input);
}

export function summarizeCorpus(entries: readonly ParsedEntry[]): CorpusSummary {
  const counts = entries.map((e) => ({
    entryNo: e.entryNo,
    ok: e.observations.filter((o) => o.status === "ok").length,
    review: e.observations.filter((o) => o.status === "needs_review").length,
  }));
  return {
    entries: entries.length,
    withObservations: entries.filter((e) => e.observations.length > 0).length,
    ok: counts.reduce((sum, c) => sum + c.ok, 0),
    review: counts.reduce((sum, c) => sum + c.review, 0),
    byEntry: Object.fromEntries(counts.map((c) => [String(c.entryNo), { ok: c.ok, review: c.review }])),
    reviewLines: entries.flatMap((e) =>
      e.observations
        .filter((o) => o.status === "needs_review")
        .map((o) => ({ entryNo: e.entryNo, reason: o.reviewReason, raw: o.raw })),
    ),
  };
}

// パーサ変更で悪化した記事を列挙する。新しく増えた記事は比べない。
export function compareToBaseline(current: Baseline, baseline: Baseline): string[] {
  return Object.entries(baseline.byEntry).flatMap(([entryNo, before]) => {
    const after = current.byEntry[entryNo];
    if (!after) return [`blog-entry-${entryNo}: 基準にあるが今回は無い`];
    return [
      ...(after.ok < before.ok ? [`blog-entry-${entryNo}: 読めた件数 ${before.ok} → ${after.ok}`] : []),
      ...(after.review > before.review ? [`blog-entry-${entryNo}: 要確認 ${before.review} → ${after.review}`] : []),
    ];
  });
}
