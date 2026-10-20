# 赤潮アプリ 計画②b：似た過去日の検索 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 全観測日について、別の年の同じ時期で、赤潮の地点の並び・風・潮・気温と水温が似ている過去日を最大3件探し、`data/similar/YYYY-MM-DD.json` に保存して、毎日の取り込みで自動更新する。

**Architecture:** `src/similar/` に、候補日の決め方（`candidates.ts`）、項目ごとの近さ（赤潮 `bloom.ts`、風・潮・気温と水温 `envParts.ts`）、重みの合計と上位の選び方（`findSimilar.ts`）を、ファイルを触らない純粋関数として分ける。`runSimilar` が `data/observations/` と `data/env/` を読んで全日を計算し、`data/similar/` を書き直す（観測日から消えた日のファイルは消す）。重み・しきい値・期間・差の大きさはすべて `config/similarity.json` に置く。GitHub Actions の環境データ取得のあとに `npm run similar` を実行して commit する。

**Tech Stack:** Node 24 / TypeScript 5.9 / tsx / vitest 5（+ coverage-v8）/ zod 4（設定と保存済みファイルの検証）

- 設計書: [../specs/2026-10-15-akashio-app-design.md](../specs/2026-10-15-akashio-app-design.md)（7章が対象。3章・4章・8〜10章も関係）
- 計画②: [2026-10-19-akashio-env-data.md](2026-10-19-akashio-env-data.md)（`data/env/` の形と `readEnvDays`、`tests/env/fixtures.ts` の `envDay` はここで作ったもの）

---

## この計画の範囲

| 含む | 含まない（別の計画） |
|---|---|
| `config/similarity.json`、候補日の決め方、項目ごとの近さと理由の文、重みの割り直し、上位 3 件、`data/similar/` の読み書き、`npm run similar`、Actions への追加、196 観測日の初回計算 | 画面での表示（計画③。試作への反映は別作業）、重み・しきい値の調整（クライアント様に見ていただいてから） |

## 現在の状態（2026-10-20 計画作成時）

- 計画を書く途中で、規則が実データで成り立つかを確かめるため、作業用のコピーで全タスクのコードとテストを作り、`npx vitest run --coverage`（369 件パス、`src/similar` の行カバレッジ 99.27%）と `npx tsc --noEmit` が通ること、実データの 196 観測日で計算できること（約 1 秒）を確認した。この計画のコードはそのときのものをそのまま載せている
- 同じ式を Python でも別に組んで、点数が一致することを確かめた（例: 下限・別の年の条件を入れる前、2021-07-26 の 1 件目 2021-07-12 が 0.835）
- **設計書 7章・3章・4章・10章は、この計画と一緒に更新済み**（下の「設計で決めたこと」）
- コード（`src/similar/`、テスト）は未作成。Task 1 から TDD（テストを先に書いて失敗を確認 → 実装 → パス → コミット）で進める

## 設計で決めたこと（設計書 7章に反映済み）

- **候補**: 基準日より前の**別の年**の観測日で、年内の日付の差が ±30 日以内（うるう日は 2/28 とみなす）。基準日から 7 日以内の日は除く（別の年に限ったので年の変わり目だけで効く）。その後 7 日以内に観測がある日だけ。**同じ年の日は比べない**（2026-10-20 福崎さん）
- **共通する地点の下限**: 両日に共通する地点が **20 か所以上**ある日だけを比べる（2026-10-20 福崎さん）。`minCommonStations` で変えられる
- **赤潮の並び**: 判定した値（`level` が null でない = 0/2/5/10m・要確認でない・欠測でない）だけを使う。種不明は `thresholds.json` の `unknownSpeciesAs`（シャットネラ）とみなす。共通する地点・層ごとに、どちらかの日にある種の log10(細胞数+1) の差（書かれていない種は 0 細胞）を大きさ 3 で近さにして平均 → 0.7、注意報以上の地点の重なり（和集合に対する共通部分。両日とも無ければ 1）→ 0.3
- **風**: 日平均の風ベクトルの差 / 5m/s。**潮**: 潮名が同じか（0.5）＋潮位差の差 / 100cm（0.5）。潮位差が無ければ潮名だけ。**気温・水温**: 日平均気温の差 / 5℃ と水温の差 / 3℃ の平均。近さはどれも `max(0, 1 − 差 / 大きさ)`
- **欠けた項目**: 環境データが無い項目は `parts` を null にし、残りの重みで割り直す。赤潮の並びは必ず比べるので、その重みは 0 にできない（設定で拒否する）
- **並び**: しきい値（0.7）以上を、点数の高い順・同点は新しい日を先に最大 3 件。点数は小数 3 桁に丸め、丸めた値でしきい値と比べる
- **ファイル**: 日時は入れない（データが同じなら毎日の実行で差分が出ない）。全日を毎回書き直し、観測日から消えた日のファイルは消す
- **失敗**: 計算に失敗しても赤潮データ・環境データは commit し、Actions を失敗にしてメールで知らせる（設計書 8章）

## 初回計算の見込み（作業用コピーでの結果）

- 観測日 196 日のうち、似た過去日が見つかる日 **87 日**（1 件 17 日・2 件 8 日・3 件 62 日）、見つからない日 109 日
- 比べた日が 0 の日（`candidateCount` 0）がある。2021 年の日は前の年が無いので必ず 0 件
- 参考: 下限を 1・3・5・10・15 か所にすると、見つかる日は 120・110・106・93・91 日

---

## ファイル構成

```
config/similarity.json        重み・しきい値・件数・期間・共通する地点の下限・差の大きさ
src/config.ts                 （変更）SimilarityConfig の検証と読み込み
src/types.ts                  （変更）SimilarDayFile・SimilarMatch・SimilarPartName
src/similar/candidates.ts     日数の差、年内の日付の差、候補日（別の年・同じ時期・その後の観測）
src/similar/closeness.ts      差 → 近さ、平均、PartResult（近さと理由）
src/similar/bloom.ts          観測日 → 地点・層ごとの細胞数、赤潮の並びの近さ
src/similar/envParts.ts       風・潮・気温と水温の近さと理由の文、風向（8 方位）
src/similar/findSimilar.ts    重みの割り直し、1 つの基準日の似た過去日
src/similar/files.ts          data/observations の読み込み、data/similar の書き直し
src/similar/run.ts            全観測日を計算して保存する
src/similar/cli.ts            npm run similar の入口
tests/config.test.ts          （変更）
tests/similar/*.test.ts       上のそれぞれのテスト
tests/similar/fixtures.ts     テスト用の観測と日ごとのファイル
package.json                  （変更）"similar" スクリプト
vitest.config.ts              （変更）src/similar/cli.ts をカバレッジの対象外に
.github/workflows/ingest.yml  （変更）似た過去日の計算の段を追加
data/similar/YYYY-MM-DD.json  計算結果（Task 10 の初回計算で作る）
```

---

### Task 1: 似た過去日の設定

**Files:**
- Create: `config/similarity.json`
- Modify: `src/config.ts`
- Test: `tests/config.test.ts`

- [ ] **Step 1: テストを書く（`tests/config.test.ts`）**

import を次にする:

```ts
import {
  loadSimilarityConfig,
  loadStationsConfig,
  loadThresholds,
  parseSimilarityConfig,
  parseStationsConfig,
  parseThresholds,
} from "../src/config";
```

`describe("ファイルからの読み込み", ...)` の前に追加する:

```ts
describe("parseSimilarityConfig", () => {
  const similarity = {
    weights: { bloom: 0.4, wind: 0.25, tide: 0.2, temp: 0.15 },
    threshold: 0.7,
    maxResults: 3,
    seasonWindowDays: 30,
    excludeNearDays: 7,
    followUpDays: 7,
    minCommonStations: 20,
    scales: { log10Cells: 3, windMs: 5, tideRangeCm: 100, airTempC: 5, seaTempC: 3 },
    bloomAlertShare: 0.3,
    tideNameShare: 0.5,
  };

  it("正しい設定を受け付ける", () => {
    expect(parseSimilarityConfig(similarity)).toEqual(similarity);
  });

  it("赤潮の重みが 0 の設定を拒否する（必ず比べる項目なので、割り直しの分母が 0 になりうる）", () => {
    expect(() => parseSimilarityConfig({ ...similarity, weights: { ...similarity.weights, bloom: 0 } })).toThrow();
  });

  it("しきい値が 1 を超える設定と、差の大きさが 0 の設定を拒否する", () => {
    expect(() => parseSimilarityConfig({ ...similarity, threshold: 1.2 })).toThrow();
    expect(() => parseSimilarityConfig({ ...similarity, scales: { ...similarity.scales, windMs: 0 } })).toThrow();
    expect(() => parseSimilarityConfig({ ...similarity, minCommonStations: 0 })).toThrow();
  });
});
```

