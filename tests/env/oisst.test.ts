import { describe, expect, it } from "vitest";
import { oisstUrl, parseOisst } from "../../src/env/oisst";
import { loadFixture } from "../helpers";

describe("oisstUrl", () => {
  it("ERDDAP の 32.125, 130.125 の1日分（角かっこだけ符号化）", () => {
    expect(oisstUrl("2021-07-07")).toBe(
      "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.csv?sst%5B(2021-07-07T12:00:00Z)%5D%5B(0.0)%5D%5B(32.125)%5D%5B(130.125)%5D",
    );
  });
});

describe("parseOisst", () => {
  it("3行目の sst を読む", () => {
    expect(parseOisst(loadFixture("env/oisst-2021-07-07.csv"))).toBe(26.85);
  });

  it("NaN（陸の格子など）は null", () => {
    expect(parseOisst("time,zlev,latitude,longitude,sst\nUTC,m,degrees_north,degrees_east,degree_C\n2021-07-07T12:00:00Z,0.0,32.375,130.125,NaN\n")).toBeNull();
  });

  it("データの行が無い・読めない値は失敗させる", () => {
    expect(() => parseOisst("time,sst\nUTC,degree_C\n")).toThrow("データの行が無い");
    expect(() => parseOisst("a\nb\n2021-07-07T12:00:00Z,0.0,32.125,130.125,abc\n")).toThrow("水温を読めない");
  });
});
