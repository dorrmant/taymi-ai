import { describe, expect, it } from "vitest";
import { parseCitationQuery } from "./citations";
import { BookRow } from "./types";

const SAMPLE_BOOKS: BookRow[] = [
  {
    book_id: "0728IbnTaymiyya.MajmucFatawa",
    version_uri: "0728IbnTaymiyya.MajmucFatawa.Shamela0007289-ara1",
    title_ar: "مجموع الفتاوى",
    title_en: "Majmu' al-Fatawa",
    subject_ar: null,
    editor: null,
    publisher: null,
    edition_info: null,
    vols: "35",
    chunk_count: 1000,
    word_count: 5000000,
  },
  {
    book_id: "0728IbnTaymiyya.MinhajSunna",
    version_uri: "0728IbnTaymiyya.MinhajSunna.Shamela0009270-ara1",
    title_ar: "منهاج السنة النبوية",
    title_en: "Minhaj al-Sunnah al-Nabawiyyah",
    subject_ar: null,
    editor: null,
    publisher: null,
    edition_info: null,
    vols: "8",
    chunk_count: 500,
    word_count: 900000,
  },
  {
    book_id: "0728IbnTaymiyya.DarTacarud",
    version_uri: "0728IbnTaymiyya.DarTacarud.Shamela0007290-ara1",
    title_ar: "درء التعارض",
    title_en: "Dar' Ta'arud al-'Aql wa-l-Naql",
    subject_ar: null,
    editor: null,
    publisher: null,
    edition_info: null,
    vols: "10",
    chunk_count: 400,
    word_count: 800000,
  },
];

describe("Citation & Book/Volume/Page Parser", () => {
  it("parses English book + vol + page references", () => {
    const res = parseCitationQuery("Majmu al-Fatawa vol 3 page 45", SAMPLE_BOOKS);
    expect(res.bookId).toBe("0728IbnTaymiyya.MajmucFatawa");
    expect(res.vol).toBe(3);
    expect(res.page).toBe(45);
    expect(res.remainingQuery).toBe("");
  });

  it("parses shorthand v3 p45 with extra topic keyword", () => {
    const res = parseCitationQuery("Minhaj v2 p110 tawassul", SAMPLE_BOOKS);
    expect(res.bookId).toBe("0728IbnTaymiyya.MinhajSunna");
    expect(res.vol).toBe(2);
    expect(res.page).toBe(110);
    expect(res.remainingQuery).toBe("tawassul");
  });

  it("parses Arabic book + ج + ص notation", () => {
    const res = parseCitationQuery("مجموع الفتاوى ج 3 ص 45", SAMPLE_BOOKS);
    expect(res.bookId).toBe("0728IbnTaymiyya.MajmucFatawa");
    expect(res.vol).toBe(3);
    expect(res.page).toBe(45);
  });

  it("parses slash notation 3/45 with explicit book scope", () => {
    const res = parseCitationQuery("3/45", SAMPLE_BOOKS, "0728IbnTaymiyya.MajmucFatawa");
    expect(res.bookId).toBe("0728IbnTaymiyya.MajmucFatawa");
    expect(res.vol).toBe(3);
    expect(res.page).toBe(45);
  });

  it("does not hijack normal topical questions without book match", () => {
    const res = parseCitationQuery("What did Ibn Taymiyya say about Bengalis?", SAMPLE_BOOKS);
    expect(res.bookId).toBeUndefined();
    expect(res.vol).toBeNull();
    expect(res.page).toBeNull();
  });
});