「リポジトリの config を読める」の `loadStationsConfig` の行の後に追加する:

```ts
    await expect(loadSimilarityConfig("config/similarity.json")).resolves.toMatchObject({ threshold: 0.7, maxResults: 3, minCommonStations: 20 });
```

- [ ] **Step 2: テストが失敗することを確かめる**

Run: `npx vitest run tests/config.test.ts`
Expected: FAIL（`parseSimilarityConfig` が無い）

- [ ] **Step 3: `config/similarity.json` を作る**

```json
{
  "weights": { "bloom": 0.4, "wind": 0.25, "tide": 0.2, "temp": 0.15 },
  "threshold": 0.7,
  "maxResults": 3,
  "seasonWindowDays": 30,
  "excludeNearDays": 7,
  "minCommonStations": 20,
  "followUpDays": 7,
  "scales": { "log10Cells": 3, "windMs": 5, "tideRangeCm": 100, "airTempC": 5, "seaTempC": 3 },
  "bloomAlertShare": 0.3,
  "tideNameShare": 0.5
}
```

- [ ] **Step 4: `src/config.ts` に追加する**

`stationsSchema` の後に:

```ts
const nonNegative = z.number().min(0);
const positive = z.number().positive();
const share = z.number().min(0).max(1);

// 似た過去日の検索（設計書 7章）。差がこの大きさ（scales）以上なら近さ 0
const similaritySchema = z.object({
  weights: z.object({ bloom: positive, wind: nonNegative, tide: nonNegative, temp: nonNegative }), // bloom は必ず比べるので 0 にしない
  threshold: share,
  maxResults: z.number().int().positive(),
  seasonWindowDays: z.number().int().min(0).max(182), // 年内の日付の差
  excludeNearDays: z.number().int().min(0), // 基準日からこの日数以内の日は候補にしない
  followUpDays: z.number().int().positive(), // 候補日からこの日数以内の観測を「その後」とする
  minCommonStations: z.number().int().positive(), // 両日に共通する地点がこれより少ない日は候補から外す
  scales: z.object({ log10Cells: positive, windMs: positive, tideRangeCm: positive, airTempC: positive, seaTempC: positive }),
  bloomAlertShare: share, // 赤潮の近さのうち、注意報以上の地点の重なりの割合
  tideNameShare: share, // 潮の近さのうち、潮名が同じかの割合
});
```

型の並びに `export type SimilarityConfig = z.infer<typeof similaritySchema>;` を、`parseStationsConfig` の後に:

```ts
export function parseSimilarityConfig(input: unknown): SimilarityConfig {
  return similaritySchema.parse(input);
}
```

ファイルの末尾に:

```ts
export function loadSimilarityConfig(path: string): Promise<SimilarityConfig> {
  return loadValidated(path, parseSimilarityConfig);
}
```

- [ ] **Step 5: テストが通ることを確かめる**

Run: `npx vitest run tests/config.test.ts && npm run typecheck`
Expected: PASS、型エラーなし

- [ ] **Step 6: Commit**

```bash
git add config/similarity.json src/config.ts tests/config.test.ts
git commit -m "feat: 似た過去日の重み・しきい値・期間の設定を読む"
```

---

### Task 2: 似た過去日の JSON の形

**Files:**
- Modify: `src/types.ts`（末尾に追加）

型だけなのでテストは無い。型チェックで確かめる。

- [ ] **Step 1: `src/types.ts` の末尾に追加する**

```ts
// ---- 似た過去日（data/similar/YYYY-MM-DD.json。設計書 7章）----

export type SimilarPartName = "bloom" | "wind" | "tide" | "temp"; // 赤潮が出ている地点の並び・風・潮・気温と水温

export interface SimilarMatch {
  date: string; // 似た日
  score: number; // 合計の近さ（0〜1）。比べられた項目の重みで割り直したもの
  parts: Record<SimilarPartName, number | null>; // 項目ごとの近さ（0〜1）。null = 比べられなかった（環境データが無い）
  reasons: string[]; // 画面に出す理由（例「気温の差 1.2℃」「同じ大潮」）
  followUps: string[]; // その後の観測日（古い順）
}

export interface SimilarDayFile {
  date: string; // 基準日
  candidateCount: number; // 比べた日の数（候補の条件に合い、共通する地点が minCommonStations か所以上ある日）
  matches: SimilarMatch[]; // しきい値以上を近い順に最大 maxResults 件。無ければ空
}
```

- [ ] **Step 2: 型チェック**

Run: `npm run typecheck`
Expected: エラーなし

- [ ] **Step 3: Commit**

```bash
git add src/types.ts
git commit -m "feat: 似た過去日の JSON の形を決める"
```

---

### Task 3: 候補日の決め方

**Files:**
- Create: `src/similar/candidates.ts`
- Test: `tests/similar/candidates.test.ts`

同じ年の日は比べない。年の変わり目は `seasonDayDiff` が短い方の差を返すので、12 月末と 1 月初めも同じ時期になる。`excludeNearDays` はそのときだけ効く

- [ ] **Step 1: テストを書く（`tests/similar/candidates.test.ts`）**

```ts
import { describe, expect, it } from "vitest";
import { candidatesFor, daysBetween, seasonDayDiff } from "../../src/similar/candidates";

const settings = { seasonWindowDays: 30, excludeNearDays: 7, followUpDays: 7 };

describe("daysBetween", () => {
  it("後の日なら正、前の日なら負", () => {
    expect(daysBetween("2024-07-01", "2024-07-08")).toBe(7);
    expect(daysBetween("2024-07-08", "2024-07-01")).toBe(-7);
    expect(daysBetween("2023-12-31", "2024-01-01")).toBe(1);
  });
});

describe("seasonDayDiff", () => {
  it("年が違っても年内の日付の差を返す", () => {
    expect(seasonDayDiff("2024-07-15", "2021-07-15")).toBe(0);
    expect(seasonDayDiff("2024-07-15", "2021-08-14")).toBe(30);
    expect(seasonDayDiff("2024-07-15", "2021-08-15")).toBe(31);
  });

  it("うるう年でも同じ月日は差 0。うるう日は 2/28 とみなす", () => {
    expect(seasonDayDiff("2024-03-01", "2023-03-01")).toBe(0);
    expect(seasonDayDiff("2024-02-29", "2023-02-28")).toBe(0);
  });

  it("年の変わり目をまたぐ差は短い方", () => {
    expect(seasonDayDiff("2024-12-30", "2023-01-02")).toBe(3);
  });
});

describe("candidatesFor", () => {
  it("基準日と同じ年の日と、基準日以降の日は候補にしない", () => {
    const dates = ["2021-07-01", "2021-07-02", "2024-06-20", "2024-06-21", "2024-07-10", "2025-07-01", "2025-07-02"];
    expect(candidatesFor("2024-07-10", dates, settings).map((c) => c.date)).toEqual(["2021-07-01"]);
  });

  it("年をまたいでも、基準日から 7 日以内の日は候補にしない", () => {
    const dates = ["2023-12-25", "2023-12-26", "2023-12-27", "2023-12-28", "2024-01-03"];
    expect(candidatesFor("2024-01-03", dates, settings).map((c) => c.date)).toEqual(["2023-12-25", "2023-12-26"]); // 12-27 はちょうど 7 日前
  });

  it("年内の日付の差が 30 日を超える日は候補にしない（30 日ちょうどは候補）", () => {
    const dates = ["2021-06-15", "2021-06-16", "2021-06-17", "2021-06-18", "2024-07-16"];
    expect(candidatesFor("2024-07-16", dates, settings).map((c) => c.date)).toEqual(["2021-06-16", "2021-06-17"]);
  });

  it("その後 7 日以内に観測が無い日（07-09・07-28）は候補にしない。その後の観測日を古い順に付ける", () => {
    const dates = ["2021-07-01", "2021-07-03", "2021-07-08", "2021-07-09", "2021-07-20", "2021-07-27", "2021-07-28", "2024-07-10"];
    expect(candidatesFor("2024-07-10", dates, settings)).toEqual([
      { date: "2021-07-01", followUps: ["2021-07-03", "2021-07-08"] },
      { date: "2021-07-03", followUps: ["2021-07-08", "2021-07-09"] },
      { date: "2021-07-08", followUps: ["2021-07-09"] },
      { date: "2021-07-20", followUps: ["2021-07-27"] },
      { date: "2021-07-27", followUps: ["2021-07-28"] },
    ]);
  });
});
```

- [ ] **Step 2: テストが失敗することを確かめる**

Run: `npx vitest run tests/similar/candidates.test.ts`
Expected: FAIL（`src/similar/candidates` が無い）

- [ ] **Step 3: 実装する（`src/similar/candidates.ts`）**

