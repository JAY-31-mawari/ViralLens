import type { DocumentItem } from "@/types";

const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "csv",
  "json",
  "log",
  "html",
  "xml",
  "yaml",
  "yml",
  "ts",
  "tsx",
  "js",
  "jsx",
  "py",
]);

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function extractDocumentContent(file: File): Promise<string> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const isTextLike =
    file.type.startsWith("text/") ||
    file.type === "application/json" ||
    TEXT_EXTENSIONS.has(ext);

  if (isTextLike) {
    try {
      const text = await file.text();
      return text.slice(0, 100_000).trim();
    } catch {
      return "";
    }
  }

  // Fallback for binary formats (PDF, DOCX, etc.) in a pure frontend environment
  return `[Uploaded ${ext.toUpperCase() || "document"} file: "${file.name}" (${formatFileSize(
    file.size
  )}). Ready for document-level Q&A and summarization.]`;
}

export function generateDocumentReply(
  query: string,
  docs: DocumentItem[]
): { answer: string; referencedDocs: string[] } {
  if (docs.length === 0) {
    return {
      answer:
        "You haven't uploaded any documents yet. Use the **Upload** button in the top bar or sidebar to add a document (`.txt`, `.md`, `.pdf`, `.docx`, `.csv`, `.json`), and I'll answer questions based on its contents.",
      referencedDocs: [],
    };
  }

  const normalizedQuery = query.toLowerCase();
  const terms = normalizedQuery
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const scored = docs.map((doc) => {
    const contentLower = doc.content.toLowerCase();
    const nameLower = doc.name.toLowerCase();
    let score = 0;

    for (const term of terms) {
      if (nameLower.includes(term)) score += 3;
      if (contentLower.includes(term)) score += 2;
    }

    // Extract relevant snippet
    const sentences = doc.content
      .split(/(?<=[.!?\n])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    let bestSentence = sentences[0] ?? "";
    let bestSentenceScore = -1;

    for (const sentence of sentences) {
      const sLower = sentence.toLowerCase();
      let sScore = 0;
      for (const term of terms) {
        if (sLower.includes(term)) sScore += 1;
      }
      if (sScore > bestSentenceScore) {
        bestSentenceScore = sScore;
        bestSentence = sentence;
      }
    }

    return { doc, score, bestSentence, bestSentenceScore };
  });

  scored.sort((a, b) => b.score - a.score);
  const topMatches = scored.filter((item) => item.score > 0).slice(0, 3);
  const activeMatches = topMatches.length > 0 ? topMatches : scored.slice(0, 2);

  const referencedDocs = activeMatches.map((m) => m.doc.name);

  if (
    normalizedQuery.includes("summary") ||
    normalizedQuery.includes("summarize") ||
    normalizedQuery.includes("overview") ||
    normalizedQuery.includes("what is") ||
    normalizedQuery.includes("about")
  ) {
    const lines = activeMatches.map(({ doc, bestSentence }) => {
      const preview =
        doc.content.length > 260
          ? `${doc.content.slice(0, 260).trim()}...`
          : doc.content;
      const snippet = bestSentence && bestSentence.length > 20 ? bestSentence : preview;
      return `• **${doc.name}** (${formatFileSize(doc.size)}): ${snippet}`;
    });

    return {
      answer: `Here is a summary based on your uploaded ${
        activeMatches.length === 1 ? "document" : "documents"
      }:\n\n${lines.join("\n\n")}`,
      referencedDocs,
    };
  }

  if (topMatches.length > 0) {
    const excerpts = topMatches.map(({ doc, bestSentence }) => {
      const snippet =
        bestSentence.length > 280
          ? `${bestSentence.slice(0, 280).trim()}...`
          : bestSentence;
      return `From **${doc.name}**:\n> "${snippet}"`;
    });

    return {
      answer: `Based on your uploaded ${
        topMatches.length === 1 ? "document" : "documents"
      }, here is what I found:\n\n${excerpts.join("\n\n")}`,
      referencedDocs,
    };
  }

  const docNames = docs.map((d) => `**${d.name}**`).join(", ");
  return {
    answer: `I checked ${docNames}, but didn't find an exact keyword match for "${query}". Try asking for a summary or mentioning specific terms from your uploaded document.`,
    referencedDocs: docs.slice(0, 2).map((d) => d.name),
  };
}
