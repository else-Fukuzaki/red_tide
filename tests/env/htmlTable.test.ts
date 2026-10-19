import { describe, expect, it } from "vitest";
import { tableRows } from "../../src/env/htmlTable";

describe("tableRows", () => {
  it("指定した id の表の td だけを行ごとに返し、見出し行を除く", () => {
    const html =
      "<table id='other'><tr><td>x</td></tr></table>" +
      "<table id='tablefix1' class='data2_s'><tr><th>日</th></tr><tr><td><a href='#'>1</a></td><td> 2.0 </td><td>&amp;</td></tr></table>";
    expect(tableRows(html, "tablefix1")).toEqual([["1", "2.0", "&"]]);
  });

  it("二重引用符の id も見つける", () => {
    expect(tableRows('<table id="t"><tr><td>a</td></tr></table>', "t")).toEqual([["a"]]);
  });

  it("表が無ければ空", () => {
    expect(tableRows("<p>なし</p>", "tablefix1")).toEqual([]);
  });
});
