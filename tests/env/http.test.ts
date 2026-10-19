import { describe, expect, it, vi } from "vitest";
import { fetchText, memoizedFetchText, throttle } from "../../src/env/http";
import type { FetchLike } from "../../src/ingest/blog";

const okFetch: FetchLike = async (url) => new Response(`body of ${url}`, { status: 200 });

describe("fetchText", () => {
  it("200 なら本文を返す", async () => {
    expect(await fetchText("https://a.example/x", okFetch)).toBe("body of https://a.example/x");
  });

  it("200 以外・接続できないときは URL 付きで失敗させる", async () => {
    await expect(fetchText("https://a.example/x", async () => new Response("", { status: 503 }))).rejects.toThrow("https://a.example/x: HTTP 503");
    await expect(
      fetchText("https://a.example/x", async () => {
        throw new Error("ECONNRESET");
      }),
    ).rejects.toThrow("https://a.example/x に接続できない: ECONNRESET");
  });
});

describe("throttle", () => {
  it("2回目以降の取得の前だけ待つ", async () => {
    const sleep = vi.fn(async () => undefined);
    const fetchFn = throttle(okFetch, sleep, 1000);
    await fetchFn("https://a.example/1");
    expect(sleep).not.toHaveBeenCalled();
    await fetchFn("https://a.example/2");
    await fetchFn("https://a.example/3");
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });
});

describe("memoizedFetchText", () => {
  it("同じ URL は1度だけ取る（失敗も覚える）", async () => {
    const fetchFn = vi.fn(async (url: string) => new Response(url, { status: url.endsWith("bad") ? 500 : 200 }));
    const get = memoizedFetchText(fetchFn);
    expect(await get("https://a.example/1")).toBe("https://a.example/1");
    expect(await get("https://a.example/1")).toBe("https://a.example/1");
    await expect(get("https://a.example/bad")).rejects.toThrow("HTTP 500");
    await expect(get("https://a.example/bad")).rejects.toThrow("HTTP 500");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
});
