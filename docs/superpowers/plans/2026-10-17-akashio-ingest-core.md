# 赤潮アプリ 計画①：取り込み中核 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 東町赤潮調査情報ブログの記事を取得・保存・解析・判定し、`data/observations/YYYY-MM-DD.json` と `data/index.json` を毎日自動で作る。

**Architecture:** 記事 HTML を `data/raw/` に保存し、毎回すべての raw を解析し直して日別ファイルと索引を作り直す（冪等）。解析（`src/parse/`）と判定（`src/judge/`）はネットワークに依存しない純粋関数にし、取得・ファイル入出力（`src/ingest/`）と分ける。GitHub Actions が毎日 19:00 JST に実行し、データを commit する。

**Tech Stack:** Node 24 / TypeScript 5.9 / tsx / vitest 5（+ coverage-v8）/ entities（HTML 実体参照）/ zod 4（設定ファイルの検証）

- 設計書: [../specs/2026-10-15-akashio-app-design.md](../specs/2026-10-15-akashio-app-design.md)（2〜4章・8〜10章が対象）
- 調査メモ: [../../research/2026-10-14-data-sources.md](../../research/2026-10-14-data-sources.md)

---

## この計画の範囲

| 含む | 含まない（別の計画） |
|---|---|
| 記事の取得・保存、本文の解析、注意報/警報の判定、日別 JSON・索引、全記事の回帰チェック、Actions（毎日実行・CI）、過去全記事の初回取り込み | 環境データ（計画②）、似た過去日の検索 `findSimilar`（計画②の後）、前回観測との比較の矢印の自動計算・PWA 画面（計画③）、Cloudflare Pages / Access（計画④） |

## 現在の状態（2026-10-17 計画作成時）

計画を書く途中で、パーサの規則が実記事で成り立つかを確かめるため、**Task 1〜3 のコードとテストは red_tide に作成済み・未コミット**。
`npx vitest run --coverage` で 100 件パス、`npx tsc --noEmit` も通っている。Task 1〜3 は「確認してコミットする」だけでよい。
Task 4 以降は未着手で、TDD（テストを先に書いて失敗を確認 → 実装 → パス → コミット）で進める。

## 設計書からの変更点（Task 13 で設計書に反映する）

- `category` に `unknown` を追加（区分の見出しが無い記事。例: 2022/07/06 の定期調査）
- 観測レコードに `depthsAssumed`（深さの宣言が無く値の数から推定した）と `reviewReason`（要確認の理由）を追加
- 判定するのは 0/2/5/10m だけ（2026-10-17 クライアント様回答。設計書 2章は反映済み）。判定する層は `config/thresholds.json` の `judgedDepths`
- `config/stations.json` は当面 `replacements`（地点名の文字の置き換え表。例: `幤`→`幣`）だけを使う。座標は計画③で追加

## ファイル構成

```
package.json / tsconfig.json / vitest.config.ts / .gitignore
config/thresholds.json        しきい値（2章）
config/stations.json          地点名の置き換え表（座標は計画③）
src/types.ts                  JSON の形（画面と共有）
src/config.ts                 設定ファイルの読み込みと検証（zod）
src/parse/normalize.ts        1行の正規化（NFKC・ダッシュ・波線・空白）、地点名の正規化
src/parse/extractBody.ts      記事 HTML → 日付・タイトル・本文の行
src/parse/values.ts           値の括弧の中身・深さの割り当て・追加層・深さの統合
src/parse/declarations.ts     深さ・種・区分の宣言
src/parse/lines.ts            時刻行・続きの行・データ行・文章形式
src/parse/parseEntry.ts       記事1件 → 観測レコード（状態を持ち越しながら1行ずつ）
src/judge/judge.ts            層ごと・レコードごとのレベル判定
src/ingest/build.ts           日別ファイル・索引の組み立て、異常な記事の検知（純粋関数）
src/ingest/blog.ts            RSS・記事の取得、取得対象の決定
src/ingest/files.ts           data/ の読み書き
src/ingest/run.ts             取り込みの流れ（依存を注入してテスト可能にする）
src/ingest/cli.ts             npm run ingest の入口（カバレッジ対象外）
src/ingest/corpus.ts          全記事の集計と基準との比較
scripts/corpus-report.ts      npm run corpus:report / corpus:check の入口
scripts/rebuild.ts            npm run rebuild の入口（保存済みの記事だけから日別ファイルと索引を作り直す。取得しない）
reports/corpus-baseline.json  全記事の回帰チェックの基準
data/raw/entry-NNN.html       記事の元 HTML
data/observations/*.json      日別の観測
data/index.json               索引
tests/fixtures/               実記事 10 件（7,30,40,100,150,200,246,264,280,281）と RSS
.github/workflows/ci.yml      push 時の型チェック・テスト・回帰チェック
.github/workflows/ingest.yml  毎日 19:00 JST の取り込み
```

---

## Task 1: プロジェクトの土台（作成済み → 確認してコミット）

**Files（作成済み）:**
- `package.json`（scripts: test / test:coverage / typecheck / ingest / rebuild / corpus:report / corpus:check、type: module）
- `package-lock.json`、`tsconfig.json`（strict・noUncheckedIndexedAccess・Bundler 解決・noEmit）
- `vitest.config.ts`（`tests/**/*.test.ts`、カバレッジ 80% のしきい値、`src/ingest/cli.ts` を除外）
- `.gitignore`（node_modules / coverage / .DS_Store）
- `config/thresholds.json`、`config/stations.json`、`src/types.ts`
- `tests/helpers.ts`（`loadFixture(name)`）、`tests/fixtures/entry-*.html`・`rss.xml`

`config/thresholds.json`:

```json
{
  "unit": "cells/mL",
  "species": {
    "chattonella": { "advisory": 5, "warning": 10 },
    "karenia": { "advisory": 100, "warning": 1000 },
    "cochlodinium": { "advisory": 10, "warning": 300 }
  },
  "unknownSpeciesAs": "chattonella",
  "judgedDepths": [0, 2, 5, 10]
}
```

`config/stations.json`:

```json
{
  "replacements": [["幤", "幣"]],
  "stations": []
}
```

- [ ] **Step 1: 依存が入っていて型チェックが通ることを確認**

Run: `npm ci && npm run typecheck`
Expected: エラーなしで終了

- [ ] **Step 2: コミット**

```bash
git add package.json package-lock.json tsconfig.json vitest.config.ts .gitignore config src/types.ts tests/helpers.ts tests/fixtures
git commit -m "chore: 取り込み中核のプロジェクト土台と実記事フィクスチャを追加"
```

## Task 2: 正規化・本文抽出・値・宣言・行の判定（作成済み → 確認してコミット）

**Files（作成済み）:**
- `src/parse/normalize.ts` / `tests/parse/normalize.test.ts`
- `src/parse/extractBody.ts` / `tests/parse/extractBody.test.ts`
- `src/parse/values.ts` / `tests/parse/values.test.ts`
- `src/parse/declarations.ts` / `tests/parse/declarations.test.ts`
- `src/parse/lines.ts` / `tests/parse/lines.test.ts`

実装した規則（パーサを直すときはこの表とテストを一緒に直す）:

