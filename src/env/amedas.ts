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

// 風向の欄にも数値と同じ印が付く（上の「値欄の情報」と同じ扱い）。")" は印を外して使い、"]"・"×"・"#"・"///" は使えないので空にする
export function parseDirection(cell: string): string {
  if (/[\]×#]|\/\/\//.test(cell)) return "";
  return cell.replace(/\s*\)$/, "");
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
    .map((cells) => ({ hour: Number(cells[0]), speed: parseValue(cells[HOURLY_SPEED] ?? ""), direction: parseDirection(cells[HOURLY_DIRECTION] ?? "") }));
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
