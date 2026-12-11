import fs from "fs/promises";
import path from "path";
import { AppError } from "../utils/appError";

export type SupportedFormat = "pdf" | "txt" | "md";

export interface ParsedPage {
  pageNumber: number;
  text: string;
  charCount: number;
  wordCount: number;
  hasTable: boolean;
  headings: string[];
  subheadings: string[];
}

export interface DocumentMetadata {
  fileName: string;
  format: SupportedFormat;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  wordCount: number;
  charCount: number;
  hasTables: boolean;
  isScanned: boolean;
  headings: string[];
  subheadings: string[];
  warnings: string[];
}

export interface ParsedDocument {
  text: string;
  pages: ParsedPage[];
  metadata: DocumentMetadata;
}

interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
}

interface PdfRow {
  y: number;
  cells: string[];
  maxFontSize: number;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function uniqueOrdered(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const val of values) {
    const clean = val.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

export function detectFormat(fileName: string): SupportedFormat {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".pdf") return "pdf";
  if (ext === ".txt") return "txt";
  if (ext === ".md" || ext === ".markdown") return "md";
  throw new AppError(
    `Unsupported file format "${ext || "unknown"}". Allowed formats: .pdf, .txt, .md`,
    400
  );
}

/**
 * Formats consecutive multi-cell rows into Markdown tables while keeping
 * single-cell rows as regular text lines.
 */
function formatPdfRowsWithTables(rows: PdfRow[]): {
  text: string;
  hasTable: boolean;
} {
  const output: string[] = [];
  let hasTable = false;
  let i = 0;

  while (i < rows.length) {
    if (rows[i].cells.length >= 2) {
      let j = i;
      while (j < rows.length && rows[j].cells.length >= 2) {
        j++;
      }
      const runLength = j - i;

      if (runLength >= 2) {
        hasTable = true;
        const tableRows = rows.slice(i, j);
        const maxCols = Math.max(...tableRows.map((r) => r.cells.length));

        tableRows.forEach((row, idx) => {
          const padded = [...row.cells];
          while (padded.length < maxCols) padded.push("");
          const escaped = padded.map((c) => c.replace(/\|/g, "\\|"));
          output.push(`| ${escaped.join(" | ")} |`);
          if (idx === 0) {
            output.push(`| ${Array(maxCols).fill("---").join(" | ")} |`);
          }
        });
        output.push("");
        i = j;
        continue;
      }
    }

    output.push(rows[i].cells.join(" "));
    i++;
  }

  return {
    text: normalizeWhitespace(output.join("\n")),
    hasTable,
  };
}

/**
 * Groups PDF text items into rows by Y coordinate and splits columns by X gaps.
 */
function buildRowsFromPdfItems(items: PdfTextItem[]): PdfRow[] {
  const yTolerance = 3;
  const columnGapThreshold = 18;

  const sorted = [...items].sort((a, b) => {
    if (Math.abs(b.y - a.y) > yTolerance) return b.y - a.y;
    return a.x - b.x;
  });

  const lineGroups: { y: number; items: PdfTextItem[] }[] = [];
  for (const item of sorted) {
    if (!item.str.trim()) continue;
    const lastGroup = lineGroups[lineGroups.length - 1];
    if (lastGroup && Math.abs(lastGroup.y - item.y) <= yTolerance) {
      lastGroup.items.push(item);
    } else {
      lineGroups.push({ y: item.y, items: [item] });
    }
  }

  return lineGroups.map((group) => {
    const rowItems = group.items.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let currentCell = "";
    let prevEndX: number | null = null;
    let maxFontSize = 0;

    for (const item of rowItems) {
      const text = item.str.trim();
      if (!text) continue;
      if (item.fontSize > maxFontSize) maxFontSize = item.fontSize;

      if (prevEndX !== null && item.x - prevEndX > columnGapThreshold) {
        if (currentCell) cells.push(currentCell.trim());
        currentCell = text;
      } else {
        currentCell = currentCell ? `${currentCell} ${text}` : text;
      }

      const estimatedWidth = item.width > 0 ? item.width : text.length * 4.5;
      prevEndX = item.x + estimatedWidth;
    }

    if (currentCell) cells.push(currentCell.trim());
    return { y: group.y, cells, maxFontSize };
  });
}

function extractPdfHeadings(rows: PdfRow[]): {
  headings: string[];
  subheadings: string[];
} {
  const fontSizes = rows
    .filter((r) => r.cells.length === 1 && r.maxFontSize > 0)
    .map((r) => r.maxFontSize)
    .sort((a, b) => a - b);

  if (fontSizes.length === 0) {
    return { headings: [], subheadings: [] };
  }

  const bodySize = fontSizes[Math.floor(fontSizes.length / 2)] || 12;
  const headings: string[] = [];
  const subheadings: string[] = [];

  for (const row of rows) {
    if (row.cells.length !== 1) continue;
    const line = row.cells[0].trim();
    if (!line || line.length > 120) continue;

    if (row.maxFontSize >= bodySize * 1.35) {
      headings.push(line);
    } else if (
      row.maxFontSize >= bodySize * 1.12 ||
      /^\d+\.\d+\s+[A-Za-z]/.test(line)
    ) {
      subheadings.push(line);
    } else if (/^\d+\.\s+[A-Z]/.test(line) && line.length <= 80) {
      headings.push(line);
    }
  }

  return {
    headings: uniqueOrdered(headings),
    subheadings: uniqueOrdered(subheadings),
  };
}

function extractTextOrMdHeadings(
  rawText: string,
  format: "txt" | "md"
): { headings: string[]; subheadings: string[] } {
  const lines = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const headings: string[] = [];
  const subheadings: string[] = [];

  if (format === "md") {
    let inCodeBlock = false;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line.startsWith("```")) {
        inCodeBlock = !inCodeBlock;
        continue;
      }
      if (inCodeBlock) continue;

      const h1 = line.match(/^#\s+(.+)$/);
      if (h1?.[1]) {
        headings.push(h1[1].replace(/#+$/, "").trim());
        continue;
      }
      const sub = line.match(/^#{2,6}\s+(.+)$/);
      if (sub?.[1]) {
        subheadings.push(sub[1].replace(/#+$/, "").trim());
      }
    }
  } else {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.length > 100 || line.includes("|")) continue;

      const next = lines[i + 1]?.trim() ?? "";
      if (/^={3,}$/.test(next)) {
        headings.push(line);
        continue;
      }
      if (/^-{3,}$/.test(next)) {
        subheadings.push(line);
        continue;
      }
      if (/^\d+\.\s+[A-Z]/.test(line)) {
        headings.push(line);
        continue;
      }
      if (/^\d+\.\d+(\.\d+)*\s+[A-Za-z]/.test(line)) {
        subheadings.push(line);
        continue;
      }
      if (
        line.length >= 4 &&
        line.length <= 60 &&
        /^[A-Z0-9\s:&/-]+$/.test(line) &&
        /[A-Z]/.test(line)
      ) {
        headings.push(line);
      }
    }
  }

  return {
    headings: uniqueOrdered(headings),
    subheadings: uniqueOrdered(subheadings),
  };
}

/**
 * Detects Markdown pipe tables or whitespace/tab-aligned plain-text tables
 * and normalizes aligned text tables into Markdown table syntax.
 */
function normalizeTextAndTables(rawText: string): {
  text: string;
  hasTable: boolean;
} {
  const lines = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  let hasTable = false;

  // Check for existing Markdown pipe tables
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i].trim();
    const next = lines[i + 1].trim();
    if (
      line.includes("|") &&
      /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(next)
    ) {
      hasTable = true;
      break;
    }
  }

  // Detect tab-delimited or multi-space-aligned table blocks (>= 2 consecutive rows)
  const splitAlignedColumns = (line: string): string[] | null => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("|")) return null;
    if (trimmed.includes("\t")) {
      const cols = trimmed.split(/\t+/).map((c) => c.trim()).filter(Boolean);
      return cols.length >= 2 ? cols : null;
    }
    const cols = trimmed.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
    return cols.length >= 2 ? cols : null;
  };

  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const cols = splitAlignedColumns(lines[i]);
    if (cols) {
      let j = i;
      const block: string[][] = [];
      while (j < lines.length) {
        const nextCols = splitAlignedColumns(lines[j]);
        if (!nextCols) break;
        block.push(nextCols);
        j++;
      }

      if (block.length >= 2) {
        hasTable = true;
        const maxCols = Math.max(...block.map((r) => r.length));
        block.forEach((row, idx) => {
          const padded = [...row];
          while (padded.length < maxCols) padded.push("");
          const escaped = padded.map((c) => c.replace(/\|/g, "\\|"));
          out.push(`| ${escaped.join(" | ")} |`);
          if (idx === 0) {
            out.push(`| ${Array(maxCols).fill("---").join(" | ")} |`);
          }
        });
        i = j;
        continue;
      }
    }

    out.push(lines[i]);
    i++;
  }

  return {
    text: normalizeWhitespace(out.join("\n")),
    hasTable,
  };
}