```ts
import type { SimilarityConfig } from "../config";

const MS_PER_DAY = 86_400_000;
const DAYS_PER_YEAR = 365;
const COMMON_YEAR = 2001; // 年内の日付を比べるための、うるう年でない年

export type CandidateSettings = Pick<SimilarityConfig, "seasonWindowDays" | "excludeNearDays" | "followUpDays">;

export interface Candidate {
  date: string;
  followUps: string[]; // その後 followUpDays 日以内の観測日（古い順）
}

// from から to までの日数（to が後なら正）
export function daysBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / MS_PER_DAY;
}

function dayOfYear(date: string): number {
  const [, month = 1, day = 1] = date.split("-").map(Number);
  const dayInCommonYear = month === 2 && day === 29 ? 28 : day; // うるう日は 2/28 とみなす
  return (Date.UTC(COMMON_YEAR, month - 1, dayInCommonYear) - Date.UTC(COMMON_YEAR, 0, 1)) / MS_PER_DAY;
}

// 年内の日付の差（0〜182）。年の変わり目をまたいでも近ければ小さい
export function seasonDayDiff(a: string, b: string): number {
  const diff = Math.abs(dayOfYear(a) - dayOfYear(b));
  return Math.min(diff, DAYS_PER_YEAR - diff);
}

function yearOf(date: string): string {
  return date.slice(0, 4);
}

// 基準日の候補（古い順）。基準日より前の別の年の日で、基準日から excludeNearDays 日を超えて離れ、年内の日付の差が seasonWindowDays 以内、
// その後 followUpDays 日以内に観測がある日。dates は観測日の一覧（古い順）
export function candidatesFor(baseDate: string, dates: readonly string[], settings: CandidateSettings): Candidate[] {
  return dates.flatMap((date) => {
    if (yearOf(date) === yearOf(baseDate)) return []; // 同じ年の日は比べない（2026-10-20 福崎さん）
    if (daysBetween(date, baseDate) <= settings.excludeNearDays) return [];
    if (seasonDayDiff(date, baseDate) > settings.seasonWindowDays) return [];
    const followUps = dates.filter((later) => {
      const gap = daysBetween(date, later);
      return gap > 0 && gap <= settings.followUpDays;
    });
    return followUps.length === 0 ? [] : [{ date, followUps }];
  });
}
```

- [ ] **Step 4: テストが通ることを確かめる**

Run: `npx vitest run tests/similar/candidates.test.ts && npm run typecheck`
Expected: PASS（8 件）、型エラーなし

- [ ] **Step 5: Commit**

```bash
git add tests/similar/candidates.test.ts src/similar/candidates.ts
git commit -m "feat: 似た過去日の候補（別の年・同じ時期・その後の観測あり）を決める"
```

---

### Task 4: 赤潮の地点の並びの近さ

**Files:**
- Create: `src/similar/closeness.ts`、`src/similar/bloom.ts`
- Test: `tests/similar/bloom.test.ts`、`tests/similar/fixtures.ts`

`level` が null でない値 = 判定した値（判定する層・要確認でない・欠測でない）なので、`level` だけを見て選ぶ。`ObservedDay` は日ごとのファイルのうち似た過去日に使う項目だけの型（Task 7 の読み込みで、ほかの項目まで調べずに済むように）

- [ ] **Step 1: テストを書く（`tests/similar/bloom.test.ts`）**

```ts
import { describe, expect, it } from "vitest";
import { bloomProfile, compareBloom } from "../../src/similar/bloom";
import { dayFile, obs } from "./fixtures";

const settings = { bloomAlertShare: 0.3, minCommonStations: 1, scales: { log10Cells: 3 } };

describe("bloomProfile", () => {
  it("判定した値だけを、地点・層・種ごとの最大で持つ。種不明は判定と同じ種とみなす", () => {
    const profile = bloomProfile(
      dayFile("2024-07-10", [
        obs("白瀬", "chattonella", [[0, 3, "none"], [15, 900, null], [5, null, null]]),
        obs("白瀬", "unknown", [[0, 8, "advisory"]]),
        obs("白瀬", "karenia", [[0, 50, "none"]]),
        obs("幣串", "chattonella", [[0, 99, null]], { status: "needs_review" }),
        obs(null, "chattonella", [[0, 20, "warning"]]),
      ]),
      "chattonella",
    );

    expect([...profile.keys()]).toEqual(['["白瀬",0]']);
    const point = profile.get('["白瀬",0]');
    expect(point?.alert).toBe(true);
    expect([...(point?.cells ?? [])]).toEqual([
      ["chattonella", 8],
      ["karenia", 50],
    ]);
  });
});

describe("compareBloom", () => {
  const day = (date: string, chattonella: number, level: "none" | "advisory" | "warning") =>
    bloomProfile(dayFile(date, [obs("白瀬", "chattonella", [[0, chattonella, level]]), obs("幣串", "chattonella", [[0, 0, "none"]])]), "chattonella");

  it("共通する地点・層が無ければ null", () => {
    const other = bloomProfile(dayFile("2021-07-10", [obs("宮ノ浦", "chattonella", [[0, 0, "none"]])]), "chattonella");
    expect(compareBloom(day("2024-07-10", 0, "none"), other, settings)).toBeNull();
  });

  it("共通する地点が minCommonStations か所より少なければ null", () => {
    expect(compareBloom(day("2024-07-10", 0, "none"), day("2021-07-10", 0, "none"), { ...settings, minCommonStations: 3 })).toBeNull();
    expect(compareBloom(day("2024-07-10", 0, "none"), day("2021-07-10", 0, "none"), { ...settings, minCommonStations: 2 })).not.toBeNull();
  });

  it("同じ値で注意報以上の地点が無ければ近さ 1", () => {
    expect(compareBloom(day("2024-07-10", 0, "none"), day("2021-07-10", 0, "none"), settings)).toEqual({
      closeness: 1,
      reasons: ["共通する地点 2 か所"],
    });
  });

  it("log10(細胞数+1) の差を scale で割って近さにし、注意報以上の地点の重なりを 0.3 の割合で足す", () => {
    // 白瀬: log10(1000) − log10(10) ≈ 2 → 近さ 1/3、幣串: 近さ 1 → 細胞数の近さ 2/3。注意報以上は白瀬が両日 → 重なり 1
    const result = compareBloom(day("2024-07-10", 999, "warning"), day("2021-07-10", 9, "warning"), settings);
    expect(result?.closeness).toBeCloseTo(0.7 * (2 / 3) + 0.3 * 1, 10);
    expect(result?.reasons).toEqual(["共通する地点 2 か所", "注意報以上の地点が 1 か所重なる"]);
  });

  it("片方の日だけ注意報以上なら重なりは 0。差が scale 以上の地点は近さ 0", () => {
    // 白瀬: log10(10000) − 0 = 4 ≥ 3 → 0、幣串: 1 → 細胞数の近さ 0.5
    const result = compareBloom(day("2024-07-10", 9999, "warning"), day("2021-07-10", 0, "none"), settings);
    expect(result?.closeness).toBeCloseTo(0.7 * 0.5, 10);
  });

  it("片方の日にしか書かれていない種は 0 細胞として比べる", () => {
    const base = bloomProfile(dayFile("2024-07-10", [obs("白瀬", "karenia", [[0, 999, "advisory"]])]), "chattonella");
    const other = bloomProfile(dayFile("2021-07-10", [obs("白瀬", "chattonella", [[0, 0, "none"]])]), "chattonella");
    // karenia: 3 の差 → 0、chattonella: 差 0 → 1。平均 0.5。注意報以上は片方だけ → 重なり 0
    expect(compareBloom(base, other, settings)?.closeness).toBeCloseTo(0.7 * 0.5, 10);
  });
});
```

- [ ] **Step 2: テストを書く（`tests/similar/fixtures.ts`）**

```ts
import type { DayFile, JudgedObservation, Level, Species } from "../../src/types";

// テスト用の観測。values は [層, 細胞数, レベル]。判定しない層・欠測はレベル null
export function obs(
  station: string | null,
  species: Species,
  values: ReadonlyArray<readonly [number | "bottom", number | null, Level | null]>,
  overrides: Partial<JudgedObservation> = {},
): JudgedObservation {
  const depths = values.map(([depth, value, level]) => ({ depth, value, level }));
  return {
    date: "2024-07-10",
    time: null,
    station,
    category: "fisher",
    species,
    depths,
    depthsAssumed: false,
    trend: null,
    status: "ok",
    reviewReason: null,
    raw: "",
    sourceUrl: "",
    level: null,
    ...overrides,
  };
}

export function dayFile(date: string, observations: JudgedObservation[]): DayFile {
  return {
    date,
    entries: [],
    observations: observations.map((o) => ({ ...o, date })),
    summary: { date, maxLevel: null, recordCount: observations.length, reviewCount: 0 },
  };
}
```

- [ ] **Step 3: テストが失敗することを確かめる**

Run: `npx vitest run tests/similar/bloom.test.ts`
Expected: FAIL（`src/similar/bloom` が無い）

