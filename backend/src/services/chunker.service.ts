import type { ParsedDocument } from "./parser.service";

export interface DocumentChunkInput {
  chunkIndex: number;
  pageNumber: number;
  content: string;
  headings: string[];
  subheadings: string[];
  hasTable: boolean;
}

const DEFAULT_CHUNK_SIZE = 900;
const DEFAULT_CHUNK_OVERLAP = 150;

/**
 * Extracts a clean overlap tail snapped to a sentence or word boundary
 * so chunks never begin with broken half-words.
 */
function extractCleanOverlap(text: string, maxOverlap: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxOverlap) return trimmed;

  const rawTail = trimmed.slice(-maxOverlap);
  const sentenceMatch = rawTail.match(/[.!?]\s+([\s\S]+)$/);
  if (sentenceMatch?.[1] && sentenceMatch[1].length >= 25) {
    return sentenceMatch[1].trim();
  }

  const firstSpace = rawTail.indexOf(" ");
  if (firstSpace > 0 && firstSpace < rawTail.length - 1) {
    return rawTail.slice(firstSpace + 1).trim();
  }

  return rawTail.trim();
}

function isMarkdownTableBlock(block: string): boolean {
  const lines = block.trim().split("\n");
  return (
    lines.length >= 2 &&
    lines[0].trim().startsWith("|") &&
    /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(lines[1].trim())
  );
}

/**
 * Splits an oversized Markdown table by rows while repeating the table header
 * on every continuation chunk so column context is never lost.
 */
function splitOversizedTable(
  tableBlock: string,
  maxChars: number
): string[] {
  const lines = tableBlock
    .trim()
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length <= 3) return [tableBlock.trim()];

  const headerPrefix = `${lines[0]}\n${lines[1]}`;
  const rows = lines.slice(2);
  const chunks: string[] = [];
  let current = headerPrefix;

  for (const row of rows) {
    if ((current + "\n" + row).length > maxChars && current !== headerPrefix) {
      chunks.push(current);
      current = `${headerPrefix}\n${row}`;
    } else {
      current = `${current}\n${row}`;
    }
  }

  if (current !== headerPrefix) {
    chunks.push(current);
  }

  return chunks;
}

/**
 * Splits a single oversized paragraph by sentence/line boundaries with clean overlap.
 */
function splitOversizedBlock(
  block: string,
  maxChars: number,
  overlap: number
): string[] {
  if (isMarkdownTableBlock(block)) {
    return splitOversizedTable(block, maxChars);
  }

  const lines = block.split("\n");
  const chunks: string[] = [];
  let subChunk = "";

  for (const line of lines) {
    if ((subChunk + "\n" + line).length > maxChars && subChunk) {
      chunks.push(subChunk.trim());
      const tail = extractCleanOverlap(subChunk, overlap);
      subChunk = tail ? `${tail}\n${line}` : line;
    } else {
      subChunk = subChunk ? `${subChunk}\n${line}` : line;
    }
  }

  if (subChunk.trim()) {
    chunks.push(subChunk.trim());
  }

  return chunks;
}