| 部品 | 規則 |
|---|---|
| 正規化 | 行ごとに NFKC → `‐ ‑ ‒ – — ― −` を `-` → `〜 ∼` を `~` → 空白の連続を1つ → 前後の空白を削る。地点名は空白をすべて除き、`stations.json` の置き換え表を適用 |
| 本文抽出 | `<p class="entry_date">` の日付 → 直後の `<h2>` がタイトル → `</h2>` から `<div class="fc2_footer"` の手前が本文。`<br>` `<div>` `<p>` で改行、タグ除去、実体参照デコード、空行を捨てる |
| 値 | 区切りは `,` `・` `、`（無くてピリオドが2つ以上ならピリオド）。空・`-` は欠測、`a~b` は上限、`Xm-V`・`濃Xm-V` は深さ指定、`B-V`・`Bottom-V`・`底-V` は底層、それ以外は読めない値（要確認）。末尾の空要素は捨てる。全部が深さ指定ならその深さ。位置指定の値の後ろに深さ指定だけが続く（`15,10,13,3,15m-7`）なら後ろは同じレコードの追加層。それ以外の順の混在（`2m-2,2,3`・`1,4,12,8m-3,11`）は要確認 |
| 深さの割り当て | 宣言があれば数が一致すること。宣言より少なく、値の数の標準の深さ（3 個 → 0,5,10m、4 個 → 0,2,5,10m、5 個 → 0,2,5,10,15m）が宣言の先頭と一致すればその標準の深さ（`depthsAssumed: true`）、それ以外の不一致は要確認。宣言が無ければ標準の深さ（`depthsAssumed: true`）、標準の無い数は要確認 |
| 深さの統合 | 浅い順、底層は最後。同じ深さが重なったら大きい値（安全側） |
| 深さの宣言 | `0` から始まり `,` `・` `、` で区切った浅い順の数の並びで、`m` を含み、直後に `-` が続かないもの。文章（`。` を含む・60 文字超）は除く |
| 種の宣言 | `シャッ?トッ?ネラ` / `カレニア(ミキモトイ)?`・`ミキモトイ` / `コクロデ[ィイ]ニウム`（括弧の直後なら略記 `コクロ` も）を含む文章でない行。種名の直前の括弧 `(` `<` `[` `〔` `〈` を記録し、2種以上のときの対応表にする |
| 区分の見出し | 行頭が `【沖合】` `沖合調査` `船上検鏡` → offshore、`【漁業者検鏡】` `漁業者自主検鏡` `漁業者検鏡` → fisher。文章は除く |
| 時刻行 | `^H:MM(~H:MM)?(※…)?$` |
| 続きの行 | 行全体が `Xm - V` の並び（`20m - 2`）→ 直前のレコードの深さに足す |
| データ行 | `[矢印][時刻] 地点名 値の括弧 [続く括弧…] [追加層]`。括弧は `(` `<` `[` `〔` `〈`。値の括弧＝中身が数字・区切り・`-` `~` `.` `m` `B` `濃` `底` だけで、数字か `-` を含むもの（または空）。`(薄)` のような括弧は地点名の一部。括弧が無く `地点名 Xm-V…` だけの行も読む |
| 文章形式 | `地点名 N細胞/ml` → 要確認（深さが分からないため） |

- [ ] **Step 1: テストが通ることを確認**

Run: `npx vitest run tests/parse/normalize.test.ts tests/parse/extractBody.test.ts tests/parse/values.test.ts tests/parse/declarations.test.ts tests/parse/lines.test.ts`
Expected: 5 files passed

- [ ] **Step 2: コミット**

```bash
git add src/parse/normalize.ts src/parse/extractBody.ts src/parse/values.ts src/parse/declarations.ts src/parse/lines.ts tests/parse/normalize.test.ts tests/parse/extractBody.test.ts tests/parse/values.test.ts tests/parse/declarations.test.ts tests/parse/lines.test.ts
git commit -m "feat: 記事の行の正規化と値・宣言・行の判定を追加"
```

## Task 3: 記事1件の解析 parseEntry（作成済み → 確認してコミット）

**Files（作成済み）:**
- `src/parse/parseEntry.ts` / `tests/parse/parseEntry.test.ts`

規則:
- 上から1行ずつ、①宣言（深さ・種・区分）②時刻行 ③続きの行 ④データ行・文章形式 の順に判定し、どれでもなければ無視する
- 種と深さは再宣言されるまで持ち越す（区分の見出しが変わってもリセットしない）。時刻も次の時刻行まで持ち越し、データ行の先頭の時刻はその行だけに使う
- コメント＝最初の構造行（宣言・時刻・データ）より前の行
- 種: 宣言なし → `unknown`、1種 → その種、2種以上 → 値の括弧の形で決める（決められなければ要確認）
- 追加層は最初の値の括弧のレコードに付ける。`[]` はレコードを作らない

フィクスチャの期待件数（目で数えたもの）:

| 記事 | 日付 | ok | 要確認 | 特徴 |
|---|---|---|---|---|
| 7 | 2021-07-16 | 80 | 0 | `・` 区切り、6層、宣言を区分の前に持ち越し、`幤串` |
| 30 | 2022-07-06 | 0 | 6 | 文章形式 |
| 40 | 2022-08-06 | 76 | 3 | 半角カナ、`(薄)` `(濃)`、値の数の不一致、`380.450` |
| 100 | 2023-06-29 | 47 | 4 | 3種・8層＋底層、1行に2種、深さ指定と混在、5個の値を8層の先頭5層とみなす |
| 150 | 2023-08-19 | 0 | 0 | まとめ記事 |
| 155 | 2023-08-22 | 39 | 0 | 5層の宣言の下に4個の値（0,2,5,10m とみなす） |
| 188 | 2024-06-20 | 123 | 3 | `(シャトネラ)〔コクロ〕〈カレニア〉`、宣言なしの3個の値（0,5,10m） |
| 216 | 2024-07-11 | 38 | 0 | 宣言なしの3個の値（0,5,10m とみなす） |
| 200 | 2024-06-29 | 65 | 0 | 0,2,5,10,15 と 0,5,10、追加層 `0.5m－1500` |
| 246 | 2024-08-05 | 60 | 1 | `[]`、括弧なしの深さ値、`2400.75` |
| 264 | 2025-09-08 | 69 | 0 | 種なし、続きの行、丸数字、全角コロン |
| 280 | 2026-06-21 | 36 | 4 | `シャトネラ(0m,2m,5m,10m)`、U+2010、`-3` |
| 281 | 2026-06-22 | 47 | 0 | 宣言なし（深さを推定）、追加層 |

- [ ] **Step 1: テストとカバレッジを確認**

Run: `npx vitest run --coverage`
Expected: 6 files / 100 tests passed、カバレッジのしきい値エラーなし

- [ ] **Step 2: コミット**

```bash
git add src/parse/parseEntry.ts tests/parse/parseEntry.test.ts
git commit -m "feat: 記事1件を観測レコードに変換する parseEntry を追加"
```

---

## Task 4: 設定ファイルの読み込み（src/config.ts）

**Files:**
- Create: `src/config.ts`
- Test: `tests/config.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/config.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { loadStationsConfig, loadThresholds, parseStationsConfig, parseThresholds } from "../src/config";

const valid = {
  unit: "cells/mL",
  species: {
    chattonella: { advisory: 5, warning: 10 },
    karenia: { advisory: 100, warning: 1000 },
    cochlodinium: { advisory: 10, warning: 300 },
  },
  unknownSpeciesAs: "chattonella",
  judgedDepths: [0, 2, 5, 10],
};

describe("parseThresholds", () => {
  it("正しい設定を受け付ける", () => {
    expect(parseThresholds(valid)).toEqual(valid);
  });

  it("注意報が警報より大きい設定を拒否する", () => {
    const broken = { ...valid, species: { ...valid.species, karenia: { advisory: 2000, warning: 1000 } } };

    expect(() => parseThresholds(broken)).toThrow("advisory は warning 以下にする");
  });

  it("判定する層が空の設定を拒否する", () => {
    expect(() => parseThresholds({ ...valid, judgedDepths: [] })).toThrow();
  });

  it("種が欠けた設定を拒否する", () => {
    const { cochlodinium: _omit, ...species } = valid.species;

    expect(() => parseThresholds({ ...valid, species })).toThrow();
  });
});

describe("parseStationsConfig", () => {
  it("置き換え表を受け付ける", () => {
    expect(parseStationsConfig({ replacements: [["幤", "幣"]], stations: [] }).replacements).toEqual([["幤", "幣"]]);
  });

  it("置き換え元が空文字なら拒否する", () => {
    expect(() => parseStationsConfig({ replacements: [["", "幣"]], stations: [] })).toThrow();
  });
});

describe("ファイルからの読み込み", () => {
  it("リポジトリの config を読める", async () => {
    await expect(loadThresholds("config/thresholds.json")).resolves.toMatchObject({
      unknownSpeciesAs: "chattonella",
      judgedDepths: [0, 2, 5, 10],
    });
    await expect(loadStationsConfig("config/stations.json")).resolves.toMatchObject({ replacements: [["幤", "幣"]] });
  });

  it("ファイルが無ければパスを含むエラー", async () => {
    await expect(loadThresholds("config/none.json")).rejects.toThrow("config/none.json を読めない");
  });
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npx vitest run tests/config.test.ts`
Expected: FAIL（`Failed to resolve import "../src/config"`）

- [ ] **Step 3: 実装**

