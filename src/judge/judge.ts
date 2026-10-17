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
