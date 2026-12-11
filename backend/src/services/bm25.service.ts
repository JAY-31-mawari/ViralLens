export interface Bm25Document {
  id: string;
  documentId: string;
  documentName: string;
  version: number;
  pageNumber: number;
  content: string;
  headings: string[];
  subheadings: string[];
  hasTable: boolean;
}

export interface Bm25Match extends Bm25Document {
  score: number;
}

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "have",
  "how",
  "in",
  "is",
  "it",
  "its",
  "many",
  "much",
  "of",
  "on",
  "or",
  "should",
  "that",
  "the",
  "their",
  "there",
  "these",
  "this",
  "to",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "will",
  "with",
]);

/**
 * Tokenizes text for BM25 while preserving numbers, decimals, and hyphenated codes.
 */
export function tokenizeForBm25(text: string): string[] {
  const normalized = text
    .toLowerCase()
    .replace(/,/g, "") // normalize 20,000 -> 20000 for numeric matching
    .replace(/[^\w.\s-]/g, " ");

  const rawTokens = normalized.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];

  for (const tok of rawTokens) {
    const clean = tok.replace(/^[.-]+|[.-]+$/g, "");
    if (!clean || STOP_WORDS.has(clean)) continue;
    tokens.push(clean);
  }

  return tokens;
}

/**
 * Ranks chunks using Okapi BM25 (k1 = 1.5, b = 0.75) with heading/subheading boost.
 */
export function bm25Search(
  query: string,
  docs: Bm25Document[],
  limit = 20,
  k1 = 1.5,
  b = 0.75
): Bm25Match[] {
  const queryTokens = Array.from(new Set(tokenizeForBm25(query)));
  if (queryTokens.length === 0 || docs.length === 0) return [];

  const tokenizedDocs = docs.map((doc) => {
    const bodyTokens = tokenizeForBm25(doc.content);
    const headingTokens = tokenizeForBm25(
      [...doc.headings, ...doc.subheadings].join(" ")
    );

    const tfMap = new Map<string, number>();
    for (const t of bodyTokens) {
      tfMap.set(t, (tfMap.get(t) ?? 0) + 1);
    }
    // Boost heading/subheading matches
    for (const t of headingTokens) {
      tfMap.set(t, (tfMap.get(t) ?? 0) + 2);
    }

    return {
      doc,
      tfMap,
      length: bodyTokens.length + headingTokens.length,
    };
  });

  const N = tokenizedDocs.length;
  const avgdl =
    tokenizedDocs.reduce((sum, d) => sum + d.length, 0) / Math.max(N, 1);

  // Document frequency for each query term
  const dfMap = new Map<string, number>();
  for (const qt of queryTokens) {
    let df = 0;
    for (const td of tokenizedDocs) {
      if (td.tfMap.has(qt)) df++;
    }
    dfMap.set(qt, df);
  }

  const scored: Bm25Match[] = [];

  for (const td of tokenizedDocs) {
    let score = 0;

    for (const qt of queryTokens) {
      const tf = td.tfMap.get(qt) ?? 0;
      if (tf === 0) continue;

      const df = dfMap.get(qt) ?? 0;
      const idf = Math.log((N - df + 0.5) / (df + 0.5) + 1);
      const norm = 1 - b + b * (td.length / Math.max(avgdl, 1));
      score += idf * ((tf * (k1 + 1)) / (tf + k1 * norm));
    }

    if (score > 0) {
      scored.push({
        ...td.doc,
        score,
      });
    }
  }

  scored.sort((a, bDoc) => bDoc.score - a.score);
  return scored.slice(0, limit);
}
