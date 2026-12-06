export interface BookSummary {
  book_id: string;
  title_ar: string;
  title_en: string;
  edition_info: string | null;
  vols: string | null;
  chunk_count: number;
  word_count: number;
}

export interface SourceCitation {
  ref: number;
  id: string;
  book_id: string;
  title_ar: string;
  title_en: string;
  edition_info: string;
  chunk_index: number;
  vol_start: number;
  page_start: string;
  vol_end: number;
  page_end: string;
  breadcrumb: string;
  text_original: string;
  score: number;
  match_type: "keyword" | "semantic" | "hybrid";
}

export interface NeighborPassage {
  chunk_index: number;
  vol_start: number;
  page_start: string;
  text_original: string;
}
