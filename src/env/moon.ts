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
