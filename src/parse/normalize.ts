// 1行の表記ゆれをそろえる。NFKC で半角カナ・全角英数・全角括弧などを統一し、
// NFKC で変わらないダッシュ類と波ダッシュは個別に置き換える。
const DASHES = /[‐-―−]/g; // ‐ ‑ ‒ – — ― −
const WAVE_DASHES = /[〜∼]/g;
const SPACES = /\s+/g;

export function normalizeLine(line: string): string {
  return line
    .normalize("NFKC")
    .replace(DASHES, "-")
    .replace(WAVE_DASHES, "~")
    .replace(SPACES, " ")
    .trim();
}

export function normalizeStation(name: string, replacements: ReadonlyArray<readonly [string, string]>): string {
  const compact = name.replace(SPACES, "");
  return replacements.reduce((acc, [from, to]) => acc.split(from).join(to), compact);
}
