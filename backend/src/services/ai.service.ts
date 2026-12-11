import { env } from "../config/env";
import { AppError } from "../utils/appError";

const GOOGLE_AI_BASE = "https://generativelanguage.googleapis.com/v1beta";
export const EMBEDDING_DIMENSION = 768;

type EmbeddingTaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

interface GoogleErrorPayload {
  error?: { message?: string; status?: string };
}

interface EmbedContentResponse extends GoogleErrorPayload {
  embedding?: {
    values?: number[];
  };
}

interface BatchEmbedResponse extends GoogleErrorPayload {
  embeddings?: Array<{
    values?: number[];
  }>;
}

interface GenerateContentResponse extends GoogleErrorPayload {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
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

let keyCursor = 0;

function isRetryableKeyError(status: number, message: string): boolean {
  if ([401, 403, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }
  const lower = message.toLowerCase();
  return (
    lower.includes("quota") ||
    lower.includes("rate limit") ||
    lower.includes("resource_exhausted") ||
    lower.includes("api key") ||
    lower.includes("high demand")
  );
}

/**
 * Calls Google AI Studio using round-robin key rotation and automatic failover
 * across all comma-separated keys in GOOGLE_LLM_KEY.
 */
async function callGoogleAiWithRotation<T extends GoogleErrorPayload>(
  endpointPath: string,
  body: unknown,
  validate: (data: T) => boolean,
  operationName: string
): Promise<T> {
  const keys = env.googleLlmKeys;
  const startIdx = keyCursor % keys.length;
  keyCursor = (keyCursor + 1) % keys.length;

  let lastError = "Unknown Google AI error";

  for (let attempt = 0; attempt < keys.length; attempt++) {
    const idx = (startIdx + attempt) % keys.length;
    const apiKey = keys[idx];
    const url = `${GOOGLE_AI_BASE}${endpointPath}?key=${encodeURIComponent(
      apiKey
    )}`;

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = (await res.json().catch(() => ({}))) as T;
      if (res.ok && validate(data)) {
        return data;
      }

      const errMsg = data.error?.message || res.statusText || `HTTP ${res.status}`;
      lastError = errMsg;

      if (attempt < keys.length - 1 && isRetryableKeyError(res.status, errMsg)) {
        console.warn(
          `${operationName}: key #${idx + 1} failed (${res.status}), rotating to next key.`
        );
        continue;
      }

      throw new AppError(`${operationName} failed: ${errMsg}`, 502);
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      lastError = err instanceof Error ? err.message : String(err);
      if (attempt < keys.length - 1) {
        console.warn(
          `${operationName}: key #${idx + 1} network error, rotating to next key.`
        );
        continue;
      }
    }
  }

  throw new AppError(`${operationName} failed: ${lastError}`, 502);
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
  const data = await callGoogleAiWithRotation<EmbedContentResponse>(
    `/models/${model}:embedContent`,
    {
      model: `models/${model}`,
      content: { parts: [{ text: clean }] },
      taskType,
      outputDimensionality: EMBEDDING_DIMENSION,
    },
    (d) => Array.isArray(d.embedding?.values),
    "Google AI embedding"
  );

  return data.embedding!.values!;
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

    const data = await callGoogleAiWithRotation<BatchEmbedResponse>(
      `/models/${model}:batchEmbedContents`,
      { requests },
      (d) => Array.isArray(d.embeddings) && d.embeddings.length === slice.length,
      "Google AI batch embedding"
    );

    for (const emb of data.embeddings!) {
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
    const data = await callGoogleAiWithRotation<GenerateContentResponse>(
      `/models/${model}:generateContent`,
      {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      },
      (d) => Boolean(d.candidates?.[0]?.content?.parts?.[0]?.text),
      "Google AI reranker"
    );

    const rawJson = data.candidates![0].content!.parts![0].text!;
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
Answer the user's questions using only the information available in their uploaded documents. Do not use outside knowledge, assumptions, or internet information. If the answer is not found in the documents, politely say that you couldn't find the information. Never make up facts or details. Keep responses clear, concise, friendly, and professional.
If the sources contain tables, preserve key numbers and facts accurately.
Do NOT mention document names, source citations, page numbers, or version numbers in your answer, as sources and versions are already displayed separately below your response.
Write in clean, natural plain text. Do NOT use Markdown formatting characters such as **, *, ##, #, or backticks. Use simple line breaks or "• " for lists.

Sources:
${context}

User Question: ${queryText}`;

  const data = await callGoogleAiWithRotation<GenerateContentResponse>(
    `/models/${model}:generateContent`,
    {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
    },
    (d) => Boolean(d.candidates?.[0]?.content?.parts?.[0]?.text?.trim()),
    "Google AI answer generation"
  );

  return data.candidates![0].content!.parts![0].text!.trim();
}

function buildGroundedPrompt(queryText: string, chunks: RerankedChunk[]): string {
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

  return `You are ViralLens, a helpful document-based assistant.
Answer the user's questions using only the information available in their uploaded documents. Do not use outside knowledge, assumptions, or internet information. If the answer is not found in the documents, politely say that you couldn't find the information. Never make up facts or details. Keep responses clear, concise, friendly, and professional.
If the sources contain tables, preserve key numbers and facts accurately.
Do NOT mention document names, source citations, page numbers, or version numbers in your answer, as sources and versions are already displayed separately below your response.
Write in clean, natural plain text. Do NOT use Markdown formatting characters such as **, *, ##, #, or backticks. Use simple line breaks or "• " for lists.

Sources:
${context}

User Question: ${queryText}`;
}

/**
 * Streams a grounded RAG answer token-by-token from Google AI Studio using SSE,
 * with automatic key rotation/failover before streaming begins.
 */
export async function streamGroundedAnswer(
  queryText: string,
  chunks: RerankedChunk[],
  onToken: (token: string) => void
): Promise<string> {
  if (chunks.length === 0) {
    const fallback =
      "I couldn't find any relevant information in your uploaded documents. Try uploading a document or rephrasing your question.";
    onToken(fallback);
    return fallback;
  }

  const model = env.geminiRerankModel;
  const prompt = buildGroundedPrompt(queryText, chunks);
  const body = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
  };

  const keys = env.googleLlmKeys;
  const startIdx = keyCursor % keys.length;
  keyCursor = (keyCursor + 1) % keys.length;

  let lastError = "Unknown Google AI streaming error";

  for (let attempt = 0; attempt < keys.length; attempt++) {
    const idx = (startIdx + attempt) % keys.length;
    const apiKey = keys[idx];
    const url = `${GOOGLE_AI_BASE}/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(
      apiKey
    )}`;

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok || !res.body) {
        const errPayload = (await res
          .json()
          .catch(() => ({}))) as GoogleErrorPayload;
        const errMsg =
          errPayload.error?.message || res.statusText || `HTTP ${res.status}`;
        lastError = errMsg;

        if (
          attempt < keys.length - 1 &&
          isRetryableKeyError(res.status, errMsg)
        ) {
          console.warn(
            `Google AI stream: key #${idx + 1} failed (${res.status}), rotating to next key.`
          );
          continue;
        }
        throw new AppError(`Google AI answer streaming failed: ${errMsg}`, 502);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let fullText = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr || jsonStr === "[DONE]") continue;

          try {
            const parsed = JSON.parse(jsonStr) as GenerateContentResponse;
            const delta = parsed.candidates?.[0]?.content?.parts
              ?.map((p) => p.text ?? "")
              .join("");
            if (delta) {
              fullText += delta;
              onToken(delta);
            }
          } catch {
            // Ignore partial/malformed SSE JSON frames
          }
        }
      }

      return fullText.trim();
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      lastError = err instanceof Error ? err.message : String(err);
      if (attempt < keys.length - 1) {
        console.warn(
          `Google AI stream: key #${idx + 1} network error, rotating to next key.`
        );
        continue;
      }
    }
  }

  throw new AppError(`Google AI answer streaming failed: ${lastError}`, 502);
}