- [ ] **Step 4: 実装する（`src/similar/closeness.ts`）**

```ts
// 差を 0〜1 の近さにする。差が scale 以上なら 0
export function closeness(diff: number, scale: number): number {
  return Math.max(0, 1 - Math.abs(diff) / scale);
}

export function mean(values: readonly number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export interface PartResult {
  closeness: number; // 0〜1
  reasons: string[]; // 画面に出す理由
}
```

- [ ] **Step 5: 実装する（`src/similar/bloom.ts`）**

```ts
import type { SimilarityConfig, Thresholds } from "../config";
import type { DayFile, Depth, JudgedDepthValue, JudgedObservation, Species } from "../types";
import { closeness, mean, type PartResult } from "./closeness";

type KnownSpecies = Exclude<Species, "unknown">;

interface Point {
  station: string;
  cells: ReadonlyMap<KnownSpecies, number>; // 種ごとの最大の細胞数
  alert: boolean; // 注意報以上
}

// 似た過去日に使う観測の項目（data/observations の日ごとのファイルの一部）
export interface ObservedDay {
  date: DayFile["date"];
  observations: ReadonlyArray<Pick<JudgedObservation, "station" | "species"> & { depths: ReadonlyArray<Pick<JudgedDepthValue, "depth" | "value" | "level">> }>;
}

// 地点・層（0/2/5/10m）ごとの細胞数。キーは pointKey
export type BloomProfile = ReadonlyMap<string, Point>;

export type BloomSettings = Pick<SimilarityConfig, "bloomAlertShare" | "minCommonStations"> & { scales: Pick<SimilarityConfig["scales"], "log10Cells"> };

function pointKey(station: string, depth: Depth): string {
  return JSON.stringify([station, depth]);
}

// 判定した値（level が null でない = 要確認でない・判定する層・欠測でない）だけを使う。種不明は判定と同じ種とみなす
export function bloomProfile(day: ObservedDay, unknownSpeciesAs: Thresholds["unknownSpeciesAs"]): BloomProfile {
  const values = day.observations.flatMap((o) => {
    const station = o.station;
    if (station === null) return [];
    const species: KnownSpecies = o.species === "unknown" ? unknownSpeciesAs : o.species;
    return o.depths.flatMap((d) =>
      d.level === null || d.value === null
        ? []
        : [{ key: pointKey(station, d.depth), station, species, value: d.value, alert: d.level !== "none" }],
    );
  });
  const keys = [...new Set(values.map((v) => v.key))];
  return new Map(
    keys.map((key) => {
      const mine = values.filter((v) => v.key === key);
      const species = [...new Set(mine.map((v) => v.species))];
      const cells = new Map(species.map((s) => [s, Math.max(...mine.filter((v) => v.species === s).map((v) => v.value))]));
      return [key, { station: mine[0]?.station ?? "", cells, alert: mine.some((v) => v.alert) }];
    }),
  );
}

// 1つの地点・層の近さ。どちらかの日にある種ごとに log10(細胞数+1) の差を比べる（書かれていない種は 0）
function pointCloseness(a: Point, b: Point, scale: number): number {
  const species = [...new Set([...a.cells.keys(), ...b.cells.keys()])];
  return mean(species.map((s) => closeness(Math.log10((a.cells.get(s) ?? 0) + 1) - Math.log10((b.cells.get(s) ?? 0) + 1), scale)));
}

// 注意報以上の地点の重なり（両日とも無ければ 1）
function alertOverlap(alertA: ReadonlySet<string>, alertB: ReadonlySet<string>): { overlap: number; shared: number } {
  const union = new Set([...alertA, ...alertB]);
  const shared = [...alertA].filter((s) => alertB.has(s)).length;
  return { overlap: union.size === 0 ? 1 : shared / union.size, shared };
}

// 両日に共通する地点・層で比べる。共通する地点が minCommonStations か所より少なければ null（候補から外す）
export function compareBloom(base: BloomProfile, other: BloomProfile, settings: BloomSettings): PartResult | null {
  const pairs = [...base].flatMap(([key, a]) => {
    const b = other.get(key);
    return b ? [{ a, b }] : [];
  });
  const stations = new Set(pairs.map(({ a }) => a.station)).size;
  if (stations === 0 || stations < settings.minCommonStations) return null;
  const cells = mean(pairs.map(({ a, b }) => pointCloseness(a, b, settings.scales.log10Cells)));
  const alertStations = (pick: (p: { a: Point; b: Point }) => Point): Set<string> =>
    new Set(pairs.map(pick).filter((p) => p.alert).map((p) => p.station));
  const { overlap, shared } = alertOverlap(alertStations((p) => p.a), alertStations((p) => p.b));
  return {
    closeness: (1 - settings.bloomAlertShare) * cells + settings.bloomAlertShare * overlap,
    reasons: [`共通する地点 ${stations} か所`, ...(shared > 0 ? [`注意報以上の地点が ${shared} か所重なる`] : [])],
  };
}
```

- [ ] **Step 6: テストが通ることを確かめる**

Run: `npx vitest run tests/similar/bloom.test.ts && npm run typecheck`
Expected: PASS（7 件）、型エラーなし

- [ ] **Step 7: Commit**

```bash
git add tests/similar/bloom.test.ts tests/similar/fixtures.ts src/similar/closeness.ts src/similar/bloom.ts
git commit -m "feat: 赤潮の地点の並びの近さを計算する"
```

---

### Task 5: 風・潮・気温と水温の近さ

**Files:**
- Create: `src/similar/envParts.ts`
- Test: `tests/similar/envParts.test.ts`

環境データのテスト用の日 `envDay`（`tests/env/fixtures.ts`、計画②で作成）を使う。中身は小潮・潮位差 127cm・北東の風（u −2.01, v −1.61, 平均 2.8m/s）・気温 23℃・水温 25.07℃

- [ ] **Step 1: テストを書く（`tests/similar/envParts.test.ts`）**

```ts
import { describe, expect, it } from "vitest";
import { compareTemp, compareTide, compareWind, windFrom } from "../../src/similar/envParts";
import type { EnvDayFile } from "../../src/types";
import { envDay } from "../env/fixtures";

const scales = { log10Cells: 3, windMs: 5, tideRangeCm: 100, airTempC: 5, seaTempC: 3 };
const missing = { status: "missing" as const, message: "無い", data: null };
const ok = <T>(data: T) => ({ status: "ok" as const, message: null, data });

function withWind(date: string, u: number, v: number, meanSpeed = 3): EnvDayFile {
  return envDay(date, { wind: ok({ u, v, meanSpeed, hours: 24 }) });
}

describe("windFrom", () => {
  it("吹いていく向きの逆を 8 方位で返す", () => {
    expect(windFrom({ u: 0, v: -3 })).toBe("北"); // 南へ吹く = 北の風
    expect(windFrom({ u: 2, v: 2 })).toBe("南西");
    expect(windFrom({ u: -2.01, v: -1.61 })).toBe("北東");
    expect(windFrom({ u: -3, v: 0 })).toBe("東");
    expect(windFrom({ u: 1, v: -1.2 })).toBe("北西");
  });

  it("ベクトルが 0.5m/s 未満なら風向は定まらない（null）", () => {
    expect(windFrom({ u: 0.3, v: -0.3 })).toBeNull();
  });
});

describe("compareWind", () => {
  it("風ベクトルの差を 5m/s で割って近さにし、似た日の風を理由に書く", () => {
    const result = compareWind(withWind("2024-07-10", 0, -3), withWind("2021-07-10", 3, -3, 4.2), scales);
    expect(result).toEqual({ closeness: 0.4, reasons: ["北西の風 4.2m/s（風の差 3.0m/s）"] });
  });

  it("風向が定まらない日はそう書く。差が 5m/s 以上なら近さ 0", () => {
    const result = compareWind(withWind("2024-07-10", 0, -6), withWind("2021-07-10", 0.1, 0, 1.5), scales);
    expect(result).toEqual({ closeness: 0, reasons: ["風向の定まらない風 1.5m/s（風の差 6.0m/s）"] });
  });

  it("どちらかの風が無い・環境データが無ければ null", () => {
    expect(compareWind(envDay("2024-07-10", { wind: missing }), envDay("2021-07-10"), scales)).toBeNull();
    expect(compareWind(undefined, envDay("2021-07-10"), scales)).toBeNull();
  });
});

describe("compareTide", () => {
  const settings = { tideNameShare: 0.5, scales };
  const tide = (rangeCm: number | null) => ok({ hourlyCm: [], highs: [], lows: [], rangeCm });

  it("潮名が同じで潮位差が 20cm 違えば 0.5 + 0.5 × 0.8", () => {
    const result = compareTide(envDay("2024-07-10", { tide: tide(150) }), envDay("2021-07-10", { tide: tide(130) }), settings);
    expect(result).toEqual({ closeness: 0.9, reasons: ["同じ小潮", "潮位差の差 20cm"] });
  });

  it("潮名が違えば潮名の分は 0。理由に基準日の潮名も書く", () => {
    const base = envDay("2024-07-10", { moon: { age: 0.5, tideName: "spring" } });
    const result = compareTide(base, envDay("2021-07-10"), settings);
    expect(result).toEqual({ closeness: 0.5, reasons: ["小潮（基準日は大潮）", "潮位差の差 0cm"] });
  });

  it("潮位差が無い日は潮名だけで比べる", () => {
    expect(compareTide(envDay("2024-07-10", { tide: missing }), envDay("2021-07-10"), settings)).toEqual({ closeness: 1, reasons: ["同じ小潮"] });
    expect(compareTide(envDay("2024-07-10", { tide: tide(null) }), envDay("2021-07-10"), settings)?.closeness).toBe(1);
  });

  it("環境データが無ければ null", () => {
    expect(compareTide(envDay("2024-07-10"), undefined, settings)).toBeNull();
  });
});

describe("compareTemp", () => {
  const weather = (airTempMean: number | null) =>
    ok({ airTempMean, airTempMax: null, airTempMin: null, precipitationMm: null, sunshineHours: null });
  const sea = (celsius: number) => ok({ celsius, source: "open-meteo" as const });

  it("気温と水温の近さの平均。理由に両方の差を書く", () => {
    const result = compareTemp(
      envDay("2024-07-10", { weather: weather(28), seaTemp: sea(26) }),
      envDay("2021-07-10", { weather: weather(26.5), seaTemp: sea(25.4) }),
      scales,
    );
    expect(result?.closeness).toBeCloseTo((0.7 + 0.8) / 2, 10);
    expect(result?.reasons).toEqual(["気温の差 1.5℃", "水温の差 0.6℃"]);
  });

  it("片方しか比べられなければそれだけで、どちらも無ければ null", () => {
    const onlySea = compareTemp(envDay("2024-07-10", { weather: weather(null), seaTemp: sea(26) }), envDay("2021-07-10", { seaTemp: sea(26) }), scales);
    expect(onlySea).toEqual({ closeness: 1, reasons: ["水温の差 0.0℃"] });
    expect(compareTemp(envDay("2024-07-10", { weather: missing, seaTemp: missing }), envDay("2021-07-10"), scales)).toBeNull();
  });
});
```

