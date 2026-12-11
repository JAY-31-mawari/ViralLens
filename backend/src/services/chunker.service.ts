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
 * Splits a single page's text into overlapping chunks, preserving paragraph
 * and table boundaries where possible.
 */
function splitPageText(
  text: string,
  maxChars = DEFAULT_CHUNK_SIZE,
  overlap = DEFAULT_CHUNK_OVERLAP
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const blocks = clean.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = "";

  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;

    // If a single block (e.g. large table or paragraph) exceeds maxChars, split by lines/sentences
    if (trimmed.length > maxChars) {
      if (current) {
        chunks.push(current.trim());
        current = "";
      }

      const lines = trimmed.split("\n");
      let subChunk = "";
      for (const line of lines) {
        if ((subChunk + "\n" + line).length > maxChars && subChunk) {
          chunks.push(subChunk.trim());
          const tail = subChunk.slice(-overlap);
          subChunk = `${tail}\n${line}`.trim();
        } else {
          subChunk = subChunk ? `${subChunk}\n${line}` : line;
        }
      }
      if (subChunk.trim()) {
        chunks.push(subChunk.trim());
      }
      continue;
    }

    if ((current + "\n\n" + trimmed).length > maxChars && current) {
      chunks.push(current.trim());
      const tail = current.slice(-overlap).trim();
      current = tail ? `${tail}\n\n${trimmed}` : trimmed;
    } else {
      current = current ? `${current}\n\n${trimmed}` : trimmed;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
}

export function chunkParsedDocument(
  parsed: ParsedDocument
): DocumentChunkInput[] {
  const chunks: DocumentChunkInput[] = [];
  let chunkIndex = 0;

  for (const page of parsed.pages) {
    if (!page.text.trim()) continue;

    const pageHeadings =
      page.headings.length > 0 ? page.headings : parsed.metadata.headings;
    const pageSubheadings =
      page.subheadings.length > 0
        ? page.subheadings
        : parsed.metadata.subheadings;

    const pieces = splitPageText(page.text);
    for (const piece of pieces) {
      const hasTable =
        page.hasTable &&
        piece.includes("|") &&
        /\|\s*---/.test(piece);

      chunks.push({
        chunkIndex: chunkIndex++,
        pageNumber: page.pageNumber,
        content: piece,
        headings: pageHeadings,
        subheadings: pageSubheadings,
        hasTable,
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