`src/config.ts`:

```ts
import { readFile } from "node:fs/promises";
import { z } from "zod";

const levelPairSchema = z
  .object({ advisory: z.number().positive(), warning: z.number().positive() })
  .refine((pair) => pair.advisory <= pair.warning, { message: "advisory は warning 以下にする" });

const thresholdsSchema = z.object({
  unit: z.literal("cells/mL"),
  species: z.object({ chattonella: levelPairSchema, karenia: levelPairSchema, cochlodinium: levelPairSchema }),
  unknownSpeciesAs: z.enum(["chattonella", "karenia", "cochlodinium"]),
  judgedDepths: z.array(z.union([z.number().min(0), z.literal("bottom")])).min(1), // 判定する層（それ以外は表示のみ）
});

const stationsSchema = z.object({
  replacements: z.array(z.tuple([z.string().min(1), z.string()])),
  stations: z.array(z.unknown()), // 座標などの形は計画③で決める
});

export type Thresholds = z.infer<typeof thresholdsSchema>;
export type StationsConfig = z.infer<typeof stationsSchema>;

export function parseThresholds(input: unknown): Thresholds {
  return thresholdsSchema.parse(input);
}

export function parseStationsConfig(input: unknown): StationsConfig {
  return stationsSchema.parse(input);
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error: unknown) {
    throw new Error(`${path} を読めない: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function loadThresholds(path: string): Promise<Thresholds> {
  return parseThresholds(await readJson(path));
}

export async function loadStationsConfig(path: string): Promise<StationsConfig> {
  return parseStationsConfig(await readJson(path));
}
```

- [ ] **Step 4: パスを確認**

Run: `npx vitest run tests/config.test.ts`
Expected: PASS（8 tests）

- [ ] **Step 5: コミット**

```bash
git add src/config.ts tests/config.test.ts
git commit -m "feat: しきい値と地点設定の読み込み・検証を追加"
```

## Task 5: 注意報/警報の判定（src/judge/judge.ts）

**Files:**
- Create: `src/judge/judge.ts`
- Test: `tests/judge/judge.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/judge/judge.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseThresholds } from "../../src/config";
import { judgeObservation, levelFor, maxLevel } from "../../src/judge/judge";
import type { Observation } from "../../src/types";

const thresholds = parseThresholds({
  unit: "cells/mL",
  species: {
    chattonella: { advisory: 5, warning: 10 },
    karenia: { advisory: 100, warning: 1000 },
    cochlodinium: { advisory: 10, warning: 300 },
  },
  unknownSpeciesAs: "chattonella",
  judgedDepths: [0, 2, 5, 10],
});

function observation(overrides: Partial<Observation>): Observation {
  return {
    date: "2026-06-22",
    time: "12:00",
    station: "琵琶首",
    category: "offshore",
    species: "chattonella",
    depths: [],
    depthsAssumed: false,
    trend: null,
    status: "ok",
    reviewReason: null,
    raw: "",
    sourceUrl: "",
    ...overrides,
  };
}

describe("levelFor（境目は「以上」）", () => {
  it.each([
    ["chattonella", 4, "none"],
    ["chattonella", 5, "advisory"],
    ["chattonella", 9, "advisory"],
    ["chattonella", 10, "warning"],
    ["karenia", 99, "none"],
    ["karenia", 100, "advisory"],
    ["karenia", 999, "advisory"],
    ["karenia", 1000, "warning"],
    ["cochlodinium", 9, "none"],
    ["cochlodinium", 10, "advisory"],
    ["cochlodinium", 299, "advisory"],
    ["cochlodinium", 300, "warning"],
    ["unknown", 5, "advisory"],
    ["unknown", 10, "warning"],
  ] as const)("%s %i → %s", (species, value, expected) => {
    expect(levelFor(value, species, thresholds)).toBe(expected);
  });
});

describe("maxLevel", () => {
  it("最も高いレベルを返し、null は無視する", () => {
    expect(maxLevel(["none", null, "warning", "advisory"])).toBe("warning");
  });

  it("全部 null なら null", () => {
    expect(maxLevel([null, null])).toBeNull();
    expect(maxLevel([])).toBeNull();
  });
});

