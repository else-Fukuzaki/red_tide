export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
export type FetchedEntry = { kind: "ok"; html: string } | { kind: "deleted" };

export const BLOG_BASE_URL = "https://kanriakashiwo.blog.fc2.com";
const RSS_URL = `${BLOG_BASE_URL}/?xml`;
const USER_AGENT = "Mozilla/5.0";
const REFETCH_LATEST_COUNT = 3; // 記事は日中に更新されるので最新数件は毎回取り直す
// 1回で取りに行く新しい記事の上限。超えたら RSS の記事番号がおかしいとみなして止める（初回は除く）
const MAX_NEW_ENTRIES_PER_RUN = 100;
const OWN_ENTRY_LINK = new RegExp(`${BLOG_BASE_URL.replace(/\./g, "\\.")}/blog-entry-(\\d+)\\.html`, "g");
const DELETED_REDIRECT = /^https:\/\/error\.fc2\.com\//;

export function entryUrl(entryNo: number): string {
  return `${BLOG_BASE_URL}/blog-entry-${entryNo}.html`;
}

export function latestEntryNoFromRss(xml: string): number | null {
  const numbers = [...xml.matchAll(OWN_ENTRY_LINK)].map((match) => Number(match[1])).filter(Number.isSafeInteger);
  return numbers.reduce<number | null>((max, no) => (max === null || no > max ? no : max), null);
}

function range(from: number, to: number): number[] {
  return from > to ? [] : Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

export function planTargets(savedEntryNos: readonly number[], latestEntryNo: number): number[] {
  const savedMax = savedEntryNos.reduce((max, no) => Math.max(max, no), 0);
  const newCount = latestEntryNo - savedMax;
  if (savedMax > 0 && newCount > MAX_NEW_ENTRIES_PER_RUN) {
    throw new Error(
      `RSS の最新の記事番号 ${latestEntryNo} が保存済みの最大 ${savedMax} より ${newCount} 件先にある（上限 ${MAX_NEW_ENTRIES_PER_RUN} 件）。RSS を確認してください`,
    );
  }
  const refetchFrom = Math.max(1, latestEntryNo - REFETCH_LATEST_COUNT + 1);
  const targets = new Set([...range(savedMax + 1, latestEntryNo), ...range(refetchFrom, latestEntryNo)]);
  return [...targets].sort((a, b) => a - b);
}

async function request(url: string, fetchFn: FetchLike): Promise<Response> {
  try {
    return await fetchFn(url, { redirect: "manual", headers: { "User-Agent": USER_AGENT } });
  } catch (error: unknown) {
    throw new Error(`${url} に接続できない: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

export async function fetchEntry(entryNo: number, fetchFn: FetchLike): Promise<FetchedEntry> {
  const url = entryUrl(entryNo);
  const response = await request(url, fetchFn);
  if (response.status === 200) return { kind: "ok", html: await response.text() };
  const location = response.headers.get("location") ?? "";
  if (response.status === 302 && DELETED_REDIRECT.test(location)) return { kind: "deleted" };
  throw new Error(`${url}: HTTP ${response.status}${location ? ` → ${location}` : ""}`);
}

export async function fetchLatestEntryNo(fetchFn: FetchLike): Promise<number> {
  const response = await request(RSS_URL, fetchFn);
  if (response.status !== 200) throw new Error(`${RSS_URL}: HTTP ${response.status}`);
  const latest = latestEntryNoFromRss(await response.text());
  if (latest === null) throw new Error(`${RSS_URL}: 記事番号が見つからない`);
  return latest;
}
