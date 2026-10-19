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

// Open-Meteo の潮流はこの日から。これより前は値が無くて当然で、これ以降の欠けは Open-Meteo 側の穴（2024-06-06〜08 など）
const OPEN_METEO_CURRENT_FROM = "2022-01-01";

function missingCurrent(date: string): EnvSection<CurrentDay> {
  return missing<CurrentDay>(
    date < OPEN_METEO_CURRENT_FROM ? `潮流の値が無い（Open-Meteo は ${OPEN_METEO_CURRENT_FROM} から）` : "Open-Meteo にこの日の潮流の値が無い",
  );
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
  const current = marine.currents.length > 0 ? ok({ hourly: marine.currents }) : missingCurrent(date);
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
