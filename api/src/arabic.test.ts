import { describe, expect, it } from "vitest";
import {
  buildConceptAndQuery,
  buildFtsMatchQuery,
  buildNearProximityQuery,
  containsArabic,
  expandArabicTokenClitics,
  normalizeArabic,
  parsePowerQueryOperators,
} from "./arabic";

describe("Arabic normalization & FTS5 query builder", () => {
  it("strips diacritics and normalizes alef, ya, ta marbuta", () => {
    expect(normalizeArabic("إِبْنُ تَيْمِيَّةَ رَحِمَهُ اللَّهُ")).toBe("ابن تيميه رحمه الله");
    expect(normalizeArabic("أَهْلُ السُّنَّةِ وَالْجَمَاعَةِ")).toBe("اهل السنه والجماعه");
  });

  it("detects Arabic script accurately", () => {
    expect(containsArabic("ما حكم الحلف؟")).toBe(true);
    expect(containsArabic("Ibn Taymiyya on Bengalis")).toBe(false);
  });

  it("builds safe FTS5 MATCH expressions without syntax-breaking punctuation", () => {
    const expr = buildFtsMatchQuery(["البنغال", "الهند والسند", "test!@#"]);
    expect(expr).toBe('"البنغال" OR ("الهند" AND "والسند") OR "test"');
  });

  it("parses exact phrases, AND operators, NEAR, and exclusions", () => {
    const p1 = parsePowerQueryOperators('"أمره معاوية بالسب" -الواصلة');
    expect(p1.hasPowerSyntax).toBe(true);
    expect(p1.isPureArabicPower).toBe(true);
    expect(p1.phrases).toEqual(["أمره معاوية بالسب"]);
    expect(p1.excluded).toEqual(["الواصلة"]);

    const p2 = parsePowerQueryOperators("معاوية AND علي AND سب");
    expect(p2.isPureArabicPower).toBe(true);
    expect(p2.required).toEqual(["معاوية", "علي", "سب"]);

    const p3 = parsePowerQueryOperators("+muawiya +curse -hair");
    expect(p3.hasPowerSyntax).toBe(true);
    expect(p3.isPureArabicPower).toBe(false);
    expect(p3.required).toEqual(["muawiya", "curse"]);
    expect(p3.excluded).toEqual(["hair"]);
  });

  it("expands short Arabic stems with clitic variants and builds Concept AND + NEAR queries", () => {
    const variants = expandArabicTokenClitics("سب");
    expect(variants).toContain("بالسب");
    expect(variants).toContain("تسب");

    const andExpr = buildConceptAndQuery([["معاوية"], ["سب", "لعن"]], ["الواصلة"]);
    expect(andExpr).toContain("AND");
    expect(andExpr).toContain("NOT \"الواصله\"");

    const nearExpr = buildNearProximityQuery([["معاوية"], ["علي"], ["سب"]], 25);
    expect(nearExpr).toContain('NEAR("معاويه" "سب", 25)');
    expect(nearExpr).toContain('NEAR("معاويه" "بالسب", 25)');
  });
});