async function parsePdfBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  sizeBytes: number
): Promise<ParsedDocument> {
  let pdfDoc: Awaited<ReturnType<typeof loadPdfDocument>>;

  async function loadPdfDocument() {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
    });
    return loadingTask.promise;
  }

  try {
    pdfDoc = await loadPdfDocument();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown PDF error";
    throw new AppError(`Corrupt or unreadable PDF document: ${msg}`, 422);
  }

  if (pdfDoc.numPages === 0) {
    throw new AppError("PDF document contains 0 pages", 422);
  }

  const pages: ParsedPage[] = [];
  const allHeadings: string[] = [];
  const allSubheadings: string[] = [];
  let hasTables = false;

  try {
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();

      const items: PdfTextItem[] = [];
      for (const rawItem of textContent.items) {
        if ("str" in rawItem && typeof rawItem.str === "string") {
          const transform = rawItem.transform as number[] | undefined;
          const fontSize = Math.max(
            Math.abs(transform?.[0] ?? 0),
            Math.abs(transform?.[3] ?? 0),
            typeof rawItem.height === "number" ? rawItem.height : 0
          );
          items.push({
            str: rawItem.str,
            x: transform?.[4] ?? 0,
            y: transform?.[5] ?? 0,
            width: typeof rawItem.width === "number" ? rawItem.width : 0,
            fontSize,
          });
        }
      }

      const rows = buildRowsFromPdfItems(items);
      const { text, hasTable } = formatPdfRowsWithTables(rows);
      const { headings, subheadings } = extractPdfHeadings(rows);

      if (hasTable) hasTables = true;
      allHeadings.push(...headings);
      allSubheadings.push(...subheadings);

      pages.push({
        pageNumber: pageNum,
        text,
        charCount: text.length,
        wordCount: countWords(text),
        hasTable,
        headings,
        subheadings,
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Page extraction failed";
    throw new AppError(`Corrupt PDF page stream: ${msg}`, 422);
  } finally {
    await pdfDoc.cleanup().catch(() => undefined);
  }

  const fullText = pages
    .map((p) => (p.text ? `[Page ${p.pageNumber}]\n${p.text}` : ""))
    .filter(Boolean)
    .join("\n\n");

  const totalChars = pages.reduce((sum, p) => sum + p.charCount, 0);
  const totalWords = pages.reduce((sum, p) => sum + p.wordCount, 0);
  const avgCharsPerPage = totalChars / pdfDoc.numPages;
  const isScanned = totalChars === 0 || avgCharsPerPage < 20;

  const warnings: string[] = [];
  if (isScanned) {
    warnings.push(
      "Document appears to be a scanned or image-only PDF with little or no extractable text; OCR is required for full RAG indexing."
    );
  }

  return {
    text: fullText,
    pages,
    metadata: {
      fileName,
      format: "pdf",
      mimeType,
      sizeBytes,
      pageCount: pdfDoc.numPages,
      wordCount: totalWords,
      charCount: totalChars,
      hasTables,
      isScanned,
      headings: uniqueOrdered(allHeadings),
      subheadings: uniqueOrdered(allSubheadings),
      warnings,
    },
  };
}

function parseTextOrMarkdownBuffer(
  buffer: Buffer,
  format: "txt" | "md",
  fileName: string,
  mimeType: string,
  sizeBytes: number
): ParsedDocument {
  // Detect binary/corrupt content disguised as .txt or .md
  if (buffer.includes(0)) {
    throw new AppError(
      `Corrupt or binary content detected in ${format.toUpperCase()} file`,
      422
    );
  }

  const rawUtf8 = buffer.toString("utf8");
  const replacementCount = (rawUtf8.match(/\uFFFD/g) ?? []).length;
  if (rawUtf8.length > 0 && replacementCount / rawUtf8.length > 0.1) {
    throw new AppError(
      `File encoding is invalid or corrupt for ${format.toUpperCase()}`,
      422
    );
  }

  if (!rawUtf8.trim()) {
    throw new AppError("Document is empty and contains no extractable text", 400);
  }

  // Split by form-feed (\f) if present, otherwise treat as 1 logical page
  const rawSections = rawUtf8.includes("\f") ? rawUtf8.split("\f") : [rawUtf8];
  const pages: ParsedPage[] = [];
  const allHeadings: string[] = [];
  const allSubheadings: string[] = [];
  let hasTables = false;

  rawSections.forEach((section, index) => {
    const { text, hasTable } = normalizeTextAndTables(section);
    const { headings, subheadings } = extractTextOrMdHeadings(section, format);

    if (hasTable) hasTables = true;
    allHeadings.push(...headings);
    allSubheadings.push(...subheadings);

    pages.push({
      pageNumber: index + 1,
      text,
      charCount: text.length,
      wordCount: countWords(text),
      hasTable,
      headings,
      subheadings,
    });
  });

  const nonEmptyChars = pages.reduce((sum, p) => sum + p.charCount, 0);
  if (nonEmptyChars === 0) {
    throw new AppError("Document is empty and contains no extractable text", 400);
  }

  const fullText = pages
    .map((p) =>
      pages.length > 1 ? `[Page ${p.pageNumber}]\n${p.text}` : p.text
    )
    .filter(Boolean)
    .join("\n\n");

  return {
    text: fullText,
    pages,
    metadata: {
      fileName,
      format,
      mimeType,
      sizeBytes,
      pageCount: pages.length,
      wordCount: pages.reduce((sum, p) => sum + p.wordCount, 0),
      charCount: nonEmptyChars,
      hasTables,
      isScanned: false,
      headings: uniqueOrdered(allHeadings),
      subheadings: uniqueOrdered(allSubheadings),
      warnings: [],
    },
  };
}

export async function parseDocumentFile(params: {
  filePath: string;
  fileName: string;
  mimeType: string;
}): Promise<ParsedDocument> {
  const format = detectFormat(params.fileName);

  let stat;
  try {
    stat = await fs.stat(params.filePath);
  } catch {
    throw new AppError("Uploaded file could not be read from disk", 500);
  }

  if (stat.size === 0) {
    throw new AppError("Document is empty (0 bytes)", 400);
  }

  const buffer = await fs.readFile(params.filePath);

  if (format === "pdf") {
    return parsePdfBuffer(buffer, params.fileName, params.mimeType, stat.size);
  }

  return parseTextOrMarkdownBuffer(
    buffer,
    format,
    params.fileName,
    params.mimeType,
    stat.size
  );
}
