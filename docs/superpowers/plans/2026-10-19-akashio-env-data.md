# 赤潮アプリ 計画②：環境データ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 観測日ごとに、気温・日照・降水・風（アメダス阿久根）、潮位・満干・潮名（潮位推算 阿久根・月齢）、水温・潮流（Open-Meteo Marine、2022-11-22 までの水温は NOAA OISST）を取って `data/env/YYYY-MM-DD.json` に保存し、毎日の取り込みで自動更新する。

**Architecture:** データ源ごとに「URL を作る関数」と「応答を読む純粋関数」を `src/env/` に分ける。`collectEnvDay` が1日分を集め、データ源ごとに失敗を閉じ込めて `ok` / `missing` / `error` の状態付きで保存する。`runEnv` は観測日の一覧から取る日を決め（ファイルが無い日・直近3日・前回 error の日）、同じページは1回の実行で1度だけ、どのデータ源にも1秒に1件の間隔で取る。GitHub Actions のブログ取り込みのあとに `npm run env` を実行して commit する。

**Tech Stack:** Node 24 / TypeScript 5.9 / tsx / vitest 5（+ coverage-v8）/ entities（HTML 実体参照）/ zod 4（Open-Meteo の応答の検証）

- 設計書: [../specs/2026-10-15-akashio-app-design.md](../specs/2026-10-15-akashio-app-design.md)（5章が対象。3章・4章・8〜10章も関係）
- 計画①: [2026-10-17-akashio-ingest-core.md](2026-10-17-akashio-ingest-core.md)（`FetchLike`・`data/observations/`・Actions の形はここで作ったもの）

---

## この計画の範囲

| 含む | 含まない（別の計画） |
|---|---|
| 4つのデータ源の取得・解析、月齢と潮名、`data/env/YYYY-MM-DD.json` の保存、取り直しの規則、`npm run env`、Actions への追加、196 観測日の初回取得 | 似た過去日の検索 `findSimilar`（計画②の後）、画面での表示（計画③）、Cloudflare Pages / Access（計画④） |

## 現在の状態（2026-10-19 計画作成時）

- 計画を書く途中で、各データ源の規則が実データで成り立つかを確かめるため、作業用のコピーで全タスクのコードとテストを作り、`npx vitest run --coverage`（305 件パス、`src/env` の行カバレッジ 99.55%）と `npx tsc --noEmit` が通ること、本物のデータ源から 3 日分（2021-07-07、2022-07-06、2026-06-22）を最後まで取れることを確認した。この計画のコードはそのときのものをそのまま載せている
- **保存済みの応答（`tests/fixtures/env/` の6ファイル）は、この計画と一緒にコミット済み。** Open-Meteo の値は後から見直されることがあるため、取り直さずにこのファイルを使う
- コード（`src/env/`、テスト）は未作成。Task 1 から TDD（テストを先に書いて失敗を確認 → 実装 → パス → コミット）で進める

## 設計で決めたこと（設計書 5章に反映済み）

- **地点**: 水温・潮流は Open-Meteo Marine の 32.2917, 130.2083（諸浦に一番近い海上の格子、約5.5km、獅子島側。`cell_selection=sea`）。2022-11-22 までの水温は NOAA OISST の 32.125, 130.125（諸浦から約12km）で埋める（2026-10-19 福崎さん了承）
- **穴埋めの規則**: 日付で切り替えず、「Open-Meteo に水温が無い日は OISST を取る」。保存する水温に `source`（`open-meteo` / `oisst`）を付ける
- **状態**: データ源ごとに `ok`（値がある）/ `missing`（データ源にその日の値が無い。例: 2022 年より前の潮流）/ `error`（取得・解析に失敗）。1つのデータ源が取れなくても他は保存する
- **取り直し**: ファイルが無い日、直近3日（今日を含む。夜の分が後から埋まる）、前回 `error` があった日。`missing` だけの古い日は取り直さない
- **風**: 日ごとの表は「最多風向」しかないので、時間ごとの表（1〜24時）から日平均の風ベクトル（風が吹いていく向きの東・北成分、m/s）を計算する。静穏は 0 として数える。使える時間が 20 時間に足りなければ出さない
- **潮名**: 正午（日本時間）の月齢を Meeus の新月の式（誤差は数分）で計算し、月齢の整数部から決める（大潮 0〜2・14〜17・29、中潮 3〜6・12・13・18〜21・27・28、小潮 7〜9・22〜24、長潮 10・25、若潮 11・26。日本水路協会 海洋情報研究センターの方式による目安）。似た過去日では潮位差の方を主に使う
- **値の印**（アメダス）: `)` 準正常値は使う。`]` 資料不足値・`×` 欠測・`///`・`#`・空欄は null。`--`（現象なし）は 0
- **Node の接続設定**: 日本からドイツの Open-Meteo への接続は約 340ms かかり、Node の既定（IPv4 を 250ms で見切って IPv6 へ切り替える）では、IPv6 が使えない回線で必ず失敗する。`src/env/cli.ts` で待ち時間を 2 秒にする

## ファイル構成

```
src/types.ts                 （変更）環境データの JSON の形 EnvDayFile などを追加
src/ingest/files.ts          （変更）listObservationDates（観測日の一覧）を追加
src/env/round.ts             小数2桁に丸める（-0 を 0 に）
src/env/htmlTable.ts         HTML の表（id 指定）をセルの文字の行に分ける
src/env/amedas.ts            アメダス阿久根: URL、値の印、日ごとの表、時間ごとの風、日平均の風ベクトル
src/env/tide.ts              潮位推算 阿久根（ZJ）: URL、1年分の固定幅テキスト
src/env/moon.ts              月齢（Meeus の新月）と潮名
src/env/marine.ts            Open-Meteo Marine: URL、水温の日平均と時間ごとの潮流
src/env/oisst.ts             NOAA OISST（ERDDAP）: URL、CSV
src/env/http.ts              200 以外を失敗にする取得、間隔を空ける、同じ URL を1度だけ取る
src/env/plan.ts              日本時間の日付、取る日の決め方、error の一覧
src/env/files.ts             data/env/ の読み書き
src/env/collect.ts           1日分をデータ源ごとに集める（失敗を閉じ込める）
src/env/run.ts               観測日ごとに集めて保存する
src/env/cli.ts               npm run env の入口
tests/env/*.test.ts          上のそれぞれのテスト
tests/env/fixtures.ts        テスト用の EnvDayFile
tests/env/sources.ts         保存済みの応答（URL → 本文）
tests/fixtures/env/          保存済みの応答6ファイル（コミット済み）
package.json                 （変更）"env" スクリプト
vitest.config.ts             （変更）src/env/cli.ts をカバレッジの対象外に
.github/workflows/ingest.yml （変更）環境データ取得の段を追加
data/env/YYYY-MM-DD.json     取得結果（Task 14 の初回取得で作る）
```

### 保存済みの応答（`tests/fixtures/env/`）

| ファイル | 取った URL |
|---|---|
| `amedas-daily-2026-06.html` | `https://www.data.jma.go.jp/stats/etrn/view/daily_s1.php?prec_no=88&block_no=47823&year=2026&month=6&day=&view=` |
| `amedas-hourly-2026-06-22.html` | `https://www.data.jma.go.jp/stats/etrn/view/hourly_s1.php?prec_no=88&block_no=47823&year=2026&month=6&day=22&view=` |
| `tide-ZJ-2026.txt` | `https://www.data.jma.go.jp/kaiyou/data/db/tide/suisan/txt/2026/ZJ.txt` |
| `marine-2026-06-22.json` | Open-Meteo Marine（`marineUrl("2026-06-22")`） |
| `marine-2021-07-07.json` | Open-Meteo Marine（`marineUrl("2021-07-07")`。水温・潮流とも全部 null） |
| `oisst-2021-07-07.csv` | ERDDAP（`oisstUrl("2021-07-07")`） |

---

### Task 1: 環境データの JSON の形

**Files:**
- Modify: `src/types.ts`（末尾に追加）

型だけなのでテストは無い。型チェックで確かめる。

- [x] **Step 1: 保存済みの応答があることを確かめる**

Run: `ls tests/fixtures/env/`
Expected: `amedas-daily-2026-06.html  amedas-hourly-2026-06-22.html  marine-2021-07-07.json  marine-2026-06-22.json  oisst-2021-07-07.csv  tide-ZJ-2026.txt`

- [x] **Step 2: `src/types.ts` の末尾に追加する**

```ts
// ---- 環境データ（data/env/YYYY-MM-DD.json。設計書 5章）----

// ok = 値がある、missing = データ源にその日の値が無い、error = 取得・解析に失敗（次回の実行で取り直す）
export type EnvStatus = "ok" | "missing" | "error";

export interface EnvSection<T> {
  status: EnvStatus;
  message: string | null; // missing・error の理由
  data: T | null; // ok のときだけ値がある
}

export interface WeatherDay {
  airTempMean: number | null; // ℃
  airTempMax: number | null;
  airTempMin: number | null;
  precipitationMm: number | null;
  sunshineHours: number | null;
}

export interface WindDay {
  u: number; // 日平均の風ベクトル（風が吹いていく向き）の東向き成分（m/s）
  v: number; // 北向き成分（m/s）
  meanSpeed: number; // 風速の平均（m/s）
  hours: number; // 計算に使った時間の数
}

export interface TideEvent {
  time: string; // "01:07"
  cm: number;
}

export interface TideDay {
  hourlyCm: number[]; // 0〜23時の潮位
  highs: TideEvent[];
  lows: TideEvent[];
  rangeCm: number | null; // その日の一番高い満潮 − 一番低い干潮
}

export type TideName = "spring" | "middle" | "neap" | "long" | "young"; // 大潮・中潮・小潮・長潮・若潮

export interface MoonDay {
  age: number; // 正午（日本時間）の月齢
  tideName: TideName; // 月齢から決めた潮名（目安）
}

export interface SeaTempDay {
  celsius: number; // 日平均の水温（推定値）
  source: "open-meteo" | "oisst";
}

export interface CurrentHour {
  hour: number; // 0〜23
  speedMs: number;
  towardDeg: number; // 流れていく向き（北 0°、時計回り）
}

export interface CurrentDay {
  hourly: CurrentHour[];
}

export interface EnvDayFile {
  date: string;
  fetchedAt: string; // ISO 8601
  moon: MoonDay;
  weather: EnvSection<WeatherDay>;
  wind: EnvSection<WindDay>;
  tide: EnvSection<TideDay>;
  seaTemp: EnvSection<SeaTempDay>;
  current: EnvSection<CurrentDay>;
}
```

