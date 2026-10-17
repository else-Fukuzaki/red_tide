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
