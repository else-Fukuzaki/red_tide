// 小数2桁に丸める。-0 は 0 にする（JSON で "-0" と書かれないように）
export function round2(n: number): number {
  const rounded = Math.round(n * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}