- [ ] **Step 2: テストが失敗することを確かめる**

Run: `npx vitest run tests/similar/envParts.test.ts`
Expected: FAIL（`src/similar/envParts` が無い）

- [ ] **Step 3: 実装する（`src/similar/envParts.ts`）**

```ts
import type { SimilarityConfig } from "../config";
import type { EnvDayFile, EnvSection, TideName, WindDay } from "../types";
import { closeness, mean, type PartResult } from "./closeness";

type Scales = SimilarityConfig["scales"];

const DIRECTIONS = ["北", "北東", "東", "南東", "南", "南西", "西", "北西"] as const;
const DEGREES_PER_DIRECTION = 360 / DIRECTIONS.length;
// 日平均の風ベクトルがこれより小さい日は、風向が一日で変わって定まらない
const STEADY_WIND_MS = 0.5;
const TIDE_NAMES: Readonly<Record<TideName, string>> = { spring: "大潮", middle: "中潮", neap: "小潮", long: "長潮", young: "若潮" };

function okData<T>(section: EnvSection<T> | undefined): T | null {
  return section?.status === "ok" ? section.data : null;
}

// 風が吹いてくる向き（日平均の風ベクトルは吹いていく向きなので逆にする）
export function windFrom(wind: Pick<WindDay, "u" | "v">): string | null {
  if (Math.hypot(wind.u, wind.v) < STEADY_WIND_MS) return null;
  const degrees = (Math.atan2(-wind.u, -wind.v) * 180) / Math.PI;
  const index = Math.round((degrees + 360) / DEGREES_PER_DIRECTION) % DIRECTIONS.length;
  return DIRECTIONS[index] ?? null;
}

function windText(wind: WindDay): string {
  const from = windFrom(wind);
  return from === null ? `風向の定まらない風 ${wind.meanSpeed.toFixed(1)}m/s` : `${from}の風 ${wind.meanSpeed.toFixed(1)}m/s`;
}

// 日平均の風ベクトルの差。どちらかの日の風が無ければ null
export function compareWind(base: EnvDayFile | undefined, other: EnvDayFile | undefined, scales: Pick<Scales, "windMs">): PartResult | null {
  const a = okData(base?.wind);
  const b = okData(other?.wind);
  if (!a || !b) return null;
  const diff = Math.hypot(a.u - b.u, a.v - b.v);
  return { closeness: closeness(diff, scales.windMs), reasons: [`${windText(b)}（風の差 ${diff.toFixed(1)}m/s）`] };
}

// 潮名が同じか（tideNameShare の割合）と潮位差の差。潮位差が無ければ潮名だけで比べる。環境データが無ければ null
export function compareTide(
  base: EnvDayFile | undefined,
  other: EnvDayFile | undefined,
  settings: Pick<SimilarityConfig, "tideNameShare"> & { scales: Pick<Scales, "tideRangeCm"> },
): PartResult | null {
  if (!base || !other) return null;
  const isSameName = base.moon.tideName === other.moon.tideName;
  const nameCloseness = isSameName ? 1 : 0;
  const nameReason = isSameName
    ? `同じ${TIDE_NAMES[other.moon.tideName]}`
    : `${TIDE_NAMES[other.moon.tideName]}（基準日は${TIDE_NAMES[base.moon.tideName]}）`;
  const rangeA = okData(base.tide)?.rangeCm ?? null;
  const rangeB = okData(other.tide)?.rangeCm ?? null;
  if (rangeA === null || rangeB === null) return { closeness: nameCloseness, reasons: [nameReason] };
  const diff = Math.abs(rangeA - rangeB);
  return {
    closeness: settings.tideNameShare * nameCloseness + (1 - settings.tideNameShare) * closeness(diff, settings.scales.tideRangeCm),
    reasons: [nameReason, `潮位差の差 ${Math.round(diff)}cm`],
  };
}

// 日平均気温と水温（推定値）の差。比べられたものの平均。どちらも比べられなければ null
export function compareTemp(
  base: EnvDayFile | undefined,
  other: EnvDayFile | undefined,
  scales: Pick<Scales, "airTempC" | "seaTempC">,
): PartResult | null {
  const airA = okData(base?.weather)?.airTempMean ?? null;
  const airB = okData(other?.weather)?.airTempMean ?? null;
  const seaA = okData(base?.seaTemp)?.celsius ?? null;
  const seaB = okData(other?.seaTemp)?.celsius ?? null;
  const parts = [
    ...(airA === null || airB === null ? [] : [{ diff: Math.abs(airA - airB), scale: scales.airTempC, label: "気温" }]),
    ...(seaA === null || seaB === null ? [] : [{ diff: Math.abs(seaA - seaB), scale: scales.seaTempC, label: "水温" }]),
  ];
  if (parts.length === 0) return null;
  return {
    closeness: mean(parts.map((p) => closeness(p.diff, p.scale))),
    reasons: parts.map((p) => `${p.label}の差 ${p.diff.toFixed(1)}℃`),
  };
}
```

- [ ] **Step 4: テストが通ることを確かめる**

Run: `npx vitest run tests/similar/envParts.test.ts && npm run typecheck`
Expected: PASS（11 件）、型エラーなし

- [ ] **Step 5: Commit**

```bash
git add tests/similar/envParts.test.ts src/similar/envParts.ts
git commit -m "feat: 風・潮・気温と水温の近さと理由の文を作る"
```

---

### Task 6: 1 つの基準日の似た過去日

**Files:**
- Create: `src/similar/findSimilar.ts`
- Test: `tests/similar/findSimilar.test.ts`

テストの日は地点が 1 か所だけなので、設定の `minCommonStations` を 1 にしている

- [ ] **Step 1: テストを書く（`tests/similar/findSimilar.test.ts`）**