describe("judgeObservation", () => {
  it("層ごとに判定し、レコードは最高レベル。欠測は判定しない", () => {
    const judged = judgeObservation(
      observation({
        depths: [
          { depth: 0, value: 3 },
          { depth: 2, value: null },
          { depth: 5, value: 12 },
          { depth: 10, value: 6 },
        ],
      }),
      thresholds,
    );

    expect(judged.depths.map((d) => d.level)).toEqual(["none", null, "warning", "advisory"]);
    expect(judged.level).toBe("warning");
  });

  it("0/2/5/10m 以外の層は判定しない（値は残す）", () => {
    const judged = judgeObservation(
      observation({
        depths: [
          { depth: 0, value: 1 },
          { depth: 0.5, value: 1500 },
          { depth: 20, value: 60 },
          { depth: "bottom", value: 99 },
        ],
      }),
      thresholds,
    );

    expect(judged.depths).toEqual([
      { depth: 0, value: 1, level: "none" },
      { depth: 0.5, value: 1500, level: null },
      { depth: 20, value: 60, level: null },
      { depth: "bottom", value: 99, level: null },
    ]);
    expect(judged.level).toBe("none");
  });

  it("全層欠測なら null（0 として扱わない）", () => {
    const judged = judgeObservation(observation({ depths: [{ depth: 0, value: null }] }), thresholds);

    expect(judged.level).toBeNull();
  });

  it("要確認は判定しない", () => {
    const judged = judgeObservation(observation({ status: "needs_review", reviewReason: "x" }), thresholds);

    expect(judged.level).toBeNull();
    expect(judged.depths).toEqual([]);
  });

  it("入力を書き換えない", () => {
    const input = observation({ depths: [{ depth: 0, value: 50 }] });
    judgeObservation(input, thresholds);

    expect(input.depths[0]).toEqual({ depth: 0, value: 50 });
  });
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npx vitest run tests/judge/judge.test.ts`
Expected: FAIL（`Failed to resolve import "../../src/judge/judge"`）

- [ ] **Step 3: 実装**

`src/judge/judge.ts`:

```ts
import type { Thresholds } from "../config";
import type { Depth, JudgedObservation, Level, Observation, Species } from "../types";

const LEVEL_RANK: Readonly<Record<Level, number>> = { none: 0, advisory: 1, warning: 2 };

// 境目の値は「以上」で判定する（安全側）。種不明は設定の種の基準で判定する。
export function levelFor(value: number, species: Species, thresholds: Thresholds): Level {
  const key = species === "unknown" ? thresholds.unknownSpeciesAs : species;
  const { advisory, warning } = thresholds.species[key];
  if (value >= warning) return "warning";
  if (value >= advisory) return "advisory";
  return "none";
}

export function maxLevel(levels: ReadonlyArray<Level | null>): Level | null {
  return levels.reduce<Level | null>((highest, level) => {
    if (level === null) return highest;
    return highest === null || LEVEL_RANK[level] > LEVEL_RANK[highest] ? level : highest;
  }, null);
}

function isJudgedDepth(depth: Depth, thresholds: Thresholds): boolean {
  return thresholds.judgedDepths.includes(depth);
}

// 判定するのは judgedDepths の層だけ（0/2/5/10m）。それ以外の層と欠測は level null。
export function judgeObservation(observation: Observation, thresholds: Thresholds): JudgedObservation {
  if (observation.status !== "ok") {
    return { ...observation, depths: observation.depths.map((d) => ({ ...d, level: null })), level: null };
  }
  const depths = observation.depths.map((d) => ({
    ...d,
    level: d.value === null || !isJudgedDepth(d.depth, thresholds) ? null : levelFor(d.value, observation.species, thresholds),
  }));
  return { ...observation, depths, level: maxLevel(depths.map((d) => d.level)) };
}
```

- [ ] **Step 4: パスを確認**

Run: `npx vitest run tests/judge/judge.test.ts`
Expected: PASS（21 tests）

- [ ] **Step 5: コミット**

```bash
git add src/judge/judge.ts tests/judge/judge.test.ts
git commit -m "feat: 層ごとの注意報・警報の判定を追加"
```

## Task 6: 日別ファイル・索引の組み立て（src/ingest/build.ts）

**Files:**
- Create: `src/ingest/build.ts`
- Test: `tests/ingest/build.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/ingest/build.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { loadThresholds } from "../../src/config";
import { buildDayFiles, buildIndex, isSuspiciousEntry } from "../../src/ingest/build";
import { parseEntry } from "../../src/parse/parseEntry";
import type { Observation, ParsedEntry } from "../../src/types";
import { loadFixture } from "../helpers";

const thresholds = await loadThresholds("config/thresholds.json");

function entry(overrides: Partial<ParsedEntry>): ParsedEntry {
  return {
    entryNo: 1,
    date: "2026-06-22",
    title: "6/22 赤潮調査情報",
    sourceUrl: "https://example.test/1",
    comment: [],
    bodyLineCount: 20,
    observations: [],
    ...overrides,
  };
}

function observation(value: number, status: Observation["status"] = "ok"): Observation {
  return {
    date: "2026-06-22",
    time: null,
    station: "琵琶首",
    category: "offshore",
    species: "chattonella",
    depths: status === "ok" ? [{ depth: 0, value }] : [],
    depthsAssumed: false,
    trend: null,
    status,
    reviewReason: status === "ok" ? null : "x",
    raw: "",
    sourceUrl: "",
  };
}

describe("isSuspiciousEntry", () => {
  it("記事の形でなければ異常", () => {
    expect(isSuspiciousEntry(null)).toBe(true);
  });

  it("調査情報の記事で本文が10行以上なのに0件なら異常", () => {
    expect(isSuspiciousEntry(entry({ bodyLineCount: 10 }))).toBe(true);
  });

  it("まとめ記事・短い記事・読めた記事は正常", () => {
    expect(isSuspiciousEntry(entry({ title: "8/19 赤潮調査まとめ" }))).toBe(false);
    expect(isSuspiciousEntry(entry({ bodyLineCount: 9 }))).toBe(false);
    expect(isSuspiciousEntry(entry({ observations: [observation(1)] }))).toBe(false);
  });
});

describe("buildDayFiles", () => {
  it("同じ日の記事をまとめ、記事番号順に並べ、判定と集計を付ける", () => {
    const days = buildDayFiles(
      [
        entry({ entryNo: 3, title: "まとめ", comment: ["概況"] }),
        entry({ entryNo: 2, observations: [observation(12), observation(0, "needs_review")] }),
        entry({ entryNo: 1, date: "2026-06-21", observations: [observation(3)] }),
      ],
      thresholds,
    );

    expect(days.map((d) => d.date)).toEqual(["2026-06-21", "2026-06-22"]);
    expect(days[1]?.entries.map((e) => e.entryNo)).toEqual([2, 3]);
    expect(days[1]?.entries[1]).toEqual({ entryNo: 3, title: "まとめ", sourceUrl: "https://example.test/1", comment: ["概況"] });
    expect(days[1]?.summary).toEqual({ date: "2026-06-22", maxLevel: "warning", recordCount: 2, reviewCount: 1 });
    expect(days[0]?.summary.maxLevel).toBe("none");
  });

  it("実記事 281 を組み立てられる", () => {
    const parsed = parseEntry(loadFixture("entry-281.html"), { entryNo: 281, sourceUrl: "u" });
    const [day] = buildDayFiles(parsed ? [parsed] : [], thresholds);

    expect(day?.summary).toEqual({ date: "2026-06-22", maxLevel: "warning", recordCount: 47, reviewCount: 0 });
  });
});

describe("buildIndex", () => {
  it("新しい順の日付一覧と最新日", () => {
    const days = buildDayFiles(
      [entry({ entryNo: 1, date: "2026-06-21" }), entry({ entryNo: 2, date: "2026-06-22" })],
      thresholds,
    );

    expect(buildIndex(days, "2026-10-17T10:00:00.000Z")).toEqual({
      generatedAt: "2026-10-17T10:00:00.000Z",
      latestDate: "2026-06-22",
      dates: [
        { date: "2026-06-22", maxLevel: null, recordCount: 0, reviewCount: 0 },
        { date: "2026-06-21", maxLevel: null, recordCount: 0, reviewCount: 0 },
      ],
    });
  });

  it("データが無ければ latestDate は null", () => {
    expect(buildIndex([], "t").latestDate).toBeNull();
  });
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npx vitest run tests/ingest/build.test.ts`
Expected: FAIL（`Failed to resolve import "../../src/ingest/build"`）

- [ ] **Step 3: 実装**

`src/ingest/build.ts`:

```ts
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
  const dates = days.map((d) => d.summary).sort((a, b) => b.date.localeCompare(a.date));
  return { generatedAt, latestDate: dates[0]?.date ?? null, dates };
}
```

- [ ] **Step 4: パスを確認**

Run: `npx vitest run tests/ingest/build.test.ts`
Expected: PASS（7 tests）

- [ ] **Step 5: コミット**

```bash
git add src/ingest/build.ts tests/ingest/build.test.ts
git commit -m "feat: 日別ファイルと索引の組み立て・異常記事の検知を追加"
```

## Task 7: ブログの取得（src/ingest/blog.ts）

**Files:**
- Create: `src/ingest/blog.ts`
- Test: `tests/ingest/blog.test.ts`

削除済みの記事は `302` で `https://error.fc2.com/blog/e/404/...` へ転送される（2026-10-17 に blog-entry-69 で確認）。`redirect: "manual"` で転送を追わずに状態コードを見る。

- [ ] **Step 1: 失敗するテストを書く**

`tests/ingest/blog.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";
import { entryUrl, fetchEntry, fetchLatestEntryNo, latestEntryNoFromRss, planTargets, type FetchLike } from "../../src/ingest/blog";
import { loadFixture } from "../helpers";

function fakeFetch(responses: Record<string, () => Response>): FetchLike {
  return vi.fn(async (url: string) => {
    const respond = responses[url];
    if (!respond) throw new Error(`unexpected ${url}`);
    return respond();
  });
}

describe("latestEntryNoFromRss", () => {
  it("RSS の最大の記事番号", () => {
    expect(latestEntryNoFromRss(loadFixture("rss.xml"))).toBe(281);
  });

  it("記事が無ければ null", () => {
    expect(latestEntryNoFromRss("<rss></rss>")).toBeNull();
  });
});

describe("planTargets", () => {
  it("初回は 1 から最新まで", () => {
    expect(planTargets([], 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("保存済みの次から最新までと、最新3件の取り直し", () => {
    expect(planTargets([1, 2, 278], 281)).toEqual([279, 280, 281]);
    expect(planTargets([1, 281], 283)).toEqual([281, 282, 283]);
  });

  it("新しい記事が無くても最新3件は取り直す", () => {
    expect(planTargets([279, 280, 281], 281)).toEqual([279, 280, 281]);
  });
});

describe("fetchEntry", () => {
  it("200 なら HTML を返し、転送を追わず User-Agent を付ける", async () => {
    const fetchFn = fakeFetch({ [entryUrl(281)]: () => new Response("<html>ok</html>", { status: 200 }) });

    await expect(fetchEntry(281, fetchFn)).resolves.toEqual({ kind: "ok", html: "<html>ok</html>" });
    expect(fetchFn).toHaveBeenCalledWith(entryUrl(281), { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0" } });
  });

  it("エラーページへの 302 は削除済み", async () => {
    const fetchFn = fakeFetch({
      [entryUrl(69)]: () => new Response(null, { status: 302, headers: { location: "https://error.fc2.com/blog/e/404/?c=x" } }),
    });

    await expect(fetchEntry(69, fetchFn)).resolves.toEqual({ kind: "deleted" });
  });

  it("それ以外の状態コードは失敗", async () => {
    const fetchFn = fakeFetch({ [entryUrl(5)]: () => new Response("", { status: 503 }) });

    await expect(fetchEntry(5, fetchFn)).rejects.toThrow("blog-entry-5.html: HTTP 503");
  });

  it("接続できなければ URL を含む失敗", async () => {
    const fetchFn: FetchLike = async () => {
      throw new TypeError("fetch failed");
    };

    await expect(fetchEntry(5, fetchFn)).rejects.toThrow(`${entryUrl(5)} に接続できない: fetch failed`);
  });
});

describe("fetchLatestEntryNo", () => {
  it("RSS から最新番号を得る", async () => {
    const fetchFn = fakeFetch({
      "https://kanriakashiwo.blog.fc2.com/?xml": () => new Response(loadFixture("rss.xml"), { status: 200 }),
    });

    await expect(fetchLatestEntryNo(fetchFn)).resolves.toBe(281);
  });

  it("RSS に記事番号が無ければ失敗", async () => {
    const fetchFn = fakeFetch({ "https://kanriakashiwo.blog.fc2.com/?xml": () => new Response("<rss/>", { status: 200 }) });

    await expect(fetchLatestEntryNo(fetchFn)).rejects.toThrow("記事番号が見つからない");
  });

  it("RSS が 200 以外なら失敗", async () => {
    const fetchFn = fakeFetch({ "https://kanriakashiwo.blog.fc2.com/?xml": () => new Response("", { status: 500 }) });

    await expect(fetchLatestEntryNo(fetchFn)).rejects.toThrow("HTTP 500");
  });
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npx vitest run tests/ingest/blog.test.ts`
Expected: FAIL（`Failed to resolve import "../../src/ingest/blog"`）

- [ ] **Step 3: 実装**

`src/ingest/blog.ts`:

```ts
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
export type FetchedEntry = { kind: "ok"; html: string } | { kind: "deleted" };

export const BLOG_BASE_URL = "https://kanriakashiwo.blog.fc2.com";
const RSS_URL = `${BLOG_BASE_URL}/?xml`;
const USER_AGENT = "Mozilla/5.0";
const REFETCH_LATEST_COUNT = 3; // 記事は日中に更新されるので最新数件は毎回取り直す
const DELETED_REDIRECT = /^https:\/\/error\.fc2\.com\//;

export function entryUrl(entryNo: number): string {
  return `${BLOG_BASE_URL}/blog-entry-${entryNo}.html`;
}

export function latestEntryNoFromRss(xml: string): number | null {
  const numbers = [...xml.matchAll(/blog-entry-(\d+)\.html/g)].map((match) => Number(match[1]));
  return numbers.length > 0 ? Math.max(...numbers) : null;
}

function range(from: number, to: number): number[] {
  return from > to ? [] : Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

export function planTargets(savedEntryNos: readonly number[], latestEntryNo: number): number[] {
  const savedMax = savedEntryNos.length > 0 ? Math.max(...savedEntryNos) : 0;
  const refetchFrom = Math.max(1, latestEntryNo - REFETCH_LATEST_COUNT + 1);
  const targets = new Set([...range(savedMax + 1, latestEntryNo), ...range(refetchFrom, latestEntryNo)]);
  return [...targets].sort((a, b) => a - b);
}

async function request(url: string, fetchFn: FetchLike): Promise<Response> {
  try {
    return await fetchFn(url, { redirect: "manual", headers: { "User-Agent": USER_AGENT } });
  } catch (error: unknown) {
    throw new Error(`${url} に接続できない: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function fetchEntry(entryNo: number, fetchFn: FetchLike): Promise<FetchedEntry> {
  const url = entryUrl(entryNo);
  const response = await request(url, fetchFn);
  if (response.status === 200) return { kind: "ok", html: await response.text() };
  const location = response.headers.get("location") ?? "";
  if (response.status === 302 && DELETED_REDIRECT.test(location)) return { kind: "deleted" };
  throw new Error(`${url}: HTTP ${response.status}${location ? ` → ${location}` : ""}`);
}

export async function fetchLatestEntryNo(fetchFn: FetchLike): Promise<number> {
  const response = await request(RSS_URL, fetchFn);
  if (response.status !== 200) throw new Error(`${RSS_URL}: HTTP ${response.status}`);
  const latest = latestEntryNoFromRss(await response.text());
  if (latest === null) throw new Error(`${RSS_URL}: 記事番号が見つからない`);
  return latest;
}
```

- [ ] **Step 4: パスを確認**

Run: `npx vitest run tests/ingest/blog.test.ts`
Expected: PASS（12 tests）

- [ ] **Step 5: 本物の削除記事で挙動を確認（1回だけ・ブログに2リクエスト）**

Run:
```bash
npx tsx -e 'import { fetchEntry } from "./src/ingest/blog.ts"; console.log(await fetchEntry(69, fetch)); console.log((await fetchEntry(281, fetch)).kind);'
```
Expected: `{ kind: 'deleted' }` と `ok`。Node の fetch が `redirect: "manual"` で 302 と location を返すことの確認。違う結果ならここで止めて福崎さんに報告する。

- [ ] **Step 6: コミット**

```bash
git add src/ingest/blog.ts tests/ingest/blog.test.ts
git commit -m "feat: RSS と記事の取得、取得対象の決定を追加"
```

## Task 8: data/ の読み書き（src/ingest/files.ts）

**Files:**
- Create: `src/ingest/files.ts`
- Test: `tests/ingest/files.test.ts`

- [ ] **Step 1: 失敗するテストを書く**

`tests/ingest/files.test.ts`:

```ts
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dataPaths, listRawEntryNos, rawFileName, readRaw, writeOutputs, writeRaw } from "../../src/ingest/files";
import type { DayFile } from "../../src/types";

let dataDir = "";

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "red-tide-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function day(date: string): DayFile {
  return { date, entries: [], observations: [], summary: { date, maxLevel: null, recordCount: 0, reviewCount: 0 } };
}

describe("raw の読み書き", () => {
  it("3桁にそろえたファイル名", () => {
    expect(rawFileName(7)).toBe("entry-007.html");
    expect(rawFileName(1234)).toBe("entry-1234.html");
  });

  it("フォルダが無ければ空の一覧", async () => {
    await expect(listRawEntryNos(dataPaths(dataDir).rawDir)).resolves.toEqual([]);
  });

  it("書いた記事を番号順に列挙して読める（他のファイルは無視）", async () => {
    const { rawDir } = dataPaths(dataDir);
    await writeRaw(rawDir, 281, "<html>281</html>");
    await writeRaw(rawDir, 7, "<html>7</html>");
    await writeFile(join(rawDir, "memo.txt"), "x");

    await expect(listRawEntryNos(rawDir)).resolves.toEqual([7, 281]);
    await expect(readRaw(rawDir, 7)).resolves.toBe("<html>7</html>");
  });
});

describe("writeOutputs", () => {
  it("日別ファイルと索引を書き、無くなった日のファイルを消す", async () => {
    const paths = dataPaths(dataDir);
    await mkdir(paths.observationsDir, { recursive: true });
    await writeFile(join(paths.observationsDir, "2020-01-01.json"), "{}");
    await writeFile(join(paths.observationsDir, "README.md"), "keep");

    await writeOutputs(paths, [day("2026-06-22")], { generatedAt: "t", latestDate: "2026-06-22", dates: [] });

    expect((await readdir(paths.observationsDir)).sort()).toEqual(["2026-06-22.json", "README.md"]);
    expect(JSON.parse(await readFile(join(paths.observationsDir, "2026-06-22.json"), "utf8"))).toEqual(day("2026-06-22"));
    expect(await readFile(paths.indexFile, "utf8")).toBe(
      `${JSON.stringify({ generatedAt: "t", latestDate: "2026-06-22", dates: [] }, null, 2)}\n`,
    );
  });
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npx vitest run tests/ingest/files.test.ts`
Expected: FAIL（`Failed to resolve import "../../src/ingest/files"`）

- [ ] **Step 3: 実装**

`src/ingest/files.ts`:

```ts
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DayFile, IndexFile } from "../types";

export interface DataPaths {
  rawDir: string;
  observationsDir: string;
  indexFile: string;
}

const RAW_FILE = /^entry-(\d+)\.html$/;
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;

export function dataPaths(dataDir: string): DataPaths {
  return {
    rawDir: join(dataDir, "raw"),
    observationsDir: join(dataDir, "observations"),
    indexFile: join(dataDir, "index.json"),
  };
}

export function rawFileName(entryNo: number): string {
  return `entry-${String(entryNo).padStart(3, "0")}.html`;
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === "ENOENT";
}

async function listFiles(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (error: unknown) {
    if (isNotFound(error)) return [];
    throw error;
  }
}

export async function listRawEntryNos(rawDir: string): Promise<number[]> {
  const names = await listFiles(rawDir);
  return names
    .flatMap((name) => {
      const match = RAW_FILE.exec(name);
      return match ? [Number(match[1])] : [];
    })
    .sort((a, b) => a - b);
}

export async function readRaw(rawDir: string, entryNo: number): Promise<string> {
  return readFile(join(rawDir, rawFileName(entryNo)), "utf8");
}

export async function writeRaw(rawDir: string, entryNo: number, html: string): Promise<void> {
  await mkdir(rawDir, { recursive: true });
  await writeFile(join(rawDir, rawFileName(entryNo)), html, "utf8");
}

async function writeJson(path: string, data: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

// 日別ファイルは毎回すべて作り直す。raw から消えた日のファイルは削除する。
export async function writeOutputs(paths: DataPaths, days: readonly DayFile[], index: IndexFile): Promise<void> {
  await mkdir(paths.observationsDir, { recursive: true });
  const keep = new Set(days.map((d) => `${d.date}.json`));
  const stale = (await listFiles(paths.observationsDir)).filter((name) => DAY_FILE.test(name) && !keep.has(name));
  await Promise.all(stale.map((name) => rm(join(paths.observationsDir, name))));
  await Promise.all(days.map((d) => writeJson(join(paths.observationsDir, `${d.date}.json`), d)));
  await writeJson(paths.indexFile, index);
}
```

- [ ] **Step 4: パスを確認**

Run: `npx vitest run tests/ingest/files.test.ts`
Expected: PASS（4 tests）

- [ ] **Step 5: コミット**

```bash
git add src/ingest/files.ts tests/ingest/files.test.ts
git commit -m "feat: 記事 HTML・日別ファイル・索引の読み書きを追加"
```

## Task 9: 取り込みの流れ（src/ingest/run.ts と cli.ts）

**Files:**
- Create: `src/ingest/run.ts`, `src/ingest/cli.ts`
- Test: `tests/ingest/run.test.ts`

流れ: RSS で最新番号 → 取得対象を決める → 1秒に1件取得 → 削除済みは飛ばす → 記事の形でなければ失敗（保存しない）→ 最新3件の取り直しで「調査情報なのに0件」なら失敗（保存せず前回のまま）→ それ以外は raw に保存 → 全 raw を解析し直して日別ファイルと索引を書く → 失敗があれば終了コード 1（データは書いた後）。

- [ ] **Step 1: 失敗するテストを書く**

`tests/ingest/run.test.ts`:

```ts
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadThresholds } from "../../src/config";
import { entryUrl, type FetchLike } from "../../src/ingest/blog";
import { dataPaths, readRaw, writeRaw } from "../../src/ingest/files";
import { runIngest, type IngestDeps } from "../../src/ingest/run";
import type { IndexFile } from "../../src/types";
import { loadFixture } from "../helpers";

const thresholds = await loadThresholds("config/thresholds.json");
const RSS_URL = "https://kanriakashiwo.blog.fc2.com/?xml";
const BROKEN_HTML =
  '<p class="entry_date">2026/06/22</p><h2>6/22 赤潮調査情報</h2>' +
  Array.from({ length: 10 }, (_, i) => `<div>文章${i}</div>`).join("") +
  '<div class="fc2_footer"></div>';

let dataDir = "";

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "red-tide-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function fakeFetch(entries: Record<number, () => Response>): FetchLike {
  return async (url: string) => {
    if (url === RSS_URL) return new Response(loadFixture("rss.xml"), { status: 200 });
    const found = Object.entries(entries).find(([no]) => entryUrl(Number(no)) === url);
    if (!found) throw new Error(`unexpected ${url}`);
    return found[1]();
  };
}

function deps(fetchFn: FetchLike, overrides: Partial<IngestDeps> = {}): IngestDeps {
  return {
    fetchFn,
    dataDir,
    thresholds,
    stationReplacements: [["幤", "幣"]],
    now: () => new Date("2026-10-17T10:00:00.000Z"),
    sleep: vi.fn(async () => {}),
    log: vi.fn(),
    ...overrides,
  };
}

describe("runIngest", () => {
  it("新しい記事と最新3件を取得し、削除済みを飛ばし、日別ファイルと索引を作る", async () => {
    const { rawDir, observationsDir, indexFile } = dataPaths(dataDir);
    await writeRaw(rawDir, 280, "古い 280");
    const options = deps(
      fakeFetch({
        279: () => new Response(null, { status: 302, headers: { location: "https://error.fc2.com/blog/e/404/" } }),
        280: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        281: () => new Response(loadFixture("entry-281.html"), { status: 200 }),
      }),
    );

    const result = await runIngest(options);

    expect(result).toEqual({ fetched: [280, 281], deleted: [279], failures: [] });
    expect(options.sleep).toHaveBeenCalledTimes(2);
    expect(options.sleep).toHaveBeenCalledWith(1000);
    expect(await readRaw(rawDir, 280)).toBe(loadFixture("entry-280.html"));
    const index = JSON.parse(await readFile(indexFile, "utf8")) as IndexFile;
    expect(index.generatedAt).toBe("2026-10-17T10:00:00.000Z");
    expect(index.dates.map((d) => [d.date, d.recordCount, d.reviewCount])).toEqual([
      ["2026-06-22", 47, 0],
      ["2026-06-21", 40, 4],
    ]);
    const day = JSON.parse(await readFile(join(observationsDir, "2026-06-22.json"), "utf8"));
    expect(day.entries[0].sourceUrl).toBe(entryUrl(281));
  });

  it("最新の記事が読めなければ保存せず前回のままにし、失敗として返す", async () => {
    const { rawDir } = dataPaths(dataDir);
    await writeRaw(rawDir, 279, loadFixture("entry-280.html"));
    await writeRaw(rawDir, 280, loadFixture("entry-280.html"));
    await writeRaw(rawDir, 281, loadFixture("entry-281.html"));
    const options = deps(
      fakeFetch({
        279: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        280: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        281: () => new Response(BROKEN_HTML, { status: 200 }),
      }),
    );

    const result = await runIngest(options);

    expect(result.failures).toEqual(["blog-entry-281: 本文はあるのに観測を1件も読めない（保存せず前回のまま）"]);
    expect(await readRaw(rawDir, 281)).toBe(loadFixture("entry-281.html"));
  });

  it("記事の形でない HTML は保存せず失敗", async () => {
    const options = deps(
      fakeFetch({
        279: () => new Response("<html>maintenance</html>", { status: 200 }),
        280: () => new Response(loadFixture("entry-280.html"), { status: 200 }),
        281: () => new Response(loadFixture("entry-281.html"), { status: 200 }),
      }),
    );
    await writeRaw(dataPaths(dataDir).rawDir, 278, loadFixture("entry-280.html"));

    const result = await runIngest(options);

    expect(result.failures).toEqual(["blog-entry-279: 記事の形をしていない（保存しない）"]);
    expect(result.fetched).toEqual([280, 281]);
  });
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npx vitest run tests/ingest/run.test.ts`
Expected: FAIL（`Failed to resolve import "../../src/ingest/run"`）

- [ ] **Step 3: 実装**

`src/ingest/run.ts`:

```ts
import type { Thresholds } from "../config";
import { parseEntry } from "../parse/parseEntry";
import type { ParsedEntry } from "../types";
import { entryUrl, fetchEntry, fetchLatestEntryNo, planTargets, type FetchLike } from "./blog";
import { buildDayFiles, buildIndex, isSuspiciousEntry } from "./build";
import { dataPaths, listRawEntryNos, readRaw, writeOutputs, writeRaw, type DataPaths } from "./files";

export interface IngestDeps {
  fetchFn: FetchLike;
  dataDir: string;
  thresholds: Thresholds;
  stationReplacements: ReadonlyArray<readonly [string, string]>;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  log: (message: string) => void;
}

export interface IngestResult {
  fetched: number[];
  deleted: number[];
  failures: string[];
}

const REQUEST_INTERVAL_MS = 1000; // ブログに負担をかけないよう1秒に1件
const RECENT_COUNT = 3;

function parse(html: string, entryNo: number, deps: IngestDeps): ParsedEntry | null {
  return parseEntry(html, { entryNo, sourceUrl: entryUrl(entryNo), stationReplacements: deps.stationReplacements });
}

// 1件取得して保存する。保存しなかった理由があれば失敗メッセージを返す。
async function fetchOne(entryNo: number, isRecent: boolean, deps: IngestDeps, paths: DataPaths): Promise<"saved" | "deleted" | string> {
  const fetched = await fetchEntry(entryNo, deps.fetchFn);
  if (fetched.kind === "deleted") return "deleted";
  const parsed = parse(fetched.html, entryNo, deps);
  if (!parsed) return `blog-entry-${entryNo}: 記事の形をしていない（保存しない）`;
  if (isRecent && isSuspiciousEntry(parsed)) {
    return `blog-entry-${entryNo}: 本文はあるのに観測を1件も読めない（保存せず前回のまま）`;
  }
  await writeRaw(paths.rawDir, entryNo, fetched.html);
  return "saved";
}

async function fetchTargets(targets: number[], latest: number, deps: IngestDeps, paths: DataPaths): Promise<IngestResult> {
  let result: IngestResult = { fetched: [], deleted: [], failures: [] };
  for (const [i, entryNo] of targets.entries()) {
    if (i > 0) await deps.sleep(REQUEST_INTERVAL_MS);
    const outcome = await fetchOne(entryNo, entryNo > latest - RECENT_COUNT, deps, paths);
    if (outcome === "saved") result = { ...result, fetched: [...result.fetched, entryNo] };
    else if (outcome === "deleted") result = { ...result, deleted: [...result.deleted, entryNo] };
    else result = { ...result, failures: [...result.failures, outcome] };
  }
  return result;
}

// 保存済みの全記事を解析し直して日別ファイルと索引を作り直す（冪等）
async function rebuild(paths: DataPaths, deps: IngestDeps): Promise<void> {
  const entryNos = await listRawEntryNos(paths.rawDir);
  const parsed = await Promise.all(entryNos.map(async (no) => parse(await readRaw(paths.rawDir, no), no, deps)));
  const days = buildDayFiles(parsed.filter((e): e is ParsedEntry => e !== null), deps.thresholds);
  await writeOutputs(paths, days, buildIndex(days, deps.now().toISOString()));
  deps.log(`解析 ${entryNos.length} 記事 → ${days.length} 日分`);
}

export async function runIngest(deps: IngestDeps): Promise<IngestResult> {
  const paths = dataPaths(deps.dataDir);
  const latest = await fetchLatestEntryNo(deps.fetchFn);
  const targets = planTargets(await listRawEntryNos(paths.rawDir), latest);
  deps.log(`最新の記事 ${latest}、取得 ${targets.length} 件`);
  const result = await fetchTargets(targets, latest, deps, paths);
  await rebuild(paths, deps);
  return result;
}
```

`src/ingest/cli.ts`:

```ts
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { loadStationsConfig, loadThresholds } from "../config";
import { runIngest } from "./run";

const root = process.cwd();
const log = (message: string): void => {
  process.stdout.write(`${message}\n`);
};

try {
  const [thresholds, stations] = await Promise.all([
    loadThresholds(join(root, "config/thresholds.json")),
    loadStationsConfig(join(root, "config/stations.json")),
  ]);
  const result = await runIngest({
    fetchFn: fetch,
    dataDir: join(root, "data"),
    thresholds,
    stationReplacements: stations.replacements,
    now: () => new Date(),
    sleep: async (ms) => {
      await sleep(ms);
    },
    log,
  });
  log(`保存 ${result.fetched.length} 件、削除済み ${result.deleted.length} 件、失敗 ${result.failures.length} 件`);
  result.failures.forEach((failure) => process.stderr.write(`失敗: ${failure}\n`));
  if (result.failures.length > 0) process.exitCode = 1;
} catch (error: unknown) {
  process.stderr.write(`取り込みに失敗: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
}
```

- [ ] **Step 4: パスを確認**

Run: `npx vitest run tests/ingest/run.test.ts && npm run typecheck`
Expected: PASS（3 tests）、型エラーなし

- [ ] **Step 5: コミット**

```bash
git add src/ingest/run.ts src/ingest/cli.ts tests/ingest/run.test.ts
git commit -m "feat: ブログ取り込みの流れと npm run ingest を追加"
```

## Task 10: 全記事の回帰チェック（src/ingest/corpus.ts と scripts/corpus-report.ts）

**Files:**
- Create: `src/ingest/corpus.ts`, `scripts/corpus-report.ts`
- Test: `tests/ingest/corpus.test.ts`

基準ファイル `reports/corpus-baseline.json` に記事ごとの「読めた件数 / 要確認件数」を保存し、パーサを直したあとに `npm run corpus:check` で悪化していないかを確かめる。

- [ ] **Step 1: 失敗するテストを書く**

`tests/ingest/corpus.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { compareToBaseline, parseBaseline, summarizeCorpus } from "../../src/ingest/corpus";
import type { Observation, ParsedEntry } from "../../src/types";

function observation(status: Observation["status"], raw = ""): Observation {
  return {
    date: "2026-06-22",
    time: null,
    station: "琵琶首",
    category: "offshore",
    species: "unknown",
    depths: [],
    depthsAssumed: false,
    trend: null,
    status,
    reviewReason: status === "ok" ? null : "理由",
    raw,
    sourceUrl: "",
  };
}

function entry(entryNo: number, observations: Observation[]): ParsedEntry {
  return { entryNo, date: "2026-06-22", title: "t", sourceUrl: "", comment: [], bodyLineCount: 20, observations };
}

describe("summarizeCorpus", () => {
  it("記事ごと・全体の件数と要確認の行を集計する", () => {
    const summary = summarizeCorpus([
      entry(1, [observation("ok"), observation("needs_review", "(1,-3,2)")]),
      entry(2, []),
    ]);

    expect(summary).toEqual({
      entries: 2,
      withObservations: 1,
      ok: 1,
      review: 1,
      byEntry: { "1": { ok: 1, review: 1 }, "2": { ok: 0, review: 0 } },
      reviewLines: [{ entryNo: 1, reason: "理由", raw: "(1,-3,2)" }],
    });
  });
});

describe("compareToBaseline", () => {
  const baseline = { byEntry: { "1": { ok: 10, review: 1 }, "2": { ok: 5, review: 0 } } };

  it("悪化が無ければ空", () => {
    const current = summarizeCorpus([entry(1, Array.from({ length: 10 }, () => observation("ok"))), entry(2, Array.from({ length: 6 }, () => observation("ok")))]);

    expect(compareToBaseline(current, baseline)).toEqual([]);
  });

  it("読めた件数の減少・要確認の増加・記事の消失を報告する", () => {
    const current = summarizeCorpus([entry(1, [...Array.from({ length: 9 }, () => observation("ok")), observation("needs_review"), observation("needs_review")])]);

    expect(compareToBaseline(current, baseline)).toEqual([
      "blog-entry-1: 読めた件数 10 → 9",
      "blog-entry-1: 要確認 1 → 2",
      "blog-entry-2: 基準にあるが今回は無い",
    ]);
  });
});

describe("parseBaseline", () => {
  it("形が違えば拒否する", () => {
    expect(() => parseBaseline({ byEntry: { "1": { ok: "x" } } })).toThrow();
  });
});
```

- [ ] **Step 2: 失敗を確認**

Run: `npx vitest run tests/ingest/corpus.test.ts`
Expected: FAIL（`Failed to resolve import "../../src/ingest/corpus"`）

- [ ] **Step 3: 実装**

`src/ingest/corpus.ts`:

```ts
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
```

`scripts/corpus-report.ts`:

```ts
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadStationsConfig } from "../src/config";
import { entryUrl } from "../src/ingest/blog";
import { compareToBaseline, parseBaseline, summarizeCorpus } from "../src/ingest/corpus";
import { dataPaths, listRawEntryNos, readRaw } from "../src/ingest/files";
import { parseEntry } from "../src/parse/parseEntry";
import type { ParsedEntry } from "../src/types";

const root = process.cwd();
const baselineFile = join(root, "reports/corpus-baseline.json");
const isCheck = process.argv.includes("--check");
const out = (message: string): void => {
  process.stdout.write(`${message}\n`);
};

const { rawDir } = dataPaths(join(root, "data"));
const { replacements } = await loadStationsConfig(join(root, "config/stations.json"));
const entryNos = await listRawEntryNos(rawDir);
const parsed = await Promise.all(
  entryNos.map(async (no) =>
    parseEntry(await readRaw(rawDir, no), { entryNo: no, sourceUrl: entryUrl(no), stationReplacements: replacements }),
  ),
);
const summary = summarizeCorpus(parsed.filter((e): e is ParsedEntry => e !== null));
out(`記事 ${summary.entries}（観測あり ${summary.withObservations}）、読めた ${summary.ok} 件、要確認 ${summary.review} 件`);

if (isCheck) {
  const baseline = parseBaseline(JSON.parse(await readFile(baselineFile, "utf8")));
  const problems = compareToBaseline(summary, baseline);
  problems.forEach((problem) => process.stderr.write(`悪化: ${problem}\n`));
  if (problems.length > 0) process.exitCode = 1;
} else {
  await mkdir(join(root, "reports"), { recursive: true });
  await writeFile(baselineFile, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  out(`基準を書きました: ${baselineFile}`);
}
```

- [ ] **Step 4: パスを確認**

Run: `npx vitest run tests/ingest/corpus.test.ts && npm run typecheck`
Expected: PASS（4 tests）、型エラーなし

- [ ] **Step 5: コミット**

```bash
git add src/ingest/corpus.ts scripts/corpus-report.ts tests/ingest/corpus.test.ts
git commit -m "feat: 全記事の回帰チェック（集計と基準との比較）を追加"
```

## Task 11: 過去全記事の初回取り込みと回帰チェックの基準（ブログへアクセス・約5分）

**前提:** 設計書 10章「初回の過去データ取り込み: 一度だけ全記事を取得。1秒に1件程度」。実行前に福崎さんへ「これからブログに約 280 リクエスト（約5分）送る」と伝えて了承を得る。

- [ ] **Step 1: 全テストとカバレッジ**

Run: `npm run typecheck && npm run test:coverage`
Expected: 全テスト PASS、カバレッジのしきい値（80%）エラーなし

- [ ] **Step 2: 初回取り込み**

Run: `npm run ingest`（timeout 10分）
Expected: `最新の記事 281、取得 281 件` → `解析 278 記事 → N 日分` → `保存 278 件、削除済み 3 件、失敗 0 件`（記事番号 69・93・103 が削除済み。最新番号が増えていれば数は変わる）

失敗が出たら、その記事の HTML を確認して原因を報告する（パーサの問題ならフィクスチャを追加して Task 2/3 の規則を直す）。

- [ ] **Step 3: 回帰チェックの基準を作る**

Run: `npm run corpus:report`
Expected: `記事 278（観測あり 約160）、読めた X 件、要確認 Y 件` と `reports/corpus-baseline.json`

- [ ] **Step 4: 要確認の行を見て、規則の漏れが無いか確認する**

Run: `node -e 'const s=require("./reports/corpus-baseline.json"); const by={}; for (const l of s.reviewLines) by[l.reason]=(by[l.reason]??0)+1; console.log(by); console.log(s.reviewLines.slice(0,40).map(l=>l.entryNo+" "+l.reason+" | "+l.raw).join("\n"))'`
Expected: 理由ごとの件数と例の一覧。「ブログ側の誤記・欠落」以外（＝パーサで読めるはずの書式）があれば、フィクスチャとテストを足してパーサを直し、Step 2 をもう一度実行する（ブログには再アクセスしないよう、直したあとは `npm run corpus:report` だけでよい）。福崎さんに件数と代表例を報告する。

- [ ] **Step 5: 地点名の一覧を出して福崎さんに渡す（表記ゆれの確認用）**

Run: `node -e 'const fs=require("fs"); const c={}; for (const f of fs.readdirSync("data/observations")) for (const o of JSON.parse(fs.readFileSync("data/observations/"+f)).observations) c[o.station]=(c[o.station]??0)+1; console.log(Object.entries(c).sort((a,b)=>b[1]-a[1]).map(([s,n])=>s+"\t"+n).join("\n"))' > reports/stations.tsv && wc -l reports/stations.tsv`
Expected: 地点名と件数の一覧。`宮之浦`/`宮ノ浦` などの表記ゆれは福崎さんが判断して `config/stations.json` の `replacements` に足す（勝手に足さない）

- [ ] **Step 6: コミット**

```bash
git add data reports
git commit -m "data: 過去全記事の初回取り込みと回帰チェックの基準を追加"
```

## Task 12: GitHub Actions（CI と毎日の取り込み）

**Files:**
- Create: `.github/workflows/ci.yml`, `.github/workflows/ingest.yml`

リポジトリはまだ GitHub に無い（`git remote -v` が空）。ワークフローは作ってコミットするだけで、GitHub への push とリポジトリ作成は計画④で福崎さんの確認後に行う。

- [ ] **Step 1: CI を書く**

`.github/workflows/ci.yml`:

```yaml
name: ci

on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run typecheck
      - run: npm run test:coverage
      - run: npm run corpus:check
```

- [ ] **Step 2: 毎日の取り込みを書く**

`.github/workflows/ingest.yml`:

```yaml
name: ingest

on:
  schedule:
    - cron: "0 10 * * *" # 毎日 19:00 JST（GitHub 側の都合で遅れることがある）
  workflow_dispatch:

permissions:
  contents: write

concurrency:
  group: ingest
  cancel-in-progress: false

jobs:
  ingest:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm test
      - name: ブログ取り込み
        id: ingest
        continue-on-error: true # 失敗してもデータは書いているので commit してから失敗させる
        run: npm run ingest
      - name: データを commit
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add data
          if git diff --cached --quiet; then
            echo "変更なし"
          else
            git commit -m "data: ブログ取り込み $(TZ=Asia/Tokyo date +%F)"
            git push
          fi
      - name: 取り込みの失敗を通知（GitHub の失敗メール）
        if: steps.ingest.outcome == 'failure'
        run: exit 1
```

- [ ] **Step 3: YAML として読めることを確認**

Run: `node -e 'for (const f of [".github/workflows/ci.yml", ".github/workflows/ingest.yml"]) { const t=require("fs").readFileSync(f,"utf8"); if (/\t/.test(t)) throw new Error(f+" にタブ"); console.log(f, "ok", t.split("\n").length, "lines"); }'`
Expected: 2ファイルとも ok（本格的な確認は GitHub に上げたとき）

- [ ] **Step 4: コミット**

```bash
git add .github/workflows/ci.yml .github/workflows/ingest.yml
git commit -m "ci: 型チェック・テスト・回帰チェックと毎日の取り込みを追加"
```

## Task 13: 設計書への反映と最終確認（判定する層の変更は 2026-10-17 に反映済み）

**Files:**
- Modify: `docs/superpowers/specs/2026-10-15-akashio-app-design.md`（4章 観測レコードの表、保存場所）

- [ ] **Step 1: 設計書の 4章を更新する**

観測レコードの表で、`category` の行を次に置き換える:

```markdown
| category | `offshore`（沖合・船上検鏡）/ `fisher`（漁業者検鏡）/ `unknown`（区分の見出しが無い記事） |
```

`status` の行の下に追加する:

```markdown
| depthsAssumed | 深さの宣言が無く、値の数から深さを推定したか（4個 → 0,2,5,10m、5個 → 0,2,5,10,15m） |
| reviewReason | 要確認の理由（例「値の数(3)が宣言した深さの数(4)と合わない」） |
```

保存場所のコードブロックに追加する:

```
reports/corpus-baseline.json  全記事の回帰チェックの基準（記事ごとの読めた件数・要確認件数）
```

`config/stations.json` の説明の末尾に「当面は地点名の置き換え表（`replacements`）のみ。座標は計画③で追加」を足す。

- [ ] **Step 2: 最終確認**

Run: `npm run typecheck && npm run test:coverage && npm run corpus:check && git status --short`
Expected: すべて成功、作業ツリーは設計書の変更だけ

- [ ] **Step 3: コミット**

```bash
git add docs/superpowers/specs/2026-10-15-akashio-app-design.md
git commit -m "docs: 観測レコードの項目（unknown 区分・深さ推定・要確認の理由）を設計書に反映"
```

---

## 計画②以降への申し送り

- 地点名の表記ゆれ（`reports/stations.tsv`）を福崎さんが確認 → `config/stations.json` の `replacements` に反映 → `npm run ingest` ではなく raw の再解析だけで反映される（`rebuild` は毎回全 raw を解析し直す）
- 前回観測との比較の矢印（ブログに矢印が無いとき）は計画③で、日別ファイルから計算する
- 似た過去日の検索（`findSimilar`）は環境データ（計画②）の後