- [x] **Step 3: 型チェック**

Run: `npm run typecheck`
Expected: エラーなし

- [x] **Step 4: Commit**

```bash
git add src/types.ts
git commit -m "feat: 環境データの JSON の形を決める"
```

---

### Task 2: 丸めと HTML の表

**Files:**
- Create: `src/env/round.ts`, `src/env/htmlTable.ts`
- Test: `tests/env/htmlTable.test.ts`

気象庁 etrn のページは表の id が `id='tablefix1'`（一重引用符）なので、一重・二重のどちらでも見つける。

- [x] **Step 1: 失敗するテストを書く**

`tests/env/htmlTable.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { tableRows } from "../../src/env/htmlTable";

describe("tableRows", () => {
  it("指定した id の表の td だけを行ごとに返し、見出し行を除く", () => {
    const html =
      "<table id='other'><tr><td>x</td></tr></table>" +
      "<table id='tablefix1' class='data2_s'><tr><th>日</th></tr><tr><td><a href='#'>1</a></td><td> 2.0 </td><td>&amp;</td></tr></table>";
    expect(tableRows(html, "tablefix1")).toEqual([["1", "2.0", "&"]]);
  });

  it("二重引用符の id も見つける", () => {
    expect(tableRows('<table id="t"><tr><td>a</td></tr></table>', "t")).toEqual([["a"]]);
  });

  it("表が無ければ空", () => {
    expect(tableRows("<p>なし</p>", "tablefix1")).toEqual([]);
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/htmlTable.test.ts`
Expected: FAIL（`src/env/htmlTable` が無い）

- [x] **Step 3: 実装する**

`src/env/round.ts`:

```ts
// 小数2桁に丸める。-0 は 0 にする（JSON で "-0" と書かれないように）
export function round2(n: number): number {
  const rounded = Math.round(n * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}
```

`src/env/htmlTable.ts`:

```ts
import { decodeHTML } from "entities";

const ROW = /<tr[^>]*>([\s\S]*?)<\/tr>/g;
const CELL = /<td[^>]*>([\s\S]*?)<\/td>/g;
const TAG = /<[^>]+>/g;

// id で指定した表の、行ごとのセルの文字。td の無い行（見出し行）は除く
export function tableRows(html: string, tableId: string): string[][] {
  const start = html.search(new RegExp(`<table[^>]*\\bid=["']${tableId}["']`));
  if (start < 0) return [];
  const end = html.indexOf("</table>", start);
  const table = html.slice(start, end < 0 ? undefined : end);
  return [...table.matchAll(ROW)]
    .map((row) => [...(row[1] ?? "").matchAll(CELL)].map((cell) => decodeHTML((cell[1] ?? "").replace(TAG, "")).trim()))
    .filter((cells) => cells.length > 0);
}
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/htmlTable.test.ts`
Expected: 3 passed

- [x] **Step 5: Commit**

```bash
git add src/env/round.ts src/env/htmlTable.ts tests/env/htmlTable.test.ts
git commit -m "feat: 環境データ用に HTML の表を行に分ける"
```

---

### Task 3: アメダス阿久根（日ごとの表・時間ごとの風）

**Files:**
- Create: `src/env/amedas.ts`
- Test: `tests/env/amedas.test.ts`

列の位置（0 列目は日・時）:

- 日ごとの表: 3 降水量合計、6 気温平均、7 最高、8 最低、16 日照時間（1〜2 列は気圧、4〜5 は最大降水量、9〜10 は湿度、11〜15 は風）
- 時間ごとの表: 8 風速、9 風向（16方位・静穏）

風ベクトルは「風が吹いていく向き」。北風（北から吹く、0°）なら南向きなので `u = -速さ × sin(0°) = 0`、`v = -速さ × cos(0°) = -速さ`。

- [x] **Step 1: 失敗するテストを書く**

`tests/env/amedas.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { dailyUrl, hourlyUrl, parseDaily, parseHourlyWind, parseValue, windVector, type HourlyWind } from "../../src/env/amedas";
import { loadFixture } from "../helpers";

describe("URL", () => {
  it("アメダス阿久根の日ごと・時間ごとのページ", () => {
    expect(dailyUrl(2026, 6)).toBe(
      "https://www.data.jma.go.jp/stats/etrn/view/daily_s1.php?prec_no=88&block_no=47823&year=2026&month=6&day=&view=",
    );
    expect(hourlyUrl("2026-06-22")).toBe(
      "https://www.data.jma.go.jp/stats/etrn/view/hourly_s1.php?prec_no=88&block_no=47823&year=2026&month=6&day=22&view=",
    );
  });
});

describe("parseValue", () => {
  it.each([
    ["23.5", 23.5],
    ["-1.5", -1.5],
    ["23.5 )", 23.5], // 準正常値は使う
    ["--", 0], // 現象なし
    ["12.0]", null], // 資料不足値
    ["×", null],
    ["///", null],
    ["3.4#", null],
    ["", null],
  ])("%s → %s", (cell, expected) => {
    expect(parseValue(cell)).toBe(expected);
  });
});

describe("parseDaily", () => {
  it("1か月分の表から日付ごとの気温・降水・日照を読む", () => {
    const days = parseDaily(loadFixture("env/amedas-daily-2026-06.html"), 2026, 6);
    expect(days.size).toBe(30);
    expect(days.get("2026-06-22")).toEqual({ airTempMean: 23, airTempMax: 26.1, airTempMin: 21.2, precipitationMm: 2, sunshineHours: 1.6 });
    expect(days.get("2026-06-01")).toEqual({ airTempMean: 23.5, airTempMax: 28.6, airTempMin: 20.3, precipitationMm: 11, sunshineHours: 3.9 });
  });

  it("表が無いページは空", () => {
    expect(parseDaily("<html></html>", 2026, 6).size).toBe(0);
  });
});

