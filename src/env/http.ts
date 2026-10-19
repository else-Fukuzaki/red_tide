import type { FetchLike } from "../ingest/blog";

const USER_AGENT = "Mozilla/5.0";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 応答が 200 のときだけ本文を返す
export async function fetchText(url: string, fetchFn: FetchLike): Promise<string> {
  let response: Response;
  try {
    response = await fetchFn(url, { headers: { "User-Agent": USER_AGENT } });
  } catch (error: unknown) {
    throw new Error(`${url} に接続できない: ${messageOf(error)}`, { cause: error });
  }
  if (response.status !== 200) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

// 2回目以降の取得の前に intervalMs 待つ（相手のサーバーに負担をかけない）
// 順に1件ずつ取る前提。同時に呼ぶと間隔が空かない
export function throttle(fetchFn: FetchLike, sleep: (ms: number) => Promise<void>, intervalMs: number): FetchLike {
  let hasFetched = false;
  return async (url, init) => {
    if (hasFetched) await sleep(intervalMs);
    hasFetched = true;
    return fetchFn(url, init);
  };
}

// 同じ URL は1回の実行で1度だけ取る（1か月分・1年分のページを日ごとに取り直さない）。
// 失敗も覚えるので、一時的な失敗があると同じ実行の中では同じページを使う日がすべて error になる（次の実行で取り直す）
export function memoizedFetchText(fetchFn: FetchLike): (url: string) => Promise<string> {
  const cache = new Map<string, Promise<string>>();
  return (url) => {
    const cached = cache.get(url);
    if (cached) return cached;
    const pending = fetchText(url, fetchFn);
    cache.set(url, pending);
    return pending;
  };
}
