"""Arabic normalization and OpenITI mARkdown text-cleaning utilities."""

from __future__ import annotations

import re

# Arabic diacritics (harakat), superscript alef, and Quranic annotation marks
_DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")

# OpenITI inline structural markers to strip from display text
_PAGE_MARKER_RE = re.compile(r"PageV\d+P\d+[A-Za-z]?")
_MS_MARKER_RE = re.compile(r"\bms\d+\b")
_OPENITI_INLINE_TAG_RE = re.compile(r"!\s*\d+\s*<|\|\s*\d*\s*<?")
_MILESTONE_RE = re.compile(r"Milestone\d+")

# Punctuation & symbols removed from normalized FTS text
_NON_WORD_RE = re.compile(r"[^\w\s\u0600-\u06FF]", re.UNICODE)
_MULTISPACE_RE = re.compile(r"\s+")

_ALEF_TRANS = str.maketrans({
    "أ": "ا",
    "إ": "ا",
    "آ": "ا",
    "ٱ": "ا",
    "ى": "ي",
    "ة": "ه",
    "ؤ": "و",
    "ئ": "ي",
})


def clean_openiti_line(line: str) -> str:
    """Clean OpenITI line prefixes and inline technical markers while preserving Arabic."""
    text = line.strip()
    if text.startswith("~~"):
        text = text[2:].lstrip()
    elif text.startswith("# "):
        text = text[2:].lstrip()
    elif text == "#":
        text = ""

    text = _PAGE_MARKER_RE.sub(" ", text)
    text = _MS_MARKER_RE.sub(" ", text)
    text = _MILESTONE_RE.sub(" ", text)
    text = _OPENITI_INLINE_TAG_RE.sub(" ", text)
    text = text.replace("%~%", " — ")
    text = _MULTISPACE_RE.sub(" ", text).strip()
    return text


def normalize_arabic(text: str) -> str:
    """
    Normalize Arabic text for deterministic full-text indexing & matching.
    Must stay identical to `api/src/arabic.ts`.
    """
    if not text:
        return ""
    s = _DIACRITICS_RE.sub("", text)
    s = s.translate(_ALEF_TRANS)
    s = _NON_WORD_RE.sub(" ", s)
    s = _MULTISPACE_RE.sub(" ", s).strip().lower()
    return s