```ts
import { describe, expect, it } from "vitest";
import type { SimilarityConfig } from "../../src/config";
import { bloomProfile, type BloomProfile } from "../../src/similar/bloom";
import { findSimilar, weightedScore } from "../../src/similar/findSimilar";
import type { EnvDayFile } from "../../src/types";
import { envDay } from "../env/fixtures";
import { dayFile, obs } from "./fixtures";

const settings: SimilarityConfig = {
  weights: { bloom: 0.4, wind: 0.25, tide: 0.2, temp: 0.15 },
  threshold: 0.7,
  maxResults: 3,
  seasonWindowDays: 30,
  excludeNearDays: 7,
  followUpDays: 7,
  minCommonStations: 1, // テストの日は地点が1か所だけ
  scales: { log10Cells: 3, windMs: 5, tideRangeCm: 100, airTempC: 5, seaTempC: 3 },
  bloomAlertShare: 0.3,
  tideNameShare: 0.5,
};

// 白瀬 0m のシャットネラの細胞数だけを持つ日
function profile(date: string, cells: number, station = "白瀬"): BloomProfile {
  return bloomProfile(dayFile(date, [obs(station, "chattonella", [[0, cells, cells >= 5 ? "advisory" : "none"]])]), "chattonella");
}

function inputs(days: ReadonlyArray<[string, number]>, env: readonly EnvDayFile[] = days.map(([date]) => envDay(date))) {
  return {
    profiles: new Map(days.map(([date, cells]) => [date, profile(date, cells)])),
    env: new Map(env.map((e) => [e.date, e])),
  };
}

const part = (closeness: number) => ({ closeness, reasons: [] });

describe("weightedScore", () => {
  it("項目ごとの近さに重みを掛けて足す", () => {
    expect(weightedScore({ bloom: part(1), wind: part(0.5), tide: part(0), temp: part(1) }, settings.weights)).toBeCloseTo(0.4 + 0.125 + 0.15, 10);
  });

  it("比べられなかった項目は除いて、残りの重みで割り直す", () => {
    expect(weightedScore({ bloom: part(1), wind: null, tide: part(0.5), temp: null }, settings.weights)).toBeCloseTo((0.4 + 0.1) / 0.6, 10);
  });
});

describe("findSimilar", () => {
  it("全部同じなら近さ 1。項目ごとの近さ・理由・その後の観測日を返す", () => {
    const result = findSimilar("2024-07-10", inputs([["2021-07-10", 0], ["2021-07-12", 0], ["2024-07-10", 0]]), settings);
    expect(result).toEqual({
      date: "2024-07-10",
      candidateCount: 1,
      matches: [
        {
          date: "2021-07-10",
          score: 1,
          parts: { bloom: 1, wind: 1, tide: 1, temp: 1 },
          reasons: ["共通する地点 1 か所", "北東の風 2.8m/s（風の差 0.0m/s）", "同じ小潮", "潮位差の差 0cm", "気温の差 0.0℃", "水温の差 0.0℃"],
          followUps: ["2021-07-12"],
        },
      ],
    });
  });

  it("共通する地点が無い日は候補に数えない", () => {
    const data = inputs([["2021-07-10", 0], ["2021-07-12", 0], ["2024-07-10", 0]]);
    const profiles = new Map([...data.profiles, ["2021-07-10", profile("2021-07-10", 0, "宮ノ浦")]]);
    expect(findSimilar("2024-07-10", { ...data, profiles }, settings)).toEqual({ date: "2024-07-10", candidateCount: 0, matches: [] });
  });

  it("環境データが無い日は赤潮だけで比べ、parts を null にする", () => {
    const data = inputs([["2021-07-10", 0], ["2021-07-12", 0], ["2024-07-10", 0]], [envDay("2024-07-10")]);
    const [match] = findSimilar("2024-07-10", data, settings).matches;
    expect(match?.score).toBe(1);
    expect(match?.parts).toEqual({ bloom: 1, wind: null, tide: null, temp: null });
    expect(match?.reasons).toEqual(["共通する地点 1 か所"]);
  });

  it("しきい値ちょうどは残し、未満は出さない", () => {
    const windy = envDay("2021-07-01", { wind: { status: "ok", message: null, data: { u: 5, v: 5, meanSpeed: 7, hours: 24 } } });
    const data = inputs([["2021-07-01", 0], ["2021-07-03", 0], ["2024-07-10", 0]], [envDay("2024-07-10"), windy, envDay("2021-07-03")]);
    // 風の差 √50 ≈ 7.1m/s ≥ 5 → 風だけ近さ 0、ほかは 1 → 0.4 + 0.2 + 0.15 = 0.75
    expect(findSimilar("2024-07-10", data, { ...settings, threshold: 0.75 }).matches.map((m) => m.score)).toEqual([0.75]);
    expect(findSimilar("2024-07-10", data, { ...settings, threshold: 0.751 }).matches).toEqual([]);
  });

  it("近い順に最大 maxResults 件。同じ点数なら新しい日を先にする", () => {
    const days: Array<[string, number]> = [
      ["2021-07-01", 0],
      ["2021-07-02", 0],
      ["2022-07-01", 0],
      ["2022-07-02", 0],
      ["2023-07-01", 1], // 細胞数が少し違う → 1 より小さい
      ["2023-07-02", 0],
      ["2024-07-10", 0],
    ];
    const all = findSimilar("2024-07-10", inputs(days), settings);
    expect(all.candidateCount).toBe(3); // 07-02 の日はその後の観測が無い
    expect(all.matches.map((m) => m.date)).toEqual(["2022-07-01", "2021-07-01", "2023-07-01"]);
    expect(all.matches[2]?.score).toBeLessThan(1);
    const top2 = findSimilar("2024-07-10", inputs(days), { ...settings, maxResults: 2 });
    expect(top2.matches.map((m) => m.date)).toEqual(["2022-07-01", "2021-07-01"]);
    expect(top2.candidateCount).toBe(3);
  });
});
```

- [ ] **Step 2: テストが失敗することを確かめる**

Run: `npx vitest run tests/similar/findSimilar.test.ts`
Expected: FAIL（`src/similar/findSimilar` が無い）

- [ ] **Step 3: 実装する（`src/similar/findSimilar.ts`）**

```ts
import type { SimilarityConfig } from "../config";
import type { EnvDayFile, SimilarDayFile, SimilarMatch, SimilarPartName } from "../types";
import { compareBloom, type BloomProfile } from "./bloom";
import { candidatesFor } from "./candidates";
import type { PartResult } from "./closeness";
import { compareTemp, compareTide, compareWind } from "./envParts";

export interface SimilarInputs {
  profiles: ReadonlyMap<string, BloomProfile>; // 観測日 → 地点・層ごとの細胞数
  env: ReadonlyMap<string, EnvDayFile>; // 観測日 → 環境データ（無い日もある）
}

// bloom は必ず比べる（共通する地点が無い日は候補から外す）。環境データの項目は無いことがある
type ComparedParts = { bloom: PartResult } & Record<Exclude<SimilarPartName, "bloom">, PartResult | null>;

const PART_NAMES: readonly SimilarPartName[] = ["bloom", "wind", "tide", "temp"];
const SCORE_DIGITS = 1000; // 小数3桁

function round3(n: number): number {
  return Math.round(n * SCORE_DIGITS) / SCORE_DIGITS;
}

function roundPart(part: PartResult | null): number | null {
  return part === null ? null : round3(part.closeness);
}

// 比べられた項目の重みで割り直した合計。bloom の重みは 0 より大きく、bloom は必ずあるので分母は 0 にならない
export function weightedScore(parts: Readonly<Record<SimilarPartName, PartResult | null>>, weights: SimilarityConfig["weights"]): number {
  const used = PART_NAMES.flatMap((name) => {
    const part = parts[name];
    return part === null ? [] : [{ weight: weights[name], closeness: part.closeness }];
  });
  const total = used.reduce((sum, p) => sum + p.weight, 0);
  return used.reduce((sum, p) => sum + p.weight * p.closeness, 0) / total;
}

function compareDays(baseDate: string, date: string, inputs: SimilarInputs, settings: SimilarityConfig): ComparedParts | null {
  const base = inputs.profiles.get(baseDate);
  const other = inputs.profiles.get(date);
  const bloom = base && other ? compareBloom(base, other, settings) : null;
  if (bloom === null) return null;
  const envA = inputs.env.get(baseDate);
  const envB = inputs.env.get(date);
  return {
    bloom,
    wind: compareWind(envA, envB, settings.scales),
    tide: compareTide(envA, envB, settings),
    temp: compareTemp(envA, envB, settings.scales),
  };
}

// 基準日に似た過去日（設計書 7章）。候補を比べ、しきい値以上を近い順（同点は新しい日を先）に最大 maxResults 件
export function findSimilar(baseDate: string, inputs: SimilarInputs, settings: SimilarityConfig): SimilarDayFile {
  const dates = [...inputs.profiles.keys()].sort();
  const compared = candidatesFor(baseDate, dates, settings).flatMap((candidate): SimilarMatch[] => {
    const parts = compareDays(baseDate, candidate.date, inputs, settings);
    if (parts === null) return [];
    return [
      {
        date: candidate.date,
        score: round3(weightedScore(parts, settings.weights)),
        parts: {
          bloom: round3(parts.bloom.closeness),
          wind: roundPart(parts.wind),
          tide: roundPart(parts.tide),
          temp: roundPart(parts.temp),
        },
        reasons: PART_NAMES.flatMap((name) => parts[name]?.reasons ?? []),
        followUps: candidate.followUps,
      },
    ];
  });
  const matches = compared
    .filter((m) => m.score >= settings.threshold)
    .toSorted((a, b) => b.score - a.score || b.date.localeCompare(a.date))
    .slice(0, settings.maxResults);
  return { date: baseDate, candidateCount: compared.length, matches };
}
```

