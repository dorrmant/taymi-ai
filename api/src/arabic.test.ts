import { describe, expect, it } from "vitest";
import { buildFtsMatchQuery, containsArabic, normalizeArabic } from "./arabic";

describe("Arabic normalization & FTS5 query builder", () => {
  it("strips diacritics and normalizes alef, ya, ta marbuta", () => {
    expect(normalizeArabic("إِيمَانٌ وَتَوْحِيدُ الأُلُوهِيَّةِ")).toBe("ايمان وتوحيد الالوهيه");
    expect(normalizeArabic("على عَلَى مُصْطَفَى")).toBe("علي علي مصطفي");
  });

  it("detects Arabic script accurately", () => {
    expect(containsArabic("What did Ibn Taymiyya say?")).toBe(false);
    expect(containsArabic("ما حكم النية؟")).toBe(true);
  });

  it("builds safe FTS5 MATCH expressions without syntax-breaking punctuation", () => {
    const q = buildFtsMatchQuery(["البنغال!", "أهل الهند؟", "x"]);
    expect(q).toBe('"البنغال" OR ("اهل" AND "الهند")');
  });
});
