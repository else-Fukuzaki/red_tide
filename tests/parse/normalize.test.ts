import { describe, expect, it } from "vitest";
import { normalizeLine, normalizeStation } from "../../src/parse/normalize";

describe("normalizeLine", () => {
  it("半角カナを全角カナにそろえる", () => {
    expect(normalizeLine("有害種(ｶﾚﾆｱﾐｷﾓﾄｲ)")).toBe("有害種(カレニアミキモトイ)");
  });

  it("全角の数字・括弧・コロン・m をそろえる", () => {
    expect(normalizeLine("６：３０　（１,２）　２ｍ")).toBe("6:30 (1,2) 2m");
  });

  it("NFKC で変わらないダッシュ類を - にする", () => {
    expect(normalizeLine("(0,‐,3,0) 0.5m−1500 8m–3")).toBe("(0,-,3,0) 0.5m-1500 8m-3");
  });

  it("波ダッシュと全角チルダを ~ にする", () => {
    expect(normalizeLine("6:00〜7:00")).toBe("6:00~7:00");
    expect(normalizeLine("6:00～7:00")).toBe("6:00~7:00");
  });

  it("空白の連続を1つにして前後を削る", () => {
    expect(normalizeLine("  12:45　　琵琶首　　(85,21)  ")).toBe("12:45 琵琶首 (85,21)");
  });
});

describe("normalizeStation", () => {
  it("空白をすべて除く", () => {
    expect(normalizeStation("幣 串 漁場", [])).toBe("幣串漁場");
  });

  it("置き換え表を順に適用する", () => {
    expect(normalizeStation("幤串 長鼻", [["幤", "幣"]])).toBe("幣串長鼻");
  });
});
