import { SourceCitation } from "./types";

export type CardTemplateId = "latex" | "penguin" | "manuscript" | "cyber";
export type CardLanguageMode = "en" | "both" | "ar";

export interface TemplateMeta {
  id: CardTemplateId;
  name: string;
  subtitle: string;
}

export const CARD_TEMPLATES: TemplateMeta[] = [
  { id: "latex", name: "LaTeX Monograph", subtitle: "Crisp white paper · drop-cap & small caps" },
  { id: "penguin", name: "Penguin Classic", subtitle: "Ivory book paper · Garamond & terracotta rule" },
  { id: "manuscript", name: "Gold Manuscript", subtitle: "Warm parchment · double-ruled folio" },
  { id: "cyber", name: "Taymi Obsidian", subtitle: "Dark carbon · gold & jade signature" },
];

interface Palette {
  bg: string;
  innerBg?: string;
  border?: string;
  doubleBorder?: string;
  accent: string;
  headerText: string;
  subText: string;
  arabicText: string;
  englishText: string;
  rule: string;
  footerText: string;
  serifFont: string;
  monoFont: string;
  arabicFont: string;
  penguinStrip?: boolean;
}

const PALETTES: Record<CardTemplateId, Palette> = {
  latex: {
    bg: "#ffffff",
    accent: "#111827",
    headerText: "#1f2937",
    subText: "#52525b",
    arabicText: "#09090b",
    englishText: "#111827",
    rule: "#cbd5e1",
    footerText: "#6b7280",
    serifFont: '"EB Garamond", Georgia, serif',
    monoFont: '"JetBrains Mono", monospace',
    arabicFont: '"Amiri", serif',
  },
  penguin: {
    bg: "#f6f0e4",
    border: "#dfd5c3",
    accent: "#e85d24",
    headerText: "#231f1a",
    subText: "#6b6154",
    arabicText: "#171411",
    englishText: "#1e1a15",
    rule: "#cfc3ae",
    footerText: "#73685a",
    serifFont: '"EB Garamond", Georgia, serif',
    monoFont: '"JetBrains Mono", monospace',
    arabicFont: '"Amiri", serif',
    penguinStrip: true,
  },
  manuscript: {
    bg: "#efe4cf",
    border: "#9b7631",
    doubleBorder: "#c4a25e",
    accent: "#8a5a14",
    headerText: "#3a2810",
    subText: "#6c522c",
    arabicText: "#1f1407",
    englishText: "#261a0a",
    rule: "#c5ad80",
    footerText: "#6f5633",
    serifFont: '"EB Garamond", Georgia, serif',
    monoFont: '"JetBrains Mono", monospace',
    arabicFont: '"Amiri", serif',
  },
  cyber: {
    bg: "#070a0f",
    innerBg: "#0c1118",
    border: "#1e293b",
    accent: "#d4af37",
    headerText: "#f8fafc",
    subText: "#5eead4",
    arabicText: "#f1f5f9",
    englishText: "#dbe4ef",
    rule: "#1e293b",
    footerText: "#94a3b8",
    serifFont: '"Space Grotesk", sans-serif',
    monoFont: '"JetBrains Mono", monospace',
    arabicFont: '"Amiri", serif',
  },
};

interface WrappedLine {
  text: string;
  indentedByDropCap: boolean;
}

function wrapLinesWithDropCap(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  dropCapWidth: number
): WrappedLine[] {
  const paragraphs = text.split(/\n+/);
  const lines: WrappedLine[] = [];
  let lineNumber = 0;

  for (const para of paragraphs) {
    const clean = para.trim();
    if (!clean) continue;
    const words = clean.split(/\s+/);
    let current = "";

    for (const w of words) {
      const indented = dropCapWidth > 0 && lineNumber < 2;
      const limit = indented ? maxWidth - dropCapWidth : maxWidth;
      const candidate = current ? `${current} ${w}` : w;
      if (ctx.measureText(candidate).width <= limit) {
        current = candidate;
      } else {
        if (current) {
          lines.push({ text: current, indentedByDropCap: indented });
          lineNumber += 1;
        }
        current = w;
      }
    }
    if (current) {
      lines.push({
        text: current,
        indentedByDropCap: dropCapWidth > 0 && lineNumber < 2,
      });
      lineNumber += 1;
    }
    lines.push({ text: "", indentedByDropCap: false });
  }

  while (lines.length > 0 && lines[lines.length - 1].text === "") {
    lines.pop();
  }
  return lines;
}

function wrapPlainLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  return wrapLinesWithDropCap(ctx, text, maxWidth, 0).map((l) => l.text);
}

function formatTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const tzMin = -now.getTimezoneOffset();
  const sign = tzMin >= 0 ? "+" : "-";
  const absH = pad(Math.floor(Math.abs(tzMin) / 60));
  const absM = pad(Math.abs(tzMin) % 60);
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
    now.getHours()
  )}:${pad(now.getMinutes())} UTC${sign}${absH}:${absM}`;
}

export async function renderCitationToCanvas(params: {
  source: SourceCitation;
  template: CardTemplateId;
  langMode: CardLanguageMode;
  translation?: string | null;
}): Promise<HTMLCanvasElement> {
  const { source, template, langMode, translation } = params;
  const pal = PALETTES[template];

  if (typeof document !== "undefined" && document.fonts) {
    await Promise.allSettled([
      document.fonts.load('400 20px "EB Garamond"'),
      document.fonts.load('600 18px "EB Garamond"'),
      document.fonts.load('italic 400 17px "EB Garamond"'),
      document.fonts.load('400 50px "EB Garamond"'),
      document.fonts.load('400 24px "Amiri"'),
      document.fonts.load('400 13px "JetBrains Mono"'),
    ]);
    await document.fonts.ready;
  }

  // 16.5cm x 24cm book-proportion width (1080px crisp print plate)
  const width = 1080;
  const marginX = 116;
  const contentWidth = width - marginX * 2;

  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d")!;

  const cleanArabic = source.text_original.replace(/@Q[BE]@/g, "").replace(/\s{2,}/g, " ").trim();
  const cleanArTitle =
    source.title_ar && !source.title_ar.startsWith("0728IbnTaymiyya.") ? source.title_ar : "";

  const volPage =
    source.vol_start === source.vol_end && source.page_start === source.page_end
      ? `Vol. ${source.vol_start}, p. ${source.page_start}`
      : `Vol. ${source.vol_start}, pp. ${source.page_start}–${source.page_end}`;

  const showArabic = langMode === "ar" || langMode === "both";
  const showEnglish = langMode === "en" || langMode === "both";

  // Compact scholarly sizes ("texts more smaller")
  const arabicFontSize = 24;
  const arabicLineHeight = 42;
  let arabicLines: string[] = [];
  if (showArabic) {
    mctx.font = `400 ${arabicFontSize}px ${pal.arabicFont}`;
    arabicLines = wrapPlainLines(mctx, cleanArabic, contentWidth);
  }

  const englishFontSize = langMode === "en" ? 21 : 19;
  const englishLineHeight = langMode === "en" ? 31 : 28;
  let englishBody = translation?.trim() || "";
  let dropCapChar = "";
  let dropCapWidth = 0;
  let englishLines: WrappedLine[] = [];

  if (showEnglish && englishBody) {
    // Classic 2-line \lettrine drop-cap for English book templates
    if (template !== "cyber" && /^[A-Za-z]/.test(englishBody)) {
      dropCapChar = englishBody[0].toUpperCase();
      englishBody = englishBody.slice(1);
      mctx.font = `400 52px ${pal.serifFont}`;
      dropCapWidth = Math.ceil(mctx.measureText(dropCapChar).width) + 12;
    }
    mctx.font = `400 ${englishFontSize}px ${pal.serifFont}`;
    englishLines = wrapLinesWithDropCap(mctx, englishBody, contentWidth, dropCapWidth);
  }

  // Height calculation
  const topPad = pal.penguinStrip ? 84 : 76;
  const runningHeaderHeight = 52;
  const sectionTitleHeight = 56;
  const breadcrumbHeight = showArabic && source.breadcrumb ? 36 : 0;
  const arabicBlockHeight = arabicLines.reduce(
    (acc, line) => acc + (line === "" ? 12 : arabicLineHeight),
    0
  );
  const dividerHeight = showArabic && englishLines.length > 0 ? 44 : 0;
  const englishBlockHeight = englishLines.reduce(
    (acc, line) => acc + (line.text === "" ? 12 : englishLineHeight),
    0
  );
  const footerHeight = 96;
  const bottomPad = 56;

  // Enforce at least 760px height and cap below WebKit/iOS 16.7M pixel canvas surface ceiling
  const naturalHeight =
    topPad +
    runningHeaderHeight +
    sectionTitleHeight +
    breadcrumbHeight +
    arabicBlockHeight +
    dividerHeight +
    englishBlockHeight +
    footerHeight +
    bottomPad;
  const height = Math.min(14000, Math.max(760, naturalHeight));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d")!;

  // 1. Page Background & Borders
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, width, height);

  if (pal.penguinStrip) {
    ctx.fillStyle = pal.accent;
    ctx.fillRect(0, 0, width, 12);
    ctx.fillRect(0, height - 8, width, 8);
    if (pal.border) {
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(36, 36, width - 72, height - 68);
    }
  } else if (pal.doubleBorder && pal.border) {
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(28, 28, width - 56, height - 56);
    ctx.strokeStyle = pal.doubleBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(38, 38, width - 76, height - 76);
  } else if (pal.innerBg && pal.border) {
    ctx.fillStyle = pal.innerBg;
    ctx.fillRect(36, 36, width - 72, height - 72);
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(36, 36, width - 72, height - 72);
    ctx.fillStyle = pal.accent;
    ctx.fillRect(36, 36, width - 72, 2.5);
  } else if (pal.border) {
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(36, 36, width - 72, height - 72);
  }

  let y = topPad;

  // 2. \fancyhead Running Book & Page Header (small caps left, page right, 0.3pt rule)
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.fillStyle = pal.subText;
  ctx.font = `500 14px ${pal.serifFont}`;
  const runningLeft = (
    langMode !== "en" && cleanArTitle ? `${source.title_en} · ${cleanArTitle}` : source.title_en
  ).toUpperCase();
  ctx.fillText(runningLeft.slice(0, 68), marginX, y);

  ctx.textAlign = "right";
  ctx.font = `400 14px ${pal.serifFont}`;
  ctx.fillText(volPage, width - marginX, y);

  y += 12;
  ctx.strokeStyle = pal.rule;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(marginX, y);
  ctx.lineTo(width - marginX, y);
  ctx.stroke();

  if (template === "penguin") {
    ctx.fillStyle = pal.accent;
    ctx.fillRect(marginX, y - 1, 70, 2.5);
  }

  y += 38;

  // 3. Section Header (\section style small-caps + thin \titlerule)
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.fillStyle = pal.headerText;
  ctx.font = `600 19px ${pal.serifFont}`;
  const sectionLabel = `IBN TAYMIYYAH  ·  ${source.title_en.toUpperCase()}`;
  ctx.fillText(sectionLabel.slice(0, 64), marginX, y);

  y += 10;
  ctx.strokeStyle = pal.rule;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(marginX, y);
  ctx.lineTo(width - marginX, y);
  ctx.stroke();

  y += 34;

  // Optional Arabic Section Breadcrumb
  if (showArabic && source.breadcrumb) {
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = pal.subText;
    ctx.font = `400 17px ${pal.arabicFont}`;
    ctx.fillText(source.breadcrumb.slice(0, 90), width - marginX, y);
    y += 34;
  }

  // 4. Arabic Body (compact folio size)
  if (showArabic && arabicLines.length > 0) {
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = pal.arabicText;
    ctx.font = `400 ${arabicFontSize}px ${pal.arabicFont}`;

    for (const line of arabicLines) {
      if (line === "") {
        y += 12;
        continue;
      }
      ctx.fillText(line, width - marginX, y);
      y += arabicLineHeight;
    }
  }

  // 5. English Body (smaller 11pt book feel + \lettrine drop-cap)
  if (showEnglish && englishLines.length > 0) {
    if (showArabic) {
      y += 16;
      ctx.strokeStyle = pal.rule;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(width / 2 - 48, y);
      ctx.lineTo(width / 2 + 48, y);
      ctx.stroke();
      y += 28;
    }

    if (dropCapChar) {
      ctx.direction = "ltr";
      ctx.textAlign = "left";
      ctx.fillStyle = template === "penguin" ? pal.accent : pal.headerText;
      ctx.font = `400 52px ${pal.serifFont}`;
      ctx.fillText(dropCapChar, marginX, y + 29);
    }

    ctx.direction = "ltr";
    ctx.textAlign = "left";
    ctx.fillStyle = pal.englishText;
    ctx.font = `400 ${englishFontSize}px ${pal.serifFont}`;

    for (const line of englishLines) {
      if (line.text === "") {
        y += 12;
        continue;
      }
      const x = line.indentedByDropCap ? marginX + dropCapWidth : marginX;
      ctx.fillText(line.text, x, y);
      y += englishLineHeight;
    }
  }

  // 6. Centered small rule (\rule{0.12\linewidth}{0.5pt}) + Colophon Footer
  const footerY = height - bottomPad;
  ctx.strokeStyle = pal.rule;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 60, footerY - 40);
  ctx.lineTo(width / 2 + 60, footerY - 40);
  ctx.stroke();

  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.fillStyle = pal.footerText;
  ctx.font = `400 13px ${pal.monoFont}`;
  ctx.fillText(`taymi-ai.pages.dev  ·  ${source.title_en} (${volPage})`, marginX, footerY - 12);

  ctx.textAlign = "right";
  ctx.fillText(formatTimestamp(), width - marginX, footerY - 12);

  return canvas;
}
