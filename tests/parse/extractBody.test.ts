import { describe, expect, it } from "vitest";
import { extractBody } from "../../src/parse/extractBody";
import { loadFixture } from "../helpers";

describe("extractBody", () => {
  it("日付・タイトル・本文の行を取り出す", () => {
    const html =
      '<p class="entry_date">2026/6/2</p><h2><a href="#">6/2 調査情報&amp;まとめ</a></h2>' +
      '<div>本日実施。</div><div>12:45 琵琶首 (85,21,12,17)<br>&nbsp;</div><br/><div class="fc2_footer">x</div>';

    expect(extractBody(html)).toEqual({
      date: "2026-06-02",
      title: "6/2 調査情報&まとめ",
      lines: ["本日実施。", "12:45 琵琶首 (85,21,12,17)"],
    });
  });

  it("記事の形でない HTML は null", () => {
    expect(extractBody("<html><body>error</body></html>")).toBeNull();
  });

  it("実記事 281 の本文を取り出す（末尾の定型部分を含まない）", () => {
    const body = extractBody(loadFixture("entry-281.html"));

    expect(body?.date).toBe("2026-06-22");
    expect(body?.title).toBe("6/22（月）赤潮調査情報（更新終了）");
    expect(body?.lines[0]).toBe("本日漁業者検鏡および自主調査実施。");
    expect(body?.lines.at(-1)).toMatch(/^➡福ノ浦　大平奥/);
    expect(body?.lines).toHaveLength(55);
  });
});