describe("parseHourlyWind / windVector", () => {
  it("1日分の表から1〜24時の風を読み、日平均の風ベクトルを出す", () => {
    const hours = parseHourlyWind(loadFixture("env/amedas-hourly-2026-06-22.html"));
    expect(hours).toHaveLength(24);
    expect(hours[0]).toEqual({ hour: 1, speed: 0.6, direction: "南南東" });
    expect(windVector(hours)).toEqual({ u: -2.01, v: -1.61, meanSpeed: 2.8, hours: 24 });
  });

  const hour = (h: number, speed: number | null, direction: string): HourlyWind => ({ hour: h, speed, direction });

  it("北風（北から吹く）は南向きのベクトル。静穏は 0 として数える", () => {
    const hours = [...Array.from({ length: 20 }, (_, i) => hour(i + 1, 2, "北")), ...Array.from({ length: 4 }, (_, i) => hour(i + 21, 0, "静穏"))];
    expect(windVector(hours)).toEqual({ u: 0, v: -1.67, meanSpeed: 1.67, hours: 24 });
  });

  it("欠測や読めない方位の時間を除き、20時間に足りなければ null", () => {
    const hours = [...Array.from({ length: 19 }, (_, i) => hour(i + 1, 3, "東")), hour(20, null, "東"), hour(21, 3, "")];
    expect(windVector(hours)).toBeNull();
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/amedas.test.ts`
Expected: FAIL（`src/env/amedas` が無い）

- [x] **Step 3: 実装する**

`src/env/amedas.ts`:

```ts
import type { WeatherDay, WindDay } from "../types";
import { tableRows } from "./htmlTable";
import { round2 } from "./round";

const ETRN_BASE = "https://www.data.jma.go.jp/stats/etrn/view";
const STATION_QUERY = "prec_no=88&block_no=47823"; // アメダス阿久根（etrn の観測所番号。bosai の番号は 88061）
const TABLE_ID = "tablefix1";
const MIN_WIND_HOURS = 20; // 日平均の風に使う時間がこれより少なければ出さない
// 16方位（北を 0° として 22.5° ずつ時計回り）
const DIRECTIONS = ["北", "北北東", "北東", "東北東", "東", "東南東", "南東", "南南東", "南", "南南西", "南西", "西南西", "西", "西北西", "北西", "北北西"];
const CALM = "静穏";
// 日ごとの表の列（0 列目は日）
const DAILY_COLUMNS = { precipitationMm: 3, airTempMean: 6, airTempMax: 7, airTempMin: 8, sunshineHours: 16 } as const;
const DAILY_MIN_CELLS = 17;
// 時間ごとの表の列（0 列目は時）
const HOURLY_SPEED = 8;
const HOURLY_DIRECTION = 9;

export interface HourlyWind {
  hour: number;
  speed: number | null; // m/s
  direction: string; // 16方位の名前、静穏、または空
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}


export function dailyUrl(year: number, month: number): string {
  return `${ETRN_BASE}/daily_s1.php?${STATION_QUERY}&year=${year}&month=${month}&day=&view=`;
}

export function hourlyUrl(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${ETRN_BASE}/hourly_s1.php?${STATION_QUERY}&year=${year}&month=${month}&day=${day}&view=`;
}

// 値の欄の印（気象庁「値欄の情報」）。")" 準正常値は使う。"]" 資料不足値・"×" 欠測・"///" 観測なし・"#" 疑問値・空欄は null。"--" は現象なし（0）
export function parseValue(cell: string): number | null {
  if (cell === "--") return 0;
  if (cell === "" || /[\]×#]|\/\/\//.test(cell)) return null;
  const n = Number(cell.replace(/\s*\)$/, ""));
  return Number.isFinite(n) ? n : null;
}

function weatherOf(cells: readonly string[]): WeatherDay {
  const value = (column: number): number | null => parseValue(cells[column] ?? "");
  return {
    airTempMean: value(DAILY_COLUMNS.airTempMean),
    airTempMax: value(DAILY_COLUMNS.airTempMax),
    airTempMin: value(DAILY_COLUMNS.airTempMin),
    precipitationMm: value(DAILY_COLUMNS.precipitationMm),
    sunshineHours: value(DAILY_COLUMNS.sunshineHours),
  };
}

// 1か月分の日ごとの表 → 日付ごとの気温・降水・日照
export function parseDaily(html: string, year: number, month: number): ReadonlyMap<string, WeatherDay> {
  const rows = tableRows(html, TABLE_ID).filter((cells) => cells.length >= DAILY_MIN_CELLS && /^\d{1,2}$/.test(cells[0] ?? ""));
  return new Map(rows.map((cells) => [`${year}-${pad2(month)}-${pad2(Number(cells[0]))}`, weatherOf(cells)]));
}

// 1日分の時間ごとの表 → 1〜24時の風
export function parseHourlyWind(html: string): HourlyWind[] {
  return tableRows(html, TABLE_ID)
    .filter((cells) => cells.length > HOURLY_DIRECTION && /^\d{1,2}$/.test(cells[0] ?? ""))
    .map((cells) => ({ hour: Number(cells[0]), speed: parseValue(cells[HOURLY_SPEED] ?? ""), direction: cells[HOURLY_DIRECTION] ?? "" }));
}

// 日平均の風ベクトル（風が吹いていく向き）。静穏は 0 として数える
export function windVector(hours: readonly HourlyWind[]): WindDay | null {
  const usable = hours.flatMap((h) => {
    if (h.speed === null) return [];
    if (h.direction === CALM) return [{ speed: 0, u: 0, v: 0 }];
    const index = DIRECTIONS.indexOf(h.direction);
    if (index < 0) return [];
    const from = (index * 22.5 * Math.PI) / 180;
    return [{ speed: h.speed, u: -h.speed * Math.sin(from), v: -h.speed * Math.cos(from) }];
  });
  if (usable.length < MIN_WIND_HOURS) return null;
  const mean = (pick: (w: { speed: number; u: number; v: number }) => number): number =>
    round2(usable.reduce((sum, w) => sum + pick(w), 0) / usable.length);
  return { u: mean((w) => w.u), v: mean((w) => w.v), meanSpeed: mean((w) => w.speed), hours: usable.length };
}
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/amedas.test.ts`
Expected: 15 passed

- [x] **Step 5: Commit**

```bash
git add src/env/amedas.ts tests/env/amedas.test.ts
git commit -m "feat: アメダス阿久根の気温・降水・日照と日平均の風ベクトルを読む"
```

---

### Task 4: 潮位推算 阿久根（ZJ）

**Files:**
- Create: `src/env/tide.ts`
- Test: `tests/env/tide.test.ts`

1日1行・136 桁の固定幅。桁は 1 始まり（コードの slice は 0 始まり）:

| 桁 | 中身 |
|---|---|
| 1〜72 | 0〜23時の潮位（3桁ずつ、cm。負の値は "-11" のように書かれる） |
| 73〜78 | 年（下2桁）・月・日（2桁ずつ、空白で詰める。例 "26 622"） |
| 79〜80 | 地点記号（ZJ） |
| 81〜108 | 満潮4組（時刻4桁 + 潮位3桁。時刻は "時2桁 分2桁" を空白で詰める。例 " 1 7" = 01:07。無い組は "9999999"） |
| 109〜136 | 干潮4組（同じ形） |

- [x] **Step 1: 失敗するテストを書く**

`tests/env/tide.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseTideYear, tideUrl } from "../../src/env/tide";
import { loadFixture } from "../helpers";

describe("tideUrl", () => {
  it("潮位推算 阿久根（ZJ）の1年分", () => {
    expect(tideUrl(2026)).toBe("https://www.data.jma.go.jp/kaiyou/data/db/tide/suisan/txt/2026/ZJ.txt");
  });
});

describe("parseTideYear", () => {
  const days = parseTideYear(loadFixture("env/tide-ZJ-2026.txt"));

  it("1年分の行を日付ごとに読む", () => {
    expect(days.size).toBe(365);
    expect([...days.keys()][0]).toBe("2026-01-01");
    expect([...days.keys()].at(-1)).toBe("2026-12-31");
  });

  it("毎時の潮位、満潮・干潮（空白入りの時刻）、潮位差", () => {
    expect(days.get("2026-06-22")).toEqual({
      hourlyCm: [229, 238, 233, 214, 187, 157, 131, 116, 114, 127, 150, 176, 197, 209, 209, 196, 175, 150, 127, 113, 113, 127, 152, 182],
      highs: [{ time: "01:07", cm: 238 }, { time: "13:29", cm: 210 }],
      lows: [{ time: "07:37", cm: 113 }, { time: "19:32", cm: 111 }],
      rangeCm: 127,
    });
  });

  it("満潮・干潮が1回の日（9999 の組は無し）と、負の潮位", () => {
    expect(days.get("2026-01-01")?.lows).toEqual([{ time: "12:13", cm: 117 }]);
    expect(days.get("2026-01-02")?.lows[0]).toEqual({ time: "00:29", cm: -11 });
  });

  it("数字でない欄があれば失敗させる", () => {
    const broken = `${"abc".padEnd(72, " ")}26 622ZJ${"9999999".repeat(8)}`;
    expect(() => parseTideYear(broken)).toThrow("潮位表の 1 桁目から読めない");
  });

  it("短い行は無視する", () => {
    expect(parseTideYear("\n短い行\n").size).toBe(0);
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/tide.test.ts`
Expected: FAIL（`src/env/tide` が無い）

- [x] **Step 3: 実装する**

`src/env/tide.ts`:

```ts
import type { TideDay, TideEvent } from "../types";

const TIDE_BASE = "https://www.data.jma.go.jp/kaiyou/data/db/tide/suisan/txt";
const STATION = "ZJ"; // 潮位推算 阿久根
const LINE_LENGTH = 136;
const HOURS = 24;
const EVENT_SLOTS = 4; // 満潮・干潮はそれぞれ最大4組
const EVENT_WIDTH = 7; // 時刻4桁 + 潮位3桁
const HIGHS_START = 80;
const LOWS_START = 108;
const NO_EVENT = "9999";

export function tideUrl(year: number): string {
  return `${TIDE_BASE}/${year}/${STATION}.txt`;
}

// 固定幅の欄。空白で詰めた数字（"-27"、" 1" など）
function field(line: string, start: number, width: number): number {
  const text = line.slice(start, start + width).trim();
  const n = text === "" ? NaN : Number(text);
  if (!Number.isFinite(n)) throw new Error(`潮位表の ${start + 1} 桁目から読めない: "${line.slice(start, start + width)}"`);
  return n;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function events(line: string, start: number): TideEvent[] {
  return Array.from({ length: EVENT_SLOTS }, (_, i) => start + i * EVENT_WIDTH)
    .filter((at) => line.slice(at, at + 4) !== NO_EVENT)
    .map((at) => ({ time: `${pad2(field(line, at, 2))}:${pad2(field(line, at + 2, 2))}`, cm: field(line, at + 4, 3) }));
}

function tideDay(line: string): TideDay {
  const highs = events(line, HIGHS_START);
  const lows = events(line, LOWS_START);
  const rangeCm =
    highs.length > 0 && lows.length > 0 ? Math.max(...highs.map((e) => e.cm)) - Math.min(...lows.map((e) => e.cm)) : null;
  return { hourlyCm: Array.from({ length: HOURS }, (_, h) => field(line, h * 3, 3)), highs, lows, rangeCm };
}

// 1年分の潮位表（1日1行、固定幅）→ 日付ごとの潮位
// 1〜72桁: 0〜23時の潮位（cm）、73〜78桁: 年（下2桁）月日、79〜80桁: 地点記号、81〜108桁: 満潮、109〜136桁: 干潮
export function parseTideYear(text: string): ReadonlyMap<string, TideDay> {
  const lines = text.split(/\r?\n/).filter((line) => line.length >= LINE_LENGTH);
  return new Map(
    lines.map((line) => {
      const date = `20${pad2(field(line, 72, 2))}-${pad2(field(line, 74, 2))}-${pad2(field(line, 76, 2))}`;
      return [date, tideDay(line)];
    }),
  );
}
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/tide.test.ts`
Expected: 6 passed

- [x] **Step 5: Commit**

```bash
git add src/env/tide.ts tests/env/tide.test.ts
git commit -m "feat: 潮位推算 阿久根の毎時潮位・満干・潮位差を読む"
```

---

### Task 5: 月齢と潮名

**Files:**
- Create: `src/env/moon.ts`
- Test: `tests/env/moon.test.ts`

テストの新月の時刻は、計算値と実際の時刻（国立天文台などの暦）の差が 2 分以内であることを確かめたもの。

- [x] **Step 1: 失敗するテストを書く**

`tests/env/moon.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { moonAge, newMoonJd, tideName } from "../../src/env/moon";

const toIsoMinute = (jd: number): string => new Date((jd - 2440587.5) * 86_400_000).toISOString().slice(0, 16);

describe("newMoonJd", () => {
  it.each([
    [266, "2021-07-10T01:18"], // 実際は 01:17 UTC
    [307, "2024-11-01T12:49"], // 実際は 12:47 UTC
    [309, "2024-12-30T22:28"], // 実際は 22:27 UTC
  ])("k=%i の新月は %s ごろ", (k, iso) => {
    expect(toIsoMinute(newMoonJd(k))).toBe(iso);
  });
});

describe("moonAge", () => {
  it.each([
    ["2021-07-10", 0.1], // 新月の約2時間後が正午
    ["2026-06-15", 0], // 新月（02:56 UTC）の直後が正午（03:00 UTC）
    ["2026-06-22", 7],
    ["2024-03-10", 29.2], // 正午は新月（09:00 UTC）より前なので前の月の月齢
  ])("%s の正午の月齢は %s", (date, age) => {
    expect(moonAge(date)).toBe(age);
  });

  it("日付の形が正しくなければ失敗させる", () => {
    expect(() => moonAge("2026/06/22")).toThrow("日付の形が正しくない");
  });
});

describe("tideName", () => {
  it.each([
    [0, "spring"],
    [2.9, "spring"],
    [3, "middle"],
    [7, "neap"],
    [10.5, "long"],
    [11, "young"],
    [13.9, "middle"],
    [14, "spring"],
    [17.9, "spring"],
    [18, "middle"],
    [24, "neap"],
    [25, "long"],
    [26, "young"],
    [28, "middle"],
    [29.5, "spring"],
  ])("月齢 %s は %s", (age, name) => {
    expect(tideName(age)).toBe(name);
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/moon.test.ts`
Expected: FAIL（`src/env/moon` が無い）

- [x] **Step 3: 実装する**

`src/env/moon.ts`:

```ts
import type { TideName } from "../types";

const SYNODIC_MONTH = 29.530588861; // 朔望月（日）
const UNIX_EPOCH_JD = 2440587.5;
const MS_PER_DAY = 86_400_000;
const NOON_JST_UTC_HOUR = 3;

function rad(deg: number): number {
  return (deg * Math.PI) / 180;
}

// k 番目の新月のユリウス日（Meeus『Astronomical Algorithms』49章。主な補正項のみで誤差は数分。TT と UT の差 約70秒は無視）
export function newMoonJd(k: number): number {
  const t = k / 1236.85;
  const e = 1 - 0.002516 * t;
  const m = rad(2.5534 + 29.1053567 * k);
  const mp = rad(201.5643 + 385.81693528 * k);
  const f = rad(160.7108 + 390.67050284 * k);
  const om = rad(124.7746 - 1.56375588 * k);
  const mean = 2451550.09766 + SYNODIC_MONTH * k + 0.00015437 * t * t;
  const correction =
    -0.4072 * Math.sin(mp) +
    0.17241 * e * Math.sin(m) +
    0.01608 * Math.sin(2 * mp) +
    0.01039 * Math.sin(2 * f) +
    0.00739 * e * Math.sin(mp - m) -
    0.00514 * e * Math.sin(mp + m) +
    0.00208 * e * e * Math.sin(2 * m) -
    0.00111 * Math.sin(mp - 2 * f) -
    0.00057 * Math.sin(mp + 2 * f) +
    0.00056 * e * Math.sin(2 * mp + m) -
    0.00042 * Math.sin(3 * mp) +
    0.00042 * e * Math.sin(m + 2 * f) +
    0.00038 * e * Math.sin(m - 2 * f) -
    0.00024 * e * Math.sin(2 * mp - m) -
    0.00017 * Math.sin(om);
  return mean + correction;
}

function noonJstJd(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y ?? NaN, (m ?? NaN) - 1, d ?? NaN, NOON_JST_UTC_HOUR) / MS_PER_DAY + UNIX_EPOCH_JD;
}

// その日の正午（日本時間）の月齢（小数1桁）
export function moonAge(date: string): number {
  const jd = noonJstJd(date);
  if (!Number.isFinite(jd)) throw new Error(`日付の形が正しくない: ${date}`);
  let k = Math.floor((jd - 2451550.09766) / SYNODIC_MONTH);
  while (newMoonJd(k) > jd) k -= 1;
  while (newMoonJd(k + 1) <= jd) k += 1;
  return Math.round((jd - newMoonJd(k)) * 10) / 10;
}

// 月齢（整数部）ごとの潮名。日本水路協会 海洋情報研究センターの方式による目安
// 大潮 0〜2・14〜17・29、中潮 3〜6・12・13・18〜21・27・28、小潮 7〜9・22〜24、長潮 10・25、若潮 11・26
const TIDE_NAMES: readonly TideName[] = [
  "spring", "spring", "spring", "middle", "middle", "middle", "middle", "neap", "neap", "neap",
  "long", "young", "middle", "middle", "spring", "spring", "spring", "spring", "middle", "middle",
  "middle", "middle", "neap", "neap", "neap", "long", "young", "middle", "middle", "spring",
];

export function tideName(age: number): TideName {
  return TIDE_NAMES[Math.min(Math.floor(age), TIDE_NAMES.length - 1)] ?? "spring";
}
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/moon.test.ts`
Expected: 23 passed

- [x] **Step 5: Commit**

```bash
git add src/env/moon.ts tests/env/moon.test.ts
git commit -m "feat: 正午の月齢と潮名（目安）を計算する"
```

---

### Task 6: Open-Meteo Marine（水温・潮流）

**Files:**
- Create: `src/env/marine.ts`
- Test: `tests/env/marine.test.ts`

`ocean_current_direction` は流れていく向き（Open-Meteo の説明: "Direction following the flow of the current"、0° = 北へ）。速さは km/h で返るので m/s に直す。

- [x] **Step 1: 失敗するテストを書く**

`tests/env/marine.test.ts`:

```ts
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

  it("形の違う応答は失敗させる", () => {
    expect(() => parseMarine({ error: true, reason: "x" })).toThrow();
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/marine.test.ts`
Expected: FAIL（`src/env/marine` が無い）

- [x] **Step 3: 実装する**

`src/env/marine.ts`:

```ts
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
  hourly: z.object({
    time: z.array(z.string()),
    sea_surface_temperature: nullableNumbers,
    ocean_current_velocity: nullableNumbers, // km/h
    ocean_current_direction: nullableNumbers, // 流れていく向き（北 0°、時計回り）
  }),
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
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/marine.test.ts`
Expected: 5 passed

- [x] **Step 5: Commit**

```bash
git add src/env/marine.ts tests/env/marine.test.ts
git commit -m "feat: Open-Meteo Marine の水温の日平均と時間ごとの潮流を読む"
```

---

### Task 7: NOAA OISST（水温の穴埋め）

**Files:**
- Create: `src/env/oisst.ts`
- Test: `tests/env/oisst.test.ts`

ERDDAP は `[` `]` を符号化しないと受け付けない。`(` `)` `:` はそのままでよい（2026-10-19 に curl で確認）。範囲外の日付は HTTP 503 になる（`fetchText` で error になる）。

- [x] **Step 1: 失敗するテストを書く**

`tests/env/oisst.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { oisstUrl, parseOisst } from "../../src/env/oisst";
import { loadFixture } from "../helpers";

describe("oisstUrl", () => {
  it("ERDDAP の 32.125, 130.125 の1日分（角かっこだけ符号化）", () => {
    expect(oisstUrl("2021-07-07")).toBe(
      "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.csv?sst%5B(2021-07-07T12:00:00Z)%5D%5B(0.0)%5D%5B(32.125)%5D%5B(130.125)%5D",
    );
  });
});

describe("parseOisst", () => {
  it("3行目の sst を読む", () => {
    expect(parseOisst(loadFixture("env/oisst-2021-07-07.csv"))).toBe(26.85);
  });

  it("NaN（陸の格子など）は null", () => {
    expect(parseOisst("time,zlev,latitude,longitude,sst\nUTC,m,degrees_north,degrees_east,degree_C\n2021-07-07T12:00:00Z,0.0,32.375,130.125,NaN\n")).toBeNull();
  });

  it("データの行が無い・読めない値は失敗させる", () => {
    expect(() => parseOisst("time,sst\nUTC,degree_C\n")).toThrow("データの行が無い");
    expect(() => parseOisst("a\nb\n2021-07-07T12:00:00Z,0.0,32.125,130.125,abc\n")).toThrow("水温を読めない");
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/oisst.test.ts`
Expected: FAIL（`src/env/oisst` が無い）

- [x] **Step 3: 実装する**

`src/env/oisst.ts`:

```ts
const ERDDAP_BASE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.csv";
// 諸浦から約12km。これより北の 32.375 の格子は陸扱いで値が無い
export const OISST_POINT = { lat: 32.125, lon: 130.125 } as const;
const DATA_LINE = 2; // 1行目は列名、2行目は単位

export function oisstUrl(date: string): string {
  const query = `sst[(${date}T12:00:00Z)][(0.0)][(${OISST_POINT.lat})][(${OISST_POINT.lon})]`;
  return `${ERDDAP_BASE}?${query.replace(/\[/g, "%5B").replace(/\]/g, "%5D")}`;
}

// ERDDAP の CSV（time,zlev,latitude,longitude,sst）→ 水温（℃）。値が無ければ null
export function parseOisst(csv: string): number | null {
  const line = csv.split(/\r?\n/)[DATA_LINE];
  if (!line) throw new Error("OISST の CSV にデータの行が無い");
  const sst = line.split(",").at(-1)?.trim() ?? "";
  if (sst === "NaN") return null;
  const n = Number(sst);
  if (sst === "" || !Number.isFinite(n)) throw new Error(`OISST の水温を読めない: "${sst}"`);
  return n;
}
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/oisst.test.ts`
Expected: 4 passed

- [x] **Step 5: Commit**

```bash
git add src/env/oisst.ts tests/env/oisst.test.ts
git commit -m "feat: NOAA OISST の水温を読む（2022-11-22 までの穴埋め用）"
```

---

### Task 8: 取得（200 以外は失敗・間隔・1度だけ）

**Files:**
- Create: `src/env/http.ts`
- Test: `tests/env/http.test.ts`

`FetchLike` は計画①の `src/ingest/blog.ts` のものを使う。ブログ用の `request` はリダイレクトを手で扱うため別にしている。

- [x] **Step 1: 失敗するテストを書く**

`tests/env/http.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";
import { fetchText, memoizedFetchText, throttle } from "../../src/env/http";
import type { FetchLike } from "../../src/ingest/blog";

const okFetch: FetchLike = async (url) => new Response(`body of ${url}`, { status: 200 });

describe("fetchText", () => {
  it("200 なら本文を返す", async () => {
    expect(await fetchText("https://a.example/x", okFetch)).toBe("body of https://a.example/x");
  });

  it("200 以外・接続できないときは URL 付きで失敗させる", async () => {
    await expect(fetchText("https://a.example/x", async () => new Response("", { status: 503 }))).rejects.toThrow("https://a.example/x: HTTP 503");
    await expect(
      fetchText("https://a.example/x", async () => {
        throw new Error("ECONNRESET");
      }),
    ).rejects.toThrow("https://a.example/x に接続できない: ECONNRESET");
  });
});

describe("throttle", () => {
  it("2回目以降の取得の前だけ待つ", async () => {
    const sleep = vi.fn(async () => undefined);
    const fetchFn = throttle(okFetch, sleep, 1000);
    await fetchFn("https://a.example/1");
    expect(sleep).not.toHaveBeenCalled();
    await fetchFn("https://a.example/2");
    await fetchFn("https://a.example/3");
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });
});

describe("memoizedFetchText", () => {
  it("同じ URL は1度だけ取る（失敗も覚える）", async () => {
    const fetchFn = vi.fn(async (url: string) => new Response(url, { status: url.endsWith("bad") ? 500 : 200 }));
    const get = memoizedFetchText(fetchFn);
    expect(await get("https://a.example/1")).toBe("https://a.example/1");
    expect(await get("https://a.example/1")).toBe("https://a.example/1");
    await expect(get("https://a.example/bad")).rejects.toThrow("HTTP 500");
    await expect(get("https://a.example/bad")).rejects.toThrow("HTTP 500");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/http.test.ts`
Expected: FAIL（`src/env/http` が無い）

- [x] **Step 3: 実装する**

`src/env/http.ts`:

```ts
import type { FetchLike } from "../ingest/blog";

const USER_AGENT = "Mozilla/5.0";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 応答が 200 のときだけ本文を返す
export async function fetchText(url: string, fetchFn: FetchLike): Promise<string> {
  let response: Response;
  try {
    response = await fetchFn(url, { headers: { "User-Agent": USER_AGENT } });
  } catch (error: unknown) {
    throw new Error(`${url} に接続できない: ${messageOf(error)}`, { cause: error });
  }
  if (response.status !== 200) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

// 2回目以降の取得の前に intervalMs 待つ（相手のサーバーに負担をかけない）
export function throttle(fetchFn: FetchLike, sleep: (ms: number) => Promise<void>, intervalMs: number): FetchLike {
  let hasFetched = false;
  return async (url, init) => {
    if (hasFetched) await sleep(intervalMs);
    hasFetched = true;
    return fetchFn(url, init);
  };
}

// 同じ URL は1回の実行で1度だけ取る（1か月分・1年分のページを日ごとに取り直さない）
export function memoizedFetchText(fetchFn: FetchLike): (url: string) => Promise<string> {
  const cache = new Map<string, Promise<string>>();
  return (url) => {
    const cached = cache.get(url);
    if (cached) return cached;
    const pending = fetchText(url, fetchFn);
    cache.set(url, pending);
    return pending;
  };
}
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/http.test.ts`
Expected: 4 passed

- [x] **Step 5: Commit**

```bash
git add src/env/http.ts tests/env/http.test.ts
git commit -m "feat: 環境データの取得で間隔を空け、同じページを1度だけ取る"
```

---

### Task 9: 取る日の決め方

**Files:**
- Create: `src/env/plan.ts`, `tests/env/fixtures.ts`
- Test: `tests/env/plan.test.ts`

- [x] **Step 1: テスト用の EnvDayFile と、失敗するテストを書く**

`tests/env/fixtures.ts`:

```ts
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
```

`tests/env/plan.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { errorMessages, jstDate, needsFetch, planEnvDates } from "../../src/env/plan";
import { envDay } from "./fixtures";

const TODAY = "2026-06-23";

describe("jstDate", () => {
  it("日本時間の日付（UTC 15:00 で日付が変わる）", () => {
    expect(jstDate(new Date("2026-06-22T14:59:00Z"))).toBe("2026-06-22");
    expect(jstDate(new Date("2026-06-22T15:00:00Z"))).toBe("2026-06-23");
  });
});

describe("errorMessages", () => {
  it("error のデータ源だけを日付と名前付きで返す", () => {
    const day = envDay("2026-06-01", {
      tide: { status: "error", message: "潮位推算 阿久根: HTTP 503", data: null },
      current: { status: "missing", message: "潮流の値が無い", data: null },
    });
    expect(errorMessages(day)).toEqual(["2026-06-01 tide: 潮位推算 阿久根: HTTP 503"]);
  });
});

describe("needsFetch", () => {
  it("ファイルが無い日は取る", () => {
    expect(needsFetch(undefined, "2021-07-07", TODAY)).toBe(true);
  });

  it("直近3日（今日を含む）は取り直し、それより前は取り直さない", () => {
    expect(needsFetch(envDay("2026-06-21"), "2026-06-21", TODAY)).toBe(true);
    expect(needsFetch(envDay("2026-06-20"), "2026-06-20", TODAY)).toBe(false);
  });

  it("前回 error のデータ源がある日は取り直す。missing だけなら取り直さない", () => {
    const failed = envDay("2026-06-01", { wind: { status: "error", message: "x", data: null } });
    const missing = envDay("2021-07-07", { current: { status: "missing", message: "x", data: null } });
    expect(needsFetch(failed, "2026-06-01", TODAY)).toBe(true);
    expect(needsFetch(missing, "2021-07-07", TODAY)).toBe(false);
  });
});

describe("planEnvDates", () => {
  it("取る日を古い順に返す", () => {
    const existing = new Map([["2026-06-01", envDay("2026-06-01")]]);
    expect(planEnvDates(["2026-06-22", "2026-06-01", "2021-07-07"], existing, TODAY)).toEqual(["2021-07-07", "2026-06-22"]);
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/plan.test.ts`
Expected: FAIL（`src/env/plan` が無い）

- [x] **Step 3: 実装する**

`src/env/plan.ts`:

```ts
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
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/plan.test.ts`
Expected: 6 passed

- [x] **Step 5: Commit**

```bash
git add src/env/plan.ts tests/env/fixtures.ts tests/env/plan.test.ts
git commit -m "feat: 環境データを取る日を決める（無い日・直近3日・前回の失敗）"
```

---

### Task 10: 観測日の一覧と data/env/ の読み書き

**Files:**
- Modify: `src/ingest/files.ts`（`readRaw` の前に `listObservationDates` を追加）
- Modify: `tests/ingest/files.test.ts`（import と末尾）
- Create: `src/env/files.ts`
- Test: `tests/env/files.test.ts`

- [x] **Step 1: 失敗するテストを書く**

`tests/ingest/files.test.ts` の import に `listObservationDates` を足す:

```ts
import { dataPaths, listObservationDates, listRawEntryNos, rawFileName, readRaw, writeOutputs, writeRaw } from "../../src/ingest/files";
```

同じファイルの末尾に追加する:

```ts
describe("listObservationDates", () => {
  it("日別ファイルの日付を古い順に返し、ほかのファイルは無視する。フォルダが無ければ空", async () => {
    const dir = dataPaths(dataDir).observationsDir;
    expect(await listObservationDates(dir)).toEqual([]);
    await mkdir(dir, { recursive: true });
    await Promise.all(["2026-06-22.json", "2021-07-07.json", "index.json", "2026-06-21.txt"].map((name) => writeFile(join(dir, name), "{}")));
    expect(await listObservationDates(dir)).toEqual(["2021-07-07", "2026-06-22"]);
  });
});
```

`tests/env/files.test.ts`:

```ts
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { envDir, readEnvDays, writeEnvDay } from "../../src/env/files";
import { envDay } from "./fixtures";

let dataDir = "";

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "red-tide-env-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe("env files", () => {
  it("書いた日を読み戻せる。フォルダが無ければ空", async () => {
    const dir = envDir(dataDir);
    expect((await readEnvDays(dir)).size).toBe(0);
    await writeEnvDay(dir, envDay("2026-06-22"));
    expect(await readFile(join(dir, "2026-06-22.json"), "utf8")).toMatch(/^\{\n {2}"date": "2026-06-22",[\s\S]*\}\n$/);
    expect((await readEnvDays(dir)).get("2026-06-22")).toEqual(envDay("2026-06-22"));
  });

  it("日付の形が正しくなければ書かない", async () => {
    await expect(writeEnvDay(envDir(dataDir), envDay("../x"))).rejects.toThrow("日付の形が正しくない");
  });

  it("壊れたファイルはファイル名付きで失敗させる。日付名でないファイルは無視する", async () => {
    const dir = envDir(dataDir);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "memo.txt"), "x");
    expect((await readEnvDays(dir)).size).toBe(0);
    await writeFile(join(dir, "2026-06-22.json"), "{");
    await expect(readEnvDays(dir)).rejects.toThrow("2026-06-22.json を読めない");
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/ingest/files.test.ts tests/env/files.test.ts`
Expected: FAIL（`listObservationDates` と `src/env/files` が無い）

- [x] **Step 3: 実装する**

`src/ingest/files.ts` の `export async function readRaw(` の直前に追加する（`listFiles` と `DAY_FILE` は同じファイルにある）:

```ts
// 日別ファイルがある観測日（古い順）
export async function listObservationDates(observationsDir: string): Promise<string[]> {
  const names = await listFiles(observationsDir);
  return names
    .filter((name) => DAY_FILE.test(name))
    .map((name) => name.slice(0, -".json".length))
    .sort();
}
```

`src/env/files.ts`:

```ts
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { EnvDayFile } from "../types";

const ENV_FILE = /^(\d{4}-\d{2}-\d{2})\.json$/;

export function envDir(dataDir: string): string {
  return join(dataDir, "env");
}

async function listNames(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

// 保存済みの環境データ（日付 → 中身）。壊れたファイルは名前を付けて失敗させる
export async function readEnvDays(dir: string): Promise<ReadonlyMap<string, EnvDayFile>> {
  const names = (await listNames(dir)).filter((name) => ENV_FILE.test(name));
  const entries = await Promise.all(
    names.map(async (name): Promise<[string, EnvDayFile]> => {
      const path = join(dir, name);
      try {
        return [name.slice(0, -".json".length), JSON.parse(await readFile(path, "utf8")) as EnvDayFile];
      } catch (error: unknown) {
        throw new Error(`${path} を読めない: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }),
  );
  return new Map(entries);
}

export async function writeEnvDay(dir: string, day: EnvDayFile): Promise<void> {
  if (!ENV_FILE.test(`${day.date}.json`)) throw new Error(`日付の形が正しくない: ${day.date}`);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${day.date}.json`), `${JSON.stringify(day, null, 2)}\n`, "utf8");
}
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/ingest/files.test.ts tests/env/files.test.ts`
Expected: すべて passed（`tests/env/files.test.ts` は 3 件）

- [x] **Step 5: Commit**

```bash
git add src/ingest/files.ts tests/ingest/files.test.ts src/env/files.ts tests/env/files.test.ts
git commit -m "feat: 観測日の一覧と環境データのファイルの読み書き"
```

---

### Task 11: 1日分を集める

**Files:**
- Create: `src/env/collect.ts`, `tests/env/sources.ts`
- Test: `tests/env/collect.test.ts`

データ源ごとの扱い:

| データ源 | error（取り直す） | missing（取り直さない） |
|---|---|---|
| アメダス日ごと | 取れない、表が無い | その日の行が無い、全部 null |
| アメダス時間ごと | 取れない、表が無い | 使える時間が 20 時間未満 |
| 潮位推算 | 取れない、行が1つも無い、数字でない欄 | その日の行が無い |
| Open-Meteo | 取れない、形が違う（水温・潮流とも error） | 潮流の値が無い |
| OISST（Open-Meteo に水温が無い日だけ） | 取れない、読めない | NaN |

- [x] **Step 1: 保存済みの応答の対応表と、失敗するテストを書く**

`tests/env/sources.ts`:

```ts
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
```

`tests/env/collect.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { dailyUrl, hourlyUrl } from "../../src/env/amedas";
import { collectEnvDay, type GetText } from "../../src/env/collect";
import { marineUrl } from "../../src/env/marine";
import { oisstUrl } from "../../src/env/oisst";
import { savedResponses } from "./sources";

const FETCHED_AT = "2026-06-23T10:00:00.000Z";

function getFrom(responses: ReadonlyMap<string, string>): GetText {
  return async (url) => {
    const body = responses.get(url);
    if (body === undefined) throw new Error(`${url}: HTTP 404`);
    return body;
  };
}

describe("collectEnvDay", () => {
  it("全データ源が取れた日", async () => {
    const day = await collectEnvDay("2026-06-22", getFrom(savedResponses()), FETCHED_AT);
    expect(day.date).toBe("2026-06-22");
    expect(day.fetchedAt).toBe(FETCHED_AT);
    expect(day.moon).toEqual({ age: 7, tideName: "neap" });
    expect(day.weather).toEqual({
      status: "ok",
      message: null,
      data: { airTempMean: 23, airTempMax: 26.1, airTempMin: 21.2, precipitationMm: 2, sunshineHours: 1.6 },
    });
    expect(day.wind.data).toEqual({ u: -2.01, v: -1.61, meanSpeed: 2.8, hours: 24 });
    expect(day.tide.data?.rangeCm).toBe(127);
    expect(day.seaTemp).toEqual({ status: "ok", message: null, data: { celsius: 25.07, source: "open-meteo" } });
    expect(day.current.data?.hourly).toHaveLength(24);
  });

  it("Open-Meteo に水温が無い日は OISST で埋め、潮流は missing", async () => {
    const day = await collectEnvDay("2021-07-07", getFrom(savedResponses()), FETCHED_AT);
    expect(day.seaTemp).toEqual({ status: "ok", message: null, data: { celsius: 26.85, source: "oisst" } });
    expect(day.current).toEqual({ status: "missing", message: "潮流の値が無い（Open-Meteo は 2022-01-01 から）", data: null });
  });

  it("取れないデータ源だけ error にし、他は保存する", async () => {
    const responses = new Map(savedResponses());
    responses.delete(hourlyUrl("2026-06-22"));
    responses.delete(marineUrl("2026-06-22"));
    const day = await collectEnvDay("2026-06-22", getFrom(responses), FETCHED_AT);
    expect(day.weather.status).toBe("ok");
    expect(day.tide.status).toBe("ok");
    expect(day.wind).toEqual({ status: "error", message: `アメダス阿久根（時間ごと）: ${hourlyUrl("2026-06-22")}: HTTP 404`, data: null });
    expect(day.seaTemp.status).toBe("error");
    expect(day.current.message).toBe(`Open-Meteo Marine: ${marineUrl("2026-06-22")}: HTTP 404`);
  });

  it("ページは取れたが表が無いときは error、その日の値が無いときは missing", async () => {
    const responses = new Map(savedResponses());
    responses.set(hourlyUrl("2026-06-22"), "<html>メンテナンス中</html>");
    const day = await collectEnvDay("2026-06-22", getFrom(responses), FETCHED_AT);
    expect(day.wind.message).toBe("アメダス阿久根（時間ごと）: 時間ごとの表が見つからない");
    // 2026-07-01 は 6月のページにも 2026 年の潮位表にもあるが、7月の日ごとのページは無い
    const july = await collectEnvDay("2026-07-01", getFrom(savedResponses()), FETCHED_AT);
    expect(july.weather.status).toBe("error");
    expect(july.tide.status).toBe("ok");
    // ページに 31 日の行が無ければ missing（6月のページは 30 行）
    const noRow = new Map(savedResponses());
    noRow.set(dailyUrl(2026, 7), noRow.get(dailyUrl(2026, 6)) ?? "");
    expect((await collectEnvDay("2026-07-31", getFrom(noRow), FETCHED_AT)).weather).toEqual({ status: "missing", message: "この日の値が無い", data: null });
  });

  it("OISST も値が無ければ missing、OISST が取れなければ error", async () => {
    const nan = new Map(savedResponses());
    nan.set(oisstUrl("2021-07-07"), "time,sst\nUTC,degree_C\n2021-07-07T12:00:00Z,0.0,32.125,130.125,NaN\n");
    expect((await collectEnvDay("2021-07-07", getFrom(nan), FETCHED_AT)).seaTemp.status).toBe("missing");
    const gone = new Map(savedResponses());
    gone.delete(oisstUrl("2021-07-07"));
    expect((await collectEnvDay("2021-07-07", getFrom(gone), FETCHED_AT)).seaTemp.status).toBe("error");
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/collect.test.ts`
Expected: FAIL（`src/env/collect` が無い）

- [x] **Step 3: 実装する**

`src/env/collect.ts`:

```ts
import type { CurrentDay, EnvDayFile, EnvSection, SeaTempDay, TideDay, WeatherDay, WindDay } from "../types";
import { dailyUrl, hourlyUrl, parseDaily, parseHourlyWind, windVector } from "./amedas";
import { marineUrl, parseMarine, type MarineDay } from "./marine";
import { moonAge, tideName } from "./moon";
import { oisstUrl, parseOisst } from "./oisst";
import { parseTideYear, tideUrl } from "./tide";

export type GetText = (url: string) => Promise<string>;

function ok<T>(data: T): EnvSection<T> {
  return { status: "ok", message: null, data };
}

function missing<T>(message: string): EnvSection<T> {
  return { status: "missing", message, data: null };
}

function failed<T>(message: string): EnvSection<T> {
  return { status: "error", message, data: null };
}

// データ源ごとに失敗を閉じ込める（1つ取れなくても他は保存する）
async function guard<T>(label: string, work: () => Promise<EnvSection<T>>): Promise<EnvSection<T>> {
  try {
    return await work();
  } catch (error: unknown) {
    return failed(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function yearMonth(date: string): [number, number] {
  const [year, month] = date.split("-").map(Number);
  return [year ?? NaN, month ?? NaN];
}

function weatherSection(date: string, get: GetText): Promise<EnvSection<WeatherDay>> {
  return guard("アメダス阿久根（日ごと）", async () => {
    const [year, month] = yearMonth(date);
    const days = parseDaily(await get(dailyUrl(year, month)), year, month);
    if (days.size === 0) throw new Error("日ごとの表が見つからない");
    const day = days.get(date);
    return day && Object.values(day).some((v) => v !== null) ? ok(day) : missing("この日の値が無い");
  });
}

function windSection(date: string, get: GetText): Promise<EnvSection<WindDay>> {
  return guard("アメダス阿久根（時間ごと）", async () => {
    const hours = parseHourlyWind(await get(hourlyUrl(date)));
    if (hours.length === 0) throw new Error("時間ごとの表が見つからない");
    const wind = windVector(hours);
    return wind ? ok(wind) : missing("風の値がある時間が足りない");
  });
}

function tideSection(date: string, get: GetText): Promise<EnvSection<TideDay>> {
  return guard("潮位推算 阿久根", async () => {
    const days = parseTideYear(await get(tideUrl(yearMonth(date)[0])));
    if (days.size === 0) throw new Error("潮位表の行が見つからない");
    const day = days.get(date);
    return day ? ok(day) : missing("この日の行が無い");
  });
}

interface SeaSections {
  seaTemp: EnvSection<SeaTempDay>;
  current: EnvSection<CurrentDay>;
}

// Open-Meteo に水温が無い日（2022-11-22 まで）は NOAA OISST で埋める
function oisstSection(date: string, get: GetText): Promise<EnvSection<SeaTempDay>> {
  return guard("NOAA OISST", async () => {
    const celsius = parseOisst(await get(oisstUrl(date)));
    return celsius === null ? missing("Open-Meteo・OISST とも水温が無い") : ok({ celsius, source: "oisst" });
  });
}

async function seaSections(date: string, get: GetText): Promise<SeaSections> {
  let marine: MarineDay;
  try {
    marine = parseMarine(JSON.parse(await get(marineUrl(date))));
  } catch (error: unknown) {
    const message = `Open-Meteo Marine: ${error instanceof Error ? error.message : String(error)}`;
    return { seaTemp: failed(message), current: failed(message) };
  }
  const seaTemp =
    marine.seaTemp === null ? await oisstSection(date, get) : ok<SeaTempDay>({ celsius: marine.seaTemp, source: "open-meteo" });
  const current =
    marine.currents.length > 0 ? ok({ hourly: marine.currents }) : missing<CurrentDay>("潮流の値が無い（Open-Meteo は 2022-01-01 から）");
  return { seaTemp, current };
}

// 1日分の環境データを集める。取得は順番に行う（get が間隔を空ける）
export async function collectEnvDay(date: string, get: GetText, fetchedAt: string): Promise<EnvDayFile> {
  const age = moonAge(date);
  const weather = await weatherSection(date, get);
  const wind = await windSection(date, get);
  const tide = await tideSection(date, get);
  const { seaTemp, current } = await seaSections(date, get);
  return { date, fetchedAt, moon: { age, tideName: tideName(age) }, weather, wind, tide, seaTemp, current };
}
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/collect.test.ts`
Expected: 5 passed

- [x] **Step 5: Commit**

```bash
git add src/env/collect.ts tests/env/sources.ts tests/env/collect.test.ts
git commit -m "feat: 1日分の環境データをデータ源ごとに集める"
```

---

### Task 12: 観測日ごとに集めて保存する

**Files:**
- Create: `src/env/run.ts`
- Test: `tests/env/run.test.ts`

- [x] **Step 1: 失敗するテストを書く**

`tests/env/run.test.ts`:

```ts
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyUrl } from "../../src/env/amedas";
import { envDir, writeEnvDay } from "../../src/env/files";
import { runEnv, type EnvDeps } from "../../src/env/run";
import type { FetchLike } from "../../src/ingest/blog";
import { dataPaths } from "../../src/ingest/files";
import type { EnvDayFile } from "../../src/types";
import { envDay } from "./fixtures";
import { savedResponses } from "./sources";

let dataDir = "";

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "red-tide-env-"));
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

async function addObservationDays(dates: readonly string[]): Promise<void> {
  const dir = dataPaths(dataDir).observationsDir;
  await mkdir(dir, { recursive: true });
  await Promise.all(dates.map((date) => writeFile(join(dir, `${date}.json`), "{}")));
}

function fakeFetch(responses: ReadonlyMap<string, string>): FetchLike & { urls: string[] } {
  const urls: string[] = [];
  const fetchFn = async (url: string): Promise<Response> => {
    urls.push(url);
    const body = responses.get(url);
    return body === undefined ? new Response("", { status: 404 }) : new Response(body, { status: 200 });
  };
  return Object.assign(fetchFn, { urls });
}

function deps(fetchFn: FetchLike, overrides: Partial<EnvDeps> = {}): EnvDeps {
  return {
    fetchFn,
    dataDir,
    now: () => new Date("2026-06-23T10:00:00Z"),
    sleep: async () => undefined,
    log: () => undefined,
    ...overrides,
  };
}

async function readDay(date: string): Promise<EnvDayFile> {
  return JSON.parse(await readFile(join(envDir(dataDir), `${date}.json`), "utf8")) as EnvDayFile;
}

describe("runEnv", () => {
  it("観測日ごとに環境データを保存し、同じページは1度だけ取って、取得の間に1秒待つ", async () => {
    await addObservationDays(["2021-07-07", "2026-06-22"]);
    const responses = new Map(savedResponses());
    responses.set(dailyUrl(2021, 7), responses.get(dailyUrl(2026, 6)) ?? ""); // 2021-07-07 の行は無い → missing
    const fetchFn = fakeFetch(responses);
    const sleep = vi.fn(async () => undefined);
    const result = await runEnv(deps(fetchFn, { sleep }));

    expect(result.written).toEqual(["2021-07-07", "2026-06-22"]);
    expect((await readDay("2026-06-22")).seaTemp.data).toEqual({ celsius: 25.07, source: "open-meteo" });
    expect((await readDay("2021-07-07")).seaTemp.data).toEqual({ celsius: 26.85, source: "oisst" });
    expect(new Set(fetchFn.urls).size).toBe(fetchFn.urls.length);
    expect(sleep).toHaveBeenCalledTimes(fetchFn.urls.length - 1);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("取れなかったデータ源を errors に返し、ログに出す", async () => {
    await addObservationDays(["2021-07-07"]); // 2021 年の潮位表と時間ごとのページは保存していない
    const log = vi.fn();
    const result = await runEnv(deps(fakeFetch(savedResponses()), { log }));
    expect(result.errors.map((m) => m.split(":")[0])).toEqual(["2021-07-07 weather", "2021-07-07 wind", "2021-07-07 tide"]);
    expect(log).toHaveBeenCalledWith(result.errors[0]);
  });

  it("取得済みで error の無い古い日は取り直さない", async () => {
    await addObservationDays(["2026-06-01"]);
    await writeEnvDay(envDir(dataDir), envDay("2026-06-01"));
    const fetchFn = fakeFetch(savedResponses());
    const result = await runEnv(deps(fetchFn));
    expect(result).toEqual({ written: [], errors: [] });
    expect(fetchFn.urls).toEqual([]);
    expect(await readdir(envDir(dataDir))).toEqual(["2026-06-01.json"]);
  });

  it("観測日が無ければ何もしない", async () => {
    expect(await runEnv(deps(fakeFetch(new Map())))).toEqual({ written: [], errors: [] });
  });
});
```

- [x] **Step 2: 失敗を確かめる**

Run: `npx vitest run tests/env/run.test.ts`
Expected: FAIL（`src/env/run` が無い）

- [x] **Step 3: 実装する**

`src/env/run.ts`:

```ts
import type { FetchLike } from "../ingest/blog";
import { dataPaths, listObservationDates } from "../ingest/files";
import { collectEnvDay } from "./collect";
import { envDir, readEnvDays, writeEnvDay } from "./files";
import { memoizedFetchText, throttle } from "./http";
import { errorMessages, jstDate, planEnvDates } from "./plan";

export interface EnvDeps {
  fetchFn: FetchLike;
  dataDir: string;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  log: (message: string) => void;
}

export interface EnvResult {
  written: string[];
  errors: string[];
}

const REQUEST_INTERVAL_MS = 1000; // どのデータ源にも1秒に1件

// 観測日ごとに環境データを取って data/env/YYYY-MM-DD.json に保存する。1日ずつ書くので途中で止まっても続きから取れる
export async function runEnv(deps: EnvDeps): Promise<EnvResult> {
  const dates = await listObservationDates(dataPaths(deps.dataDir).observationsDir);
  const dir = envDir(deps.dataDir);
  const targets = planEnvDates(dates, await readEnvDays(dir), jstDate(deps.now()));
  deps.log(`観測日 ${dates.length} 日、環境データを取る日 ${targets.length} 日`);
  const get = memoizedFetchText(throttle(deps.fetchFn, deps.sleep, REQUEST_INTERVAL_MS));
  let result: EnvResult = { written: [], errors: [] };
  for (const date of targets) {
    const day = await collectEnvDay(date, get, deps.now().toISOString());
    await writeEnvDay(dir, day);
    const errors = errorMessages(day);
    errors.forEach((message) => deps.log(message));
    result = { written: [...result.written, date], errors: [...result.errors, ...errors] };
  }
  return result;
}
```

- [x] **Step 4: パスを確かめる**

Run: `npx vitest run tests/env/run.test.ts`
Expected: 4 passed

- [x] **Step 5: 全体の確認**

Run: `npm run typecheck && npx vitest run --coverage`
Expected: 型エラーなし。全テスト passed。`All files` の各値が 80% 以上（`src/env/cli.ts` は Task 13 まで無い）

- [x] **Step 6: Commit**

```bash
git add src/env/run.ts tests/env/run.test.ts
git commit -m "feat: 観測日ごとに環境データを取って保存する"
```

---

### Task 13: npm run env と GitHub Actions

**Files:**
- Create: `src/env/cli.ts`
- Modify: `package.json`（scripts）、`vitest.config.ts`（coverage.exclude）、`.github/workflows/ingest.yml`

- [x] **Step 1: 入口を作る**

`src/env/cli.ts`:

```ts
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { runEnv } from "./run";

const REQUEST_TIMEOUT_MS = 30_000; // 応答のないリクエストで止まらないようにする
// IPv4 の接続を待つ時間。既定の 250ms では、日本からドイツの Open-Meteo への接続（約 340ms）を待たずに
// IPv6 に切り替え、IPv6 が使えない回線では失敗する（2026-10-19 確認）
const IPV4_ATTEMPT_TIMEOUT_MS = 2000;

setDefaultAutoSelectFamilyAttemptTimeout(IPV4_ATTEMPT_TIMEOUT_MS);

const log = (message: string): void => {
  process.stdout.write(`${message}\n`);
};

try {
  const result = await runEnv({
    fetchFn: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
    dataDir: join(process.cwd(), "data"),
    now: () => new Date(),
    sleep: async (ms) => {
      await sleep(ms);
    },
    log,
  });
  log(`保存 ${result.written.length} 日、取れなかったデータ ${result.errors.length} 件`);
  if (result.errors.length > 0) process.exitCode = 1;
} catch (error: unknown) {
  process.stderr.write(`環境データの取得に失敗: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  process.exitCode = 1;
}
```

- [x] **Step 2: スクリプトとカバレッジの設定**

`package.json` の `"scripts"` の `"ingest"` の次の行に追加する:

```json
    "env": "tsx src/env/cli.ts",
```

`vitest.config.ts` の `exclude` を変える（入口はテストしない。計画①の `src/ingest/cli.ts` と同じ扱い）:

```ts
      exclude: ["src/ingest/cli.ts", "src/env/cli.ts"],
```

- [x] **Step 3: Actions に環境データ取得の段を足す**

`.github/workflows/ingest.yml` を次の内容にする（変更点: `timeout-minutes` 20 → 30、「環境データ取得」の段、commit のメッセージ、失敗の通知の条件）:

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
    timeout-minutes: 30 # 環境データの初回（約460件を1秒間隔）を含めても収まるように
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
      - name: 環境データ取得
        id: env
        continue-on-error: true # 取れなかったデータ源があっても、取れた分は commit する
        run: npm run env
      - name: データを commit
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          if [ -d data ]; then git add data; fi
          if git diff --cached --quiet; then
            echo "変更なし"
          else
            git commit -m "data: ブログ取り込み・環境データ $(TZ=Asia/Tokyo date +%F)"
            git pull --rebase origin "${GITHUB_REF_NAME}"
            git push
          fi
      - name: 取り込みの失敗を通知（GitHub の失敗メール）
        if: always() && (steps.ingest.outcome == 'failure' || steps.env.outcome == 'failure')
        run: exit 1
```

- [x] **Step 4: 確認**

Run: `npm run typecheck && npx vitest run --coverage`
Expected: 型エラーなし。全テスト passed。カバレッジ 80% 以上

- [x] **Step 5: Commit**

```bash
git add src/env/cli.ts package.json vitest.config.ts .github/workflows/ingest.yml
git commit -m "feat: npm run env を追加し、毎日の取り込みで環境データも取る"
```

---

### Task 14: 初回取得と設計書の更新

**Files:**
- Create: `data/env/*.json`（196 日分）
- Modify: `docs/superpowers/specs/2026-10-15-akashio-app-design.md`（4章・5章・10章）

- [x] **Step 1: 初回取得**

約 460 件（アメダス日ごと 16、時間ごと 196、潮位 6、Open-Meteo 196、OISST 43）を1秒間隔で取るので、8 分ほどかかる。

Run: `npm run env`
Expected: 最後の行が `保存 196 日、取れなかったデータ 0 件`。error があった場合は、表示された URL を確かめ、一時的なものならもう一度 `npm run env` を実行する（error の日だけ取り直す）

- [x] **Step 2: 中身を確かめる**

Run:

```bash
node -e '
const fs = require("fs");
const days = fs.readdirSync("data/env").map((f) => JSON.parse(fs.readFileSync(`data/env/${f}`, "utf8")));
const keys = ["weather", "wind", "tide", "seaTemp", "current"];
for (const k of keys) {
  const count = {};
  days.forEach((d) => { count[d[k].status] = (count[d[k].status] ?? 0) + 1; });
  console.log(k, JSON.stringify(count));
}
const src = {};
days.forEach((d) => { if (d.seaTemp.data) src[d.seaTemp.data.source] = (src[d.seaTemp.data.source] ?? 0) + 1; });
console.log("seaTemp source", JSON.stringify(src));
'
```

Expected（調査の結果から見込んだ数）:
- `weather`・`wind`・`tide`・`seaTemp` はすべて `ok` 196
- `current` は `ok` 175、`missing` 21（2022-01-01 より前）
- `seaTemp source` は `open-meteo` 153、`oisst` 43

数が違う場合は、`missing` の日の `message` を見て理由を確かめてから進める

- [x] **Step 3: 回帰がないことを確かめる**

Run: `npm test && npm run corpus:check`
Expected: どちらも成功（環境データは観測データに影響しない）

- [x] **Step 4: 設計書を更新する**

`docs/superpowers/specs/2026-10-15-akashio-app-design.md`:

4章「保存場所」の `data/env/YYYY-MM-DD.json` の行を次にする:

```
data/env/YYYY-MM-DD.json      観測日ごとの環境データ（5章「保存する形」）。npm run env が作る
```

5章の「### 欠ける期間」の節の後に追加する:

````markdown
### 保存する形（`src/types.ts` の `EnvDayFile`）

```
date, fetchedAt
moon     { age, tideName }                         正午の月齢と潮名（spring 大潮 / middle 中潮 / neap 小潮 / long 長潮 / young 若潮。目安）
weather  { status, message, data: { airTempMean, airTempMax, airTempMin, precipitationMm, sunshineHours } }
wind     { status, message, data: { u, v, meanSpeed, hours } }   日平均の風ベクトル（風が吹いていく向き、m/s）
tide     { status, message, data: { hourlyCm[24], highs[], lows[], rangeCm } }
seaTemp  { status, message, data: { celsius, source: "open-meteo" | "oisst" } }
current  { status, message, data: { hourly: [{ hour, speedMs, towardDeg }] } }   流れていく向き
```

- `status`: `ok` / `missing`（データ源にその日の値が無い）/ `error`（取得・解析に失敗）
- 取る日: ファイルが無い観測日、直近3日（今日を含む）、前回 `error` があった日。どのデータ源にも1秒に1件
- 潮名は正午（日本時間）の月齢の整数部から決める（大潮 0〜2・14〜17・29、中潮 3〜6・12・13・18〜21・27・28、小潮 7〜9・22〜24、長潮 10・25、若潮 11・26。日本水路協会 海洋情報研究センターの方式による目安）
````

10章「運用」の「作り直し」の行の次に追加する:

```markdown
- **環境データ**: `npm run env` が観測日ごとの環境データを取って `data/env/` に保存する（毎日の取り込みのあとに Actions が実行）。取り直したい日はそのファイルを消してから実行する
```

- [x] **Step 5: Commit**

```bash
git add data/env docs/superpowers/specs/2026-10-15-akashio-app-design.md
git commit -m "data: 196 観測日の環境データを初めて取得し、設計書に保存の形を書く"
```

---

## 申し送り（この計画の後）

- **似た過去日（findSimilar）**: `wind.data.u/v`、`tide.data.rangeCm`・`moon.tideName`、`weather.data.airTempMean`、`seaTemp.data.celsius` を使う。`missing`・`error` の項目は設計書 7章のとおり除いて重みを計算し直す
- **画面（計画③）**: 水温・潮流は「推定値」と明記し、水温は `source` が `oisst` のとき「衛星などによる推定（約12km 離れた地点）」と添える。潮流の矢印は観測時刻に近い `current.data.hourly` を使う
- 観測日が消えた場合（ブログの記事の削除）、`data/env/` のその日のファイルは残る。似た過去日は観測のある日だけを候補にするので害は無いが、気になれば計画④で片付けの処理を足す