function detectBlockHeading(
  block: string,
  knownHeadings: Set<string>,
  knownSubheadings: Set<string>
): { heading?: string; subheading?: string } {
  const firstLine = block.trim().split("\n")[0]?.trim() ?? "";
  if (!firstLine) return {};

  const strippedMd = firstLine.replace(/^#{1,6}\s+/, "").trim();
  if (knownHeadings.has(firstLine) || knownHeadings.has(strippedMd)) {
    return { heading: strippedMd };
  }
  if (knownSubheadings.has(firstLine) || knownSubheadings.has(strippedMd)) {
    return { subheading: strippedMd };
  }
  if (/^#\s+/.test(firstLine)) {
    return { heading: strippedMd };
  }
  if (/^#{2,6}\s+/.test(firstLine)) {
    return { subheading: strippedMd };
  }
  return {};
}

interface SectionChunk {
  text: string;
  hasTable: boolean;
  activeHeading?: string;
  activeSubheading?: string;
}

/**
 * Splits page text into structure-aware chunks:
 * - Starts fresh chunks at heading boundaries (no cross-topic mixing)
 * - Keeps Markdown tables atomic (repeating headers if split)
 * - Uses sentence/word-snapped overlap for continuity
 */
function splitPageIntoSectionChunks(
  text: string,
  knownHeadings: Set<string>,
  knownSubheadings: Set<string>,
  carryHeading?: string,
  maxChars = DEFAULT_CHUNK_SIZE,
  overlap = DEFAULT_CHUNK_OVERLAP
): { chunks: SectionChunk[]; lastHeading?: string } {
  const clean = text.trim();
  if (!clean) return { chunks: [], lastHeading: carryHeading };

  const blocks = clean.split(/\n{2,}/);
  const chunks: SectionChunk[] = [];
  let current = "";
  let currentHasTable = false;
  let activeHeading = carryHeading;
  let activeSubheading: string | undefined;

  const flushCurrent = () => {
    if (!current.trim()) return;
    chunks.push({
      text: current.trim(),
      hasTable: currentHasTable,
      activeHeading,
      activeSubheading,
    });
    current = "";
    currentHasTable = false;
  };

  for (const rawBlock of blocks) {
    const trimmed = rawBlock.trim();
    if (!trimmed) continue;

    const detected = detectBlockHeading(
      trimmed,
      knownHeadings,
      knownSubheadings
    );
    const isTable = isMarkdownTableBlock(trimmed);

    // Flush before a new top-level heading so unrelated sections don't mix
    if (detected.heading && current) {
      flushCurrent();
      activeSubheading = undefined;
    }

    if (detected.heading) activeHeading = detected.heading;
    if (detected.subheading) activeSubheading = detected.subheading;

    if (trimmed.length > maxChars) {
      flushCurrent();
      const parts = splitOversizedBlock(trimmed, maxChars, overlap);
      for (const part of parts) {
        chunks.push({
          text: part,
          hasTable: isTable,
          activeHeading,
          activeSubheading,
        });
      }
      continue;
    }

    if ((current + "\n\n" + trimmed).length > maxChars && current) {
      const prev = current;
      flushCurrent();
      // Only carry overlap across prose blocks, never prepend prose fragments onto tables
      const tail = isTable ? "" : extractCleanOverlap(prev, overlap);
      current = tail ? `${tail}\n\n${trimmed}` : trimmed;
      currentHasTable = isTable;
    } else {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
      if (isTable) currentHasTable = true;
    }
  }

  flushCurrent();
  return { chunks, lastHeading: activeHeading };
}

export function chunkParsedDocument(
  parsed: ParsedDocument
): DocumentChunkInput[] {
  const chunks: DocumentChunkInput[] = [];
  let chunkIndex = 0;
  let carryHeading: string | undefined;

  const docHeadings = new Set(parsed.metadata.headings);
  const docSubheadings = new Set(parsed.metadata.subheadings);

  for (const page of parsed.pages) {
    if (!page.text.trim()) continue;

    const pageHeadings = new Set([...docHeadings, ...page.headings]);
    const pageSubheadings = new Set([...docSubheadings, ...page.subheadings]);

    const { chunks: sectionChunks, lastHeading } = splitPageIntoSectionChunks(
      page.text,
      pageHeadings,
      pageSubheadings,
      carryHeading
    );
    carryHeading = lastHeading;

    for (const sc of sectionChunks) {
      const chunkHeadings = sc.activeHeading
        ? [sc.activeHeading]
        : page.headings.length > 0
        ? page.headings
        : parsed.metadata.headings;

      const chunkSubheadings = sc.activeSubheading
        ? [sc.activeSubheading]
        : page.subheadings.length > 0
        ? page.subheadings
        : parsed.metadata.subheadings;

      chunks.push({
        chunkIndex: chunkIndex++,
        pageNumber: page.pageNumber,
        content: sc.text,
        headings: chunkHeadings,
        subheadings: chunkSubheadings,
        hasTable:
          sc.hasTable || (page.hasTable && sc.text.includes("|") && /\|\s*---/.test(sc.text)),
      });
    }
  }

  // Fallback for scanned PDFs with warnings but no page text
  if (chunks.length === 0 && parsed.metadata.warnings.length > 0) {
    chunks.push({
      chunkIndex: 0,
      pageNumber: 1,
      content: parsed.metadata.warnings.join(" "),
      headings: parsed.metadata.headings,
      subheadings: parsed.metadata.subheadings,
      hasTable: false,
    });
  }

  return chunks;
}
