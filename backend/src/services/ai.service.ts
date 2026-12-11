import { env } from "../config/env";
import { AppError } from "../utils/appError";

const GOOGLE_AI_BASE = "https://generativelanguage.googleapis.com/v1beta";
export const EMBEDDING_DIMENSION = 768;

type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

interface EmbedContentResponse {
  embedding?: {
    values?: number[];
  };
  error?: { message?: string };
}

interface BatchEmbedResponse {
  embeddings?: Array<{
    values?: number[];
  }>;
  error?: { message?: string };
}

interface GenerateContentResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: { message?: string };
}

export interface RerankCandidate {
  id: string;
  documentId: string;
  documentName: string;
  version: number;
  pageNumber: number;
  content: string;
  headings: string[];
  subheadings: string[];
  hasTable: boolean;
  vectorScore: number;
  keywordScore: number;
  rrfScore: number;
}

export interface RerankedChunk extends RerankCandidate {
  rerankScore: number;
  rerankReason?: string;
}

export function toPgVectorLiteral(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

/**
 * Generates a 768-d embedding vector using Google AI Studio.
 */
export async function embedText(
  text: string,
  taskType: EmbeddingTaskType = "RETRIEVAL_QUERY"
): Promise<number[]> {
  const clean = text.trim();
  if (!clean) {
    throw new AppError("Cannot generate embedding for empty text", 400);
  }

  const model = env.geminiEmbeddingModel;
  const url = `${GOOGLE_AI_BASE}/models/${model}:embedContent?key=${encodeURIComponent(
    env.googleLlmKey
  )}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: `models/${model}`,
      content: { parts: [{ text: clean }] },
      taskType,
      outputDimensionality: EMBEDDING_DIMENSION,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as EmbedContentResponse;
  if (!res.ok || !data.embedding?.values) {
    throw new AppError(
      `Google AI embedding failed: ${data.error?.message || res.statusText}`,
      502
    );
  }

  return data.embedding.values;
}

/**
 * Batch-embeds document chunks using Google AI Studio.
 */
export async function embedBatch(
  texts: string[],
  taskType: EmbeddingTaskType = "RETRIEVAL_DOCUMENT"
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const model = env.geminiEmbeddingModel;
  const url = `${GOOGLE_AI_BASE}/models/${model}:batchEmbedContents?key=${encodeURIComponent(
    env.googleLlmKey
  )}`;

  const batchSize = 50;
  const allVectors: number[][] = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);
    const requests = slice.map((text) => ({
      model: `models/${model}`,
      content: { parts: [{ text: text.trim() || " " }] },
      taskType,
      outputDimensionality: EMBEDDING_DIMENSION,
    }));

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requests }),
    });

    const data = (await res.json().catch(() => ({}))) as BatchEmbedResponse;
    if (!res.ok || !data.embeddings || data.embeddings.length !== slice.length) {
      throw new AppError(
        `Google AI batch embedding failed: ${data.error?.message || res.statusText}`,
        502
      );
    }

    for (const emb of data.embeddings) {
      if (!emb.values) {
        throw new AppError("Google AI returned an empty embedding vector", 502);
      }
      allVectors.push(emb.values);
    }
  }

  return allVectors;
}

/**
 * Reranks hybrid search candidates using Gemini as a semantic reranker model.
 */
export async function rerankChunks(
  queryText: string,
  candidates: RerankCandidate[],
  topK = 5
): Promise<RerankedChunk[]> {
  if (candidates.length === 0) return [];
  if (candidates.length === 1) {
    return [{ ...candidates[0], rerankScore: 1 }];
  }

  const model = env.geminiRerankModel;
  const url = `${GOOGLE_AI_BASE}/models/${model}:generateContent?key=${encodeURIComponent(
    env.googleLlmKey
  )}`;

  const formattedCandidates = candidates.map((c, idx) => ({
    index: idx,
    documentName: c.documentName,
    pageNumber: c.pageNumber,
    headings: c.headings.slice(0, 5),
    subheadings: c.subheadings.slice(0, 5),
    content: c.content.slice(0, 1200),
  }));

  const prompt = `You are a precision document reranker for a RAG system.
Score each candidate chunk from 0.0 to 1.0 based on how directly and completely it answers the user query.
Consider semantic relevance, exact keyword/entity matches, headings, subheadings, and tables.

User query: ${JSON.stringify(queryText)}

Candidates:
${JSON.stringify(formattedCandidates)}

Return ONLY a JSON array of objects with fields:
- "index": number (matching candidate index)
- "score": number (between 0.0 and 1.0)
- "reason": string (brief 1-sentence reason)`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as GenerateContentResponse;
    const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!res.ok || !rawJson) {
      throw new Error(data.error?.message || "Empty reranker response");
    }

    const parsed = JSON.parse(rawJson) as Array<{
      index: number;
      score: number;
      reason?: string;
    }>;

    const scoreMap = new Map<number, { score: number; reason?: string }>();
    for (const item of parsed) {
      if (typeof item.index === "number" && typeof item.score === "number") {
        scoreMap.set(item.index, {
          score: Math.max(0, Math.min(1, item.score)),
          reason: item.reason,
        });
      }
    }

    const reranked: RerankedChunk[] = candidates.map((candidate, idx) => {
      const entry = scoreMap.get(idx);
      return {
        ...candidate,
        rerankScore: entry ? entry.score : candidate.rrfScore,
        rerankReason: entry?.reason,
      };
    });

    reranked.sort((a, b) => b.rerankScore - a.rerankScore);
    return reranked.slice(0, topK);
  } catch (err) {
    console.warn(
      "Reranker fallback to RRF order:",
      err instanceof Error ? err.message : err
    );
    return candidates
      .slice(0, topK)
      .map((c) => ({ ...c, rerankScore: c.rrfScore }));
  }
}

/**
 * Generates a grounded RAG answer from the reranked document chunks.
 */
export async function generateGroundedAnswer(
  queryText: string,
  chunks: RerankedChunk[]
): Promise<string> {
  if (chunks.length === 0) {
    return "I couldn't find any relevant information in your uploaded documents. Try uploading a document or rephrasing your question.";
  }

  const model = env.geminiRerankModel;
  const url = `${GOOGLE_AI_BASE}/models/${model}:generateContent?key=${encodeURIComponent(
    env.googleLlmKey
  )}`;

  const context = chunks
    .map(
      (c, i) =>
        `[Source ${i + 1}: ${c.documentName} (v${c.version}), Page ${
          c.pageNumber
        }${
          c.headings.length ? ` | Headings: ${c.headings.join(", ")}` : ""
        }]\n${c.content}`
    )
    .join("\n\n---\n\n");

  const prompt = `You are ViralLens, a helpful document-based assistant.
Answer the user's question using ONLY the provided document sources.
If the sources contain tables, preserve key numbers/facts accurately.
Do NOT mention document names, source citations, page numbers, or version numbers in your answer, as sources and versions are already displayed separately below your response.
Write in clean, natural plain text. Do NOT use Markdown formatting characters such as **, *, ##, #, or backticks. Use simple line breaks or "• " for lists.
If the answer is not in the sources, say so clearly.

Sources:
${context}

User Question: ${queryText}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
    }),
  });

  const data = (await res.json().catch(() => ({}))) as GenerateContentResponse;
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!res.ok || !text) {
    throw new AppError(
      `Google AI answer generation failed: ${
        data.error?.message || res.statusText
      }`,
      502
    );
  }

  return text;
}
