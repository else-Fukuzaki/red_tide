const ERDDAP_BASE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/ncdcOisst21Agg_LonPM180.csv";
// 諸浦から約12km。これより北の 32.375 の格子は陸扱いで値が無い
export const OISST_POINT = { lat: 32.125, lon: 130.125 } as const;
const DATA_LINE = 2; // 1行目は列名、2行目は単位

export function oisstUrl(date: string): string {
  const query = `sst[(${date}T12:00:00Z)][(0.0)][(${OISST_POINT.lat})][(${OISST_POINT.lon})]`;
  return `${ERDDAP_BASE}?${query.replace(/\[/g, "%5B").replace(/\]/g, "%5D")}`;
}

// ERDDAP の CSV（time,zlev,latitude,longitude,sst）→ 水温（℃）。値が無ければ null
export function parseOisst(csv: string): number | null {
  const line = csv.split(/\r?\n/)[DATA_LINE];
  if (!line) throw new Error("OISST の CSV にデータの行が無い");
  const sst = line.split(",").at(-1)?.trim() ?? "";
  if (sst === "NaN") return null;
  const n = Number(sst);
  if (sst === "" || !Number.isFinite(n)) throw new Error(`OISST の水温を読めない: "${sst}"`);
  return n;
}
