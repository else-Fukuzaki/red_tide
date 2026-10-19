// 取り込み処理と画面で共有する JSON の形

export type Species = "chattonella" | "karenia" | "cochlodinium" | "unknown";
export type Category = "offshore" | "fisher" | "unknown";
export type Depth = number | "bottom";
export type Trend = "up" | "flat" | "down" | null;
export type Level = "none" | "advisory" | "warning";
export type ObservationStatus = "ok" | "needs_review";

export interface DepthValue {
  depth: Depth;
  value: number | null; // null = 欠測
}

export interface Observation {
  date: string; // YYYY-MM-DD
  time: string | null; // "12:45" / "6:00~7:00"
  station: string | null;
  category: Category;
  species: Species;
  depths: DepthValue[];
  depthsAssumed: boolean; // 深さを値の数から推定した（宣言が無い、または宣言より値が少なく標準の深さを当てた）
  trend: Trend; // ブログに書かれた昨日比の矢印
  status: ObservationStatus;
  reviewReason: string | null;
  raw: string;
  sourceUrl: string;
}

export interface ParsedEntry {
  entryNo: number;
  date: string;
  title: string;
  sourceUrl: string;
  comment: string[];
  bodyLineCount: number;
  observations: Observation[];
}

export interface JudgedDepthValue extends DepthValue {
  level: Level | null; // 欠測なら null
}

export interface JudgedObservation extends Omit<Observation, "depths"> {
  depths: JudgedDepthValue[];
  level: Level | null; // 要確認・全層欠測なら null
}

export interface DayEntry {
  entryNo: number;
  title: string;
  sourceUrl: string;
  comment: string[];
}

export interface DaySummary {
  date: string;
  maxLevel: Level | null;
  recordCount: number;
  reviewCount: number;
}

export interface DayFile {
  date: string;
  entries: DayEntry[];
  observations: JudgedObservation[];
  summary: DaySummary;
}

export interface IndexFile {
  generatedAt: string; // ISO 8601
  latestDate: string | null;
  dates: DaySummary[]; // 新しい順
}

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
