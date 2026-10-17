import { describe, expect, it, vi } from "vitest";
import { BLOG_BASE_URL, entryUrl, fetchEntry, fetchLatestEntryNo, latestEntryNoFromRss, planTargets, type FetchLike } from "../../src/ingest/blog";
import { loadFixture } from "../helpers";

function fakeFetch(responses: Record<string, () => Response>): FetchLike {
  return vi.fn(async (url: string) => {
    const respond = responses[url];
    if (!respond) throw new Error(`unexpected ${url}`);
    return respond();
  });
}

describe("latestEntryNoFromRss", () => {
  it("RSS の最大の記事番号", () => {
    expect(latestEntryNoFromRss(loadFixture("rss.xml"))).toBe(281);
  });

  it("記事が無ければ null", () => {
    expect(latestEntryNoFromRss("<rss></rss>")).toBeNull();
  });

  it("他のブログへのリンクは数えない", () => {
    const xml = `<link>${entryUrl(10)}</link><link>https://example.com/blog-entry-999.html</link><link>https://kanriakashiwoXblog.fc2.com/blog-entry-998.html</link>`;

    expect(latestEntryNoFromRss(xml)).toBe(10);
  });

  it("安全な整数でない番号は無視する", () => {
    const xml = `<link>${entryUrl(10)}</link><link>${BLOG_BASE_URL}/blog-entry-99999999999999999999.html</link>`;

    expect(latestEntryNoFromRss(xml)).toBe(10);
  });
});

describe("planTargets", () => {
  it("保存済みが空なら 1 から最新まで（最新2件）", () => {
    expect(planTargets([], 2)).toEqual([1, 2]);
  });

  it("初回は 1 から最新まで", () => {
    expect(planTargets([], 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("保存済みの次から最新までと、最新3件の取り直し", () => {
    expect(planTargets([1, 2, 278], 281)).toEqual([279, 280, 281]);
    expect(planTargets([1, 281], 283)).toEqual([281, 282, 283]);
  });

  it("新しい記事が無くても最新3件は取り直す", () => {
    expect(planTargets([279, 280, 281], 281)).toEqual([279, 280, 281]);
  });

  it("保存済みより 100 件を超えて先の記事番号は RSS がおかしいとみなして止める", () => {
    expect(() => planTargets([1, 181], 282)).toThrow("RSS の最新の記事番号 282 が保存済みの最大 181 より 101 件先にある");
    expect(planTargets([1, 181], 281)).toHaveLength(100);
  });

  it("保存済みが無い初回は上限を設けない", () => {
    expect(planTargets([], 300)).toHaveLength(300);
  });
});

describe("fetchEntry", () => {
  it("200 なら HTML を返し、転送を追わず User-Agent を付ける", async () => {
    const fetchFn = fakeFetch({ [entryUrl(281)]: () => new Response("<html>ok</html>", { status: 200 }) });

    await expect(fetchEntry(281, fetchFn)).resolves.toEqual({ kind: "ok", html: "<html>ok</html>" });
    expect(fetchFn).toHaveBeenCalledWith(entryUrl(281), { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0" } });
  });

  it("エラーページへの 302 は削除済み", async () => {
    const fetchFn = fakeFetch({
      [entryUrl(69)]: () => new Response(null, { status: 302, headers: { location: "https://error.fc2.com/blog/e/404/?c=x" } }),
    });

    await expect(fetchEntry(69, fetchFn)).resolves.toEqual({ kind: "deleted" });
  });

  it("エラーページ以外への 302 は失敗し、転送先を含む", async () => {
    const fetchFn = fakeFetch({
      [entryUrl(6)]: () => new Response(null, { status: 302, headers: { location: "https://example.com/moved" } }),
    });

    await expect(fetchEntry(6, fetchFn)).rejects.toThrow("https://example.com/moved");
  });

  it("それ以外の状態コードは失敗", async () => {
    const fetchFn = fakeFetch({ [entryUrl(5)]: () => new Response("", { status: 503 }) });

    await expect(fetchEntry(5, fetchFn)).rejects.toThrow("blog-entry-5.html: HTTP 503");
  });

  it("接続できなければ URL を含む失敗", async () => {
    const fetchFn: FetchLike = async () => {
      throw new TypeError("fetch failed");
    };

    await expect(fetchEntry(5, fetchFn)).rejects.toThrow(`${entryUrl(5)} に接続できない: fetch failed`);
  });
});

describe("fetchLatestEntryNo", () => {
  it("RSS から最新番号を得る", async () => {
    const fetchFn = fakeFetch({
      "https://kanriakashiwo.blog.fc2.com/?xml": () => new Response(loadFixture("rss.xml"), { status: 200 }),
    });

    await expect(fetchLatestEntryNo(fetchFn)).resolves.toBe(281);
  });

  it("RSS に記事番号が無ければ失敗", async () => {
    const fetchFn = fakeFetch({ "https://kanriakashiwo.blog.fc2.com/?xml": () => new Response("<rss/>", { status: 200 }) });

    await expect(fetchLatestEntryNo(fetchFn)).rejects.toThrow("記事番号が見つからない");
  });

  it("RSS が 200 以外なら失敗", async () => {
    const fetchFn = fakeFetch({ "https://kanriakashiwo.blog.fc2.com/?xml": () => new Response("", { status: 500 }) });

    await expect(fetchLatestEntryNo(fetchFn)).rejects.toThrow("HTTP 500");
  });
});
