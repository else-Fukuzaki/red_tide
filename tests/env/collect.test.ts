import { describe, expect, it } from "vitest";
import { dailyUrl, hourlyUrl } from "../../src/env/amedas";
import { collectEnvDay, type GetText } from "../../src/env/collect";
import { marineUrl } from "../../src/env/marine";
import { oisstUrl } from "../../src/env/oisst";
import { tideUrl } from "../../src/env/tide";
import { loadFixture } from "../helpers";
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

  it("2022-01-01 以降で潮流が全部 null の日は、この日の値が無いと書く", async () => {
    const marine = JSON.parse(loadFixture("env/marine-2026-06-22.json"));
    marine.hourly.ocean_current_velocity = Array.from({ length: 24 }, () => null);
    const responses = new Map(savedResponses());
    responses.set(marineUrl("2026-06-22"), JSON.stringify(marine));
    const day = await collectEnvDay("2026-06-22", getFrom(responses), FETCHED_AT);
    expect(day.current).toEqual({ status: "missing", message: "Open-Meteo にこの日の潮流の値が無い", data: null });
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

  it("風の値がある時間が足りなければ wind は missing", async () => {
    // 19:00 JST の実行では 18 時間分しか無いので、19〜24 時の行を消して真似る
    const html = loadFixture("env/amedas-hourly-2026-06-22.html").replace(
      /<tr[^>]*><td[^>]*>(?:19|2[0-4])<\/td>.*<\/tr>\n?/g,
      "",
    );
    const responses = new Map(savedResponses());
    responses.set(hourlyUrl("2026-06-22"), html);
    const day = await collectEnvDay("2026-06-22", getFrom(responses), FETCHED_AT);
    expect(day.wind).toEqual({ status: "missing", message: "風の値がある時間が足りない", data: null });
  });

  it("潮位表にその日の行が無ければ tide は missing", async () => {
    const responses = new Map(savedResponses());
    responses.set(tideUrl(2026), loadFixture("env/tide-ZJ-2026.txt").split("\n")[0] ?? ""); // 2026-01-01 の行だけ
    const day = await collectEnvDay("2026-06-22", getFrom(responses), FETCHED_AT);
    expect(day.tide).toEqual({ status: "missing", message: "この日の行が無い", data: null });
  });
});