- [ ] **Step 4: テストが通ることを確かめる**

Run: `npx vitest run tests/similar/findSimilar.test.ts && npm run typecheck`
Expected: PASS（7 件）、型エラーなし

- [ ] **Step 5: Commit**

```bash
git add tests/similar/findSimilar.test.ts src/similar/findSimilar.ts
git commit -m "feat: 重みを割り直して似た過去日を近い順に選ぶ"
```

---

### Task 7: 観測日の読み込みと data/similar の書き直し

**Files:**
- Create: `src/similar/files.ts`
- Test: `tests/similar/files.test.ts`

- [ ] **Step 1: テストを書く（`tests/similar/files.test.ts`）**

```ts
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readObservationDays, similarDir, writeSimilarDays } from "../../src/similar/files";
import { dayFile, obs } from "./fixtures";

let dir = "";

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "red-tide-similar-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const empty = (date: string) => ({ date, candidateCount: 0, matches: [] });

describe("readObservationDays", () => {
  it("日ごとのファイルを日付で読む。フォルダが無ければ空、日付名でないファイルは無視する", async () => {
    expect((await readObservationDays(join(dir, "none"))).size).toBe(0);
    const day = dayFile("2024-07-10", [obs("白瀬", "chattonella", [[0, 3, "none"]])]);
    await writeFile(join(dir, "2024-07-10.json"), JSON.stringify(day));
    await writeFile(join(dir, "memo.txt"), "x");
    expect([...(await readObservationDays(dir))]).toEqual([["2024-07-10", day]]);
  });

  it("壊れたファイル・形の違うファイルはファイル名付きで失敗させる", async () => {
    await writeFile(join(dir, "2024-07-10.json"), "{");
    await expect(readObservationDays(dir)).rejects.toThrow("2024-07-10.json を読めない");
    await writeFile(join(dir, "2024-07-10.json"), JSON.stringify({ date: "2024-07-10", observations: [{ station: "白瀬" }] }));
    await expect(readObservationDays(dir)).rejects.toThrow("2024-07-10.json を読めない");
  });

  it("中の日付がファイル名と違うファイルは失敗させる", async () => {
    await writeFile(join(dir, "2024-07-10.json"), JSON.stringify(dayFile("2024-07-11", [])));
    await expect(readObservationDays(dir)).rejects.toThrow("2024-07-10.json の日付がファイル名と合わない");
  });
});

describe("writeSimilarDays", () => {
  it("日ごとに書き、観測日から消えた日のファイルを消す。日付名でないファイルは残す", async () => {
    const out = similarDir(dir);
    await mkdir(out, { recursive: true });
    await writeFile(join(out, "2021-07-01.json"), "{}");
    await writeFile(join(out, "README.md"), "x");
    await writeSimilarDays(out, [empty("2024-07-10")]);
    expect((await readdir(out)).sort()).toEqual(["2024-07-10.json", "README.md"]);
    expect(await readFile(join(out, "2024-07-10.json"), "utf8")).toBe(`${JSON.stringify(empty("2024-07-10"), null, 2)}\n`);
  });

  it("日付の形が正しくなければ何も書かない", async () => {
    await expect(writeSimilarDays(similarDir(dir), [empty("../x")])).rejects.toThrow("日付の形が正しくない");
    await expect(readdir(similarDir(dir))).rejects.toThrow();
  });
});
```

- [ ] **Step 2: テストが失敗することを確かめる**

Run: `npx vitest run tests/similar/files.test.ts`
Expected: FAIL（`src/similar/files` が無い）

- [ ] **Step 3: 実装する（`src/similar/files.ts`）**

```ts
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { SimilarDayFile } from "../types";
import type { ObservedDay } from "./bloom";

const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.json$/;

// 似た過去日に使う項目だけを調べる（他の項目は data/observations を作った取り込み処理が保証する）
const dayFileSchema = z.looseObject({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  observations: z.array(
    z.looseObject({
      station: z.string().nullable(),
      species: z.enum(["chattonella", "karenia", "cochlodinium", "unknown"]),
      depths: z.array(
        z.looseObject({
          depth: z.union([z.number(), z.literal("bottom")]),
          value: z.number().nullable(),
          level: z.enum(["none", "advisory", "warning"]).nullable(),
        }),
      ),
    }),
  ),
});

export function similarDir(dataDir: string): string {
  return join(dataDir, "similar");
}

async function listNames(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function readDay(path: string, date: string): Promise<ObservedDay> {
  let day: ObservedDay;
  try {
    day = dayFileSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch (error: unknown) {
    throw new Error(`${path} を読めない: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  if (day.date !== date) throw new Error(`${path} の日付がファイル名と合わない: ${day.date}`);
  return day;
}

// data/observations の日ごとのファイル（日付 → 中身）。壊れたファイルは名前を付けて失敗させる
export async function readObservationDays(observationsDir: string): Promise<ReadonlyMap<string, ObservedDay>> {
  const names = (await listNames(observationsDir)).filter((name) => DAY_FILE.test(name)).sort();
  const days = await Promise.all(names.map((name) => readDay(join(observationsDir, name), name.slice(0, -".json".length))));
  return new Map(days.map((day) => [day.date, day]));
}

// 全日を書き直す。先に新しいファイルを書き、そのあと観測日から消えた日のファイルを削除する
export async function writeSimilarDays(dir: string, days: readonly SimilarDayFile[]): Promise<void> {
  const invalid = days.find((d) => !DAY_FILE.test(`${d.date}.json`));
  if (invalid) throw new Error(`日付の形が正しくない: ${invalid.date}`);
  await mkdir(dir, { recursive: true });
  await Promise.all(days.map((d) => writeFile(join(dir, `${d.date}.json`), `${JSON.stringify(d, null, 2)}\n`, "utf8")));
  const keep = new Set(days.map((d) => `${d.date}.json`));
  const stale = (await listNames(dir)).filter((name) => DAY_FILE.test(name) && !keep.has(name));
  await Promise.all(stale.map((name) => rm(join(dir, name))));
}
```

- [ ] **Step 4: テストが通ることを確かめる**

Run: `npx vitest run tests/similar/files.test.ts && npm run typecheck`
Expected: PASS（5 件）、型エラーなし

- [ ] **Step 5: Commit**

```bash
git add tests/similar/files.test.ts src/similar/files.ts
git commit -m "feat: 観測日を読み、似た過去日のファイルを書き直す"
```

---

### Task 8: 全観測日を計算して保存する（npm run similar）

**Files:**
- Create: `src/similar/run.ts`、`src/similar/cli.ts`
- Modify: `package.json`、`vitest.config.ts`
- Test: `tests/similar/run.test.ts`

- [ ] **Step 1: テストを書く（`tests/similar/run.test.ts`）**

```ts
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadSimilarityConfig, loadThresholds } from "../../src/config";
import { envDir, writeEnvDay } from "../../src/env/files";
import { dataPaths } from "../../src/ingest/files";
import { similarDir } from "../../src/similar/files";
import { runSimilar } from "../../src/similar/run";
import type { SimilarDayFile } from "../../src/types";
import { envDay } from "../env/fixtures";
import { dayFile, obs } from "./fixtures";

let dataDir = "";

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "red-tide-similar-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

async function addDays(dates: readonly string[]): Promise<void> {
  const dir = dataPaths(dataDir).observationsDir;
  await mkdir(dir, { recursive: true });
  await Promise.all(
    dates.map((date) => writeFile(join(dir, `${date}.json`), JSON.stringify(dayFile(date, [obs("白瀬", "unknown", [[0, 8, "advisory"]])])))),
  );
}

async function readSimilar(date: string): Promise<SimilarDayFile> {
  return JSON.parse(await readFile(join(similarDir(dataDir), `${date}.json`), "utf8")) as SimilarDayFile;
}

