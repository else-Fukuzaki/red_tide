import type { Category, Depth, DepthValue, Observation, ParsedEntry, Species } from "../types";
import { parseCategoryHeading, parseDepthDeclaration, parseSpeciesDeclaration, type SpeciesDeclaration } from "./declarations";
import { extractBody } from "./extractBody";
import {
  parseContinuation,
  parseDataLine,
  parseTimeLine,
  parseUnreadableLine,
  type DataLine,
  type UnreadableLine,
  type ValueGroup,
} from "./lines";
import { normalizeLine, normalizeStation } from "./normalize";
import { assignDepths, mergeDepths } from "./values";

export interface ParseOptions {
  entryNo: number;
  sourceUrl: string;
  stationReplacements?: ReadonlyArray<readonly [string, string]>;
}

// 記事の上から順に持ち越す状態。種と深さは再宣言されるまで有効。
interface ParseState {
  started: boolean; // 最初の構造行（宣言・時刻・データ）を過ぎたか
  category: Category;
  species: SpeciesDeclaration | null;
  depths: Depth[] | null;
  time: string | null;
  comment: string[];
  observations: Observation[];
}

interface LineContext {
  raw: string;
  date: string;
  options: ParseOptions;
  state: ParseState;
}

type RecordResult =
  | { ok: true; depths: DepthValue[]; assumed: boolean }
  | { ok: false; reason: string };

const INITIAL_STATE: ParseState = {
  started: false,
  category: "unknown",
  species: null,
  depths: null,
  time: null,
  comment: [],
  observations: [],
};

// 宣言された種が1つならその種、2つ以上なら括弧の形で決める
function speciesFor(declaration: SpeciesDeclaration | null, bracket: ValueGroup["bracket"] | null): Species | null {
  if (!declaration) return "unknown";
  if (declaration.species.length === 1) return declaration.species[0]!;
  return bracket ? (declaration.byBracket[bracket] ?? null) : null;
}

function resolveGroup(group: ValueGroup, declared: Depth[] | null, extras: DepthValue[]): RecordResult | null {
  const { values } = group;
  switch (values.kind) {
    case "empty":
      return null;
    case "invalid":
      return { ok: false, reason: values.reason };
    case "depthSpecified":
      return { ok: true, depths: mergeDepths(values.depths, extras), assumed: false };
    case "positional": {
      const assigned = assignDepths(values.values, declared);
      return assigned.ok ? { ...assigned, depths: mergeDepths(assigned.depths, [...values.extras, ...extras]) } : assigned;
    }
  }
}

function buildObservation(
  context: LineContext,
  fields: { station: string | null; time: string | null; trend: Observation["trend"]; species: Species | null; result: RecordResult },
): Observation {
  const { state, options, raw, date } = context;
  const { result } = fields;
  const speciesMissing = fields.species === null;
  const ok = result.ok && !speciesMissing;
  return {
    date,
    time: fields.time,
    station: fields.station === null ? null : normalizeStation(fields.station, options.stationReplacements ?? []),
    category: state.category,
    species: fields.species ?? "unknown",
    depths: ok ? result.depths : [],
    depthsAssumed: ok ? result.assumed : false,
    trend: fields.trend,
    status: ok ? "ok" : "needs_review",
    reviewReason: !result.ok ? result.reason : speciesMissing ? "括弧の形から種を決められない" : null,
    raw,
    sourceUrl: options.sourceUrl,
  };
}

function observationsFromDataLine(context: LineContext, line: DataLine): Observation[] {
  const { state } = context;
  if (line.kind === "textForm") {
    const result: RecordResult = { ok: false, reason: "文章形式の値（深さ不明）" };
    return [buildObservation(context, { station: line.station, time: state.time, trend: null, species: speciesFor(state.species, null), result })];
  }
  const common = { station: line.station, time: line.time ?? state.time, trend: line.trend };
  if (line.groups.length === 0) {
    const result: RecordResult = { ok: true, depths: mergeDepths([], line.extras), assumed: false };
    return [buildObservation(context, { ...common, species: speciesFor(state.species, null), result })];
  }
  return line.groups.flatMap((group, i) => {
    const result = resolveGroup(group, state.depths, i === 0 ? line.extras : []);
    return result ? [buildObservation(context, { ...common, species: speciesFor(state.species, group.bracket), result })] : [];
  });
}

// 読めない行は捨てずに要確認として残す（元テキストは raw に入る）
function observationFromUnreadableLine(context: LineContext, line: UnreadableLine): Observation {
  const result: RecordResult = { ok: false, reason: "読めない行" };
  const species = speciesFor(context.state.species, null);
  return buildObservation(context, { station: line.station, time: line.time ?? context.state.time, trend: null, species, result });
}

// "20m - 2" のような続きの行は直前のレコードの深さに足す
function appendContinuation(observations: Observation[], extras: DepthValue[], raw: string): Observation[] {
  const last = observations.at(-1);
  if (!last) return observations;
  const updated: Observation =
    last.status === "ok"
      ? { ...last, depths: mergeDepths(last.depths, extras), raw: `${last.raw}\n${raw}` }
      : { ...last, raw: `${last.raw}\n${raw}` };
  return [...observations.slice(0, -1), updated];
}

function applyDeclarations(state: ParseState, line: string): ParseState | null {
  const depths = parseDepthDeclaration(line);
  const species = parseSpeciesDeclaration(line);
  const category = parseCategoryHeading(line);
  if (!depths && !species && !category) return null;
  return {
    ...state,
    started: true,
    depths: depths ?? state.depths,
    species: species ?? state.species,
    category: category ?? state.category,
  };
}

function step(state: ParseState, raw: string, date: string, options: ParseOptions): ParseState {
  const line = normalizeLine(raw);
  const declared = applyDeclarations(state, line);
  if (declared) return declared;
  const time = parseTimeLine(line);
  if (time) return { ...state, started: true, time };
  const continuation = parseContinuation(line);
  if (continuation && state.started) {
    return { ...state, observations: appendContinuation(state.observations, continuation, raw) };
  }
  const dataLine = parseDataLine(line);
  if (dataLine) {
    const added = observationsFromDataLine({ raw, date, options, state }, dataLine);
    return { ...state, started: true, observations: [...state.observations, ...added] };
  }
  if (!state.started) return { ...state, comment: [...state.comment, raw] };
  const unreadable = parseUnreadableLine(line);
  if (!unreadable) return state; // 構造行の後の普通の文章（"※水研との合同調査"）は捨てる
  return { ...state, observations: [...state.observations, observationFromUnreadableLine({ raw, date, options, state }, unreadable)] };
}

// 記事 HTML 1件を観測レコードに変換する。記事の形でなければ null。
export function parseEntry(html: string, options: ParseOptions): ParsedEntry | null {
  const body = extractBody(html);
  if (!body) return null;
  const final = body.lines.reduce((state, raw) => step(state, raw, body.date, options), INITIAL_STATE);
  return {
    entryNo: options.entryNo,
    date: body.date,
    title: body.title,
    sourceUrl: options.sourceUrl,
    comment: final.comment,
    bodyLineCount: body.lines.length,
    observations: final.observations,
  };
}