describe("runSimilar", () => {
  it("全観測日の似た過去日を保存し、件数をログに出す", async () => {
    await addDays(["2021-07-10", "2021-07-12", "2024-07-10"]);
    await writeEnvDay(envDir(dataDir), envDay("2024-07-10"));
    await writeEnvDay(envDir(dataDir), envDay("2021-07-10"));
    const log = vi.fn();
    const similarity = { ...(await loadSimilarityConfig("config/similarity.json")), minCommonStations: 1 }; // テストの日は地点が1か所だけ
    const result = await runSimilar({ dataDir, thresholds: await loadThresholds("config/thresholds.json"), similarity, log });

    expect(result).toEqual({ days: 3, daysWithMatches: 1 });
    expect(log).toHaveBeenCalledWith("観測日 3 日、似た過去日が見つかった日 1 日");
    expect((await readdir(similarDir(dataDir))).sort()).toEqual(["2021-07-10.json", "2021-07-12.json", "2024-07-10.json"]);
    expect(await readSimilar("2021-07-10")).toEqual({ date: "2021-07-10", candidateCount: 0, matches: [] });
    const latest = await readSimilar("2024-07-10");
    expect(latest.matches.map((m) => [m.date, m.score, m.followUps])).toEqual([["2021-07-10", 1, ["2021-07-12"]]]);
    expect(latest.matches[0]?.reasons.slice(0, 2)).toEqual(["共通する地点 1 か所", "注意報以上の地点が 1 か所重なる"]);
  });

  it("観測日が無ければ空のフォルダを作るだけ", async () => {
    const result = await runSimilar({
      dataDir,
      thresholds: await loadThresholds("config/thresholds.json"),
      similarity: await loadSimilarityConfig("config/similarity.json"),
      log: () => undefined,
    });
    expect(result).toEqual({ days: 0, daysWithMatches: 0 });
    expect(await readdir(similarDir(dataDir))).toEqual([]);
  });
});
```

- [ ] **Step 2: テストが失敗することを確かめる**

Run: `npx vitest run tests/similar/run.test.ts`
Expected: FAIL（`src/similar/run` が無い）

- [ ] **Step 3: 実装する（`src/similar/run.ts`）**

```ts
import type { SimilarityConfig, Thresholds } from "../config";
import { envDir, readEnvDays } from "../env/files";
import { dataPaths } from "../ingest/files";
import { bloomProfile } from "./bloom";
import { similarDir, readObservationDays, writeSimilarDays } from "./files";
import { findSimilar } from "./findSimilar";

export interface SimilarDeps {
  dataDir: string;
  thresholds: Thresholds;
  similarity: SimilarityConfig;
  log: (message: string) => void;
}

export interface SimilarResult {
  days: number; // 計算した観測日の数
  daysWithMatches: number; // 似た過去日が1件以上見つかった日の数
}

// 全観測日について似た過去日を計算し、data/similar/YYYY-MM-DD.json に保存する（重みを変えたときも全日を計算し直す）
export async function runSimilar(deps: SimilarDeps): Promise<SimilarResult> {
  const observationDays = await readObservationDays(dataPaths(deps.dataDir).observationsDir);
  const env = await readEnvDays(envDir(deps.dataDir));
  const profiles = new Map([...observationDays].map(([date, day]) => [date, bloomProfile(day, deps.thresholds.unknownSpeciesAs)]));
  const results = [...profiles.keys()].sort().map((date) => findSimilar(date, { profiles, env }, deps.similarity));
  await writeSimilarDays(similarDir(deps.dataDir), results);
  const daysWithMatches = results.filter((r) => r.matches.length > 0).length;
  deps.log(`観測日 ${results.length} 日、似た過去日が見つかった日 ${daysWithMatches} 日`);
  return { days: results.length, daysWithMatches };
}
```

- [ ] **Step 4: 入口を作る（`src/similar/cli.ts`）**

```ts
import { join } from "node:path";
import { loadSimilarityConfig, loadThresholds } from "../config";
import { runSimilar } from "./run";

const log = (message: string): void => {
  process.stdout.write(`${message}\n`);
};

try {
  const root = process.cwd();
  await runSimilar({
    dataDir: join(root, "data"),
    thresholds: await loadThresholds(join(root, "config", "thresholds.json")),
    similarity: await loadSimilarityConfig(join(root, "config", "similarity.json")),
    log,
  });
} catch (error: unknown) {
  process.stderr.write(`似た過去日の計算に失敗: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
}
```

- [ ] **Step 5: スクリプトとカバレッジの対象外を足す**

`package.json` の `"env"` の行の後に:

```json
    "similar": "tsx src/similar/cli.ts",
```

`vitest.config.ts` の `exclude` を:

```ts
      exclude: ["src/ingest/cli.ts", "src/env/cli.ts", "src/similar/cli.ts"],
```

- [ ] **Step 6: テストとカバレッジを確かめる**

Run: `npm run test:coverage && npm run typecheck`
Expected: 全件 PASS（369 件）、カバレッジのしきい値 80% を満たす（`src/similar` は行 99% 前後）、型エラーなし

- [ ] **Step 7: Commit**

```bash
git add src/similar/run.ts src/similar/cli.ts tests/similar/run.test.ts package.json vitest.config.ts
git commit -m "feat: npm run similar で全観測日の似た過去日を保存する"
```

---

### Task 9: GitHub Actions に追加する

**Files:**
- Modify: `.github/workflows/ingest.yml`

- [ ] **Step 1: 環境データ取得の段の後に追加する**

```yaml
      - name: 似た過去日の計算
        id: similar
        continue-on-error: true # 計算に失敗しても赤潮データ・環境データは commit する
        run: npm run similar
```

- [ ] **Step 2: commit のメッセージと失敗の通知を変える**

```yaml
            git commit -m "data: ブログ取り込み・環境データ・似た過去日 $(TZ=Asia/Tokyo date +%F)"
```

```yaml
        if: always() && (steps.ingest.outcome == 'failure' || steps.env.outcome == 'failure' || steps.similar.outcome == 'failure')
```

- [ ] **Step 3: 差分を確かめる**

Run: `git diff .github/workflows/ingest.yml`
Expected: 上の 3 か所だけ（段の追加 4 行、commit メッセージ、通知の条件）

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/ingest.yml
git commit -m "ci: 毎日の取り込みで似た過去日も計算する"
```

---

### Task 10: 初回計算

**Files:**
- Create: `data/similar/*.json`（196 日分）

- [ ] **Step 1: 計算する**

Run: `npm run similar`
Expected: `観測日 196 日、似た過去日が見つかった日 87 日`（1 秒ほど）

- [ ] **Step 2: 中身を確かめる**

Run:

```bash
node -e '
const fs = require("fs");
const days = fs.readdirSync("data/similar").map((f) => JSON.parse(fs.readFileSync(`data/similar/${f}`, "utf8")));
const count = {};
days.forEach((d) => { count[d.matches.length] = (count[d.matches.length] ?? 0) + 1; });
console.log("件数ごとの日数", JSON.stringify(count));
const bad = days.flatMap((d) => d.matches.filter((m) => m.date.slice(0, 4) === d.date.slice(0, 4) || m.score < 0.7 || Number(m.reasons[0].split(" ")[1]) < 20));
console.log("条件に合わない似た日", bad.length);
console.log(JSON.stringify(days.find((d) => d.date === "2024-07-10").matches[0]));
'
```

Expected:
- `件数ごとの日数 {"0":109,"1":17,"2":8,"3":62}`
- `条件に合わない似た日 0`
- 2024-07-10 の 1 件目が `{"date":"2023-07-09","score":0.883,...,"reasons":["共通する地点 31 か所","南西の風 4.4m/s（風の差 0.7m/s）","同じ中潮","潮位差の差 15cm","気温の差 1.2℃","水温の差 1.4℃"],"followUps":["2023-07-10","2023-07-11","2023-07-12","2023-07-13","2023-07-15"]}`

数が違う場合は、`data/observations/`・`data/env/` が計画作成時（196 日）から変わっていないかを先に確かめる

- [ ] **Step 3: 2 回目の実行で差分が出ないことを確かめる**

Run: `cat data/similar/*.json | shasum && npm run similar > /dev/null && cat data/similar/*.json | shasum`
Expected: 2 つの値が同じ（日時を入れていないので、同じデータからは同じファイルになる）

- [ ] **Step 4: 回帰がないことを確かめる**

Run: `npm test && npm run corpus:check`
Expected: どちらも成功

- [ ] **Step 5: Commit**

```bash
git add data/similar
git commit -m "data: 196 観測日の似た過去日を初めて計算する"
```

---

## 申し送り（この計画の後）

- **試作への反映（次の作業）**: `prototype/` の試作に、196 日の観測（表示に要る項目だけに絞る。`data/observations` は 8MB あり、元の行の文字などを含む）・環境データ・似た過去日を入れ、VPS（akashio.hs-fishery.co.jp）と Artifact を更新して、クライアント様に重み・しきい値・下限を見ていただく
- **画面（計画③）**: 「過去の似た例（参考）」と明記する。`reasons` は「・」でつなげて出す。`parts` が null の項目は「比べられなかった（データなし）」と添える。`followUps` の日を日付送りで地図に出す。2021 年の日は前の年が無いので、似た過去日は必ず「ありません」になる
- **調整**: `config/similarity.json` を変えたら `npm run similar` で全日を計算し直して commit する。下限 20 か所では、地点の少ない日（1 日の地点数の中央値は 39 か所、20 か所未満は 35 日）は似た過去日が出ない
