import { PoolClient } from "pg";
import { query as dbQuery } from "../config/db";
import { AppError } from "../utils/appError";
import {
  embedBatch,
  embedText,
  generateGroundedAnswer,
  RerankCandidate,
  rerankChunks,
  RerankedChunk,
  streamGroundedAnswer,
  toPgVectorLiteral,
} from "./ai.service";
import { bm25Search, Bm25Document } from "./bm25.service";
import {
  ensureUserChat,
  saveChatMessage,
  StoredChatSource,
} from "./chatHistory.service";
import { chunkParsedDocument } from "./chunker.service";
import type { ParsedDocument } from "./parser.service";

interface SearchRow {
  id: string;
  document_id: string;
  document_name: string;
  version: number;
  page_number: number;
  content: string;
  headings: string[];
  subheadings: string[];
  has_table: boolean;
  score: number;
}

export interface HybridSearchResult {
  query: string;
  queryEmbeddingDimensions: number;
  results: RerankedChunk[];
  stats: {
    vectorMatches: number;
    keywordMatches: number;
    fusedCandidates: number;
    returned: number;
  };
}

export async function indexDocumentChunks(
  client: PoolClient,
  params: {
    userId: string;
    documentId: string;
    parsed: ParsedDocument;
  }
): Promise<number> {
  const chunks = chunkParsedDocument(params.parsed);
  if (chunks.length === 0) return 0;

  const textsToEmbed = chunks.map((chunk) => {
    const headerContext = [...chunk.headings, ...chunk.subheadings]
      .filter(Boolean)
      .join(" | ");
    return headerContext
      ? `${headerContext}\n\n${chunk.content}`
      : chunk.content;
  });

  const embeddings = await embedBatch(textsToEmbed, "RETRIEVAL_DOCUMENT");

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const vectorLiteral = toPgVectorLiteral(embeddings[i]);
    const headingText = [...chunk.headings, ...chunk.subheadings].join(" ");

    await client.query(
      `INSERT INTO document_chunks (
         document_id, user_id, chunk_index, page_number, content,
         headings, subheadings, heading_text, has_table, embedding
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::vector)`,
      [
        params.documentId,
        params.userId,
        chunk.chunkIndex,
        chunk.pageNumber,
        chunk.content,
        chunk.headings,
        chunk.subheadings,
        headingText,
        chunk.hasTable,
        vectorLiteral,
      ]
    );
  }

  return chunks.length;
}

export async function hybridSearchAndRerank(params: {
  userId: string;
  query: string;
  topK?: number;
  candidateLimit?: number;
}): Promise<HybridSearchResult> {
  const userQuery = params.query?.trim();
  if (!userQuery) {
    throw new AppError("Search query is required", 400);
  }

  const topK = Math.min(Math.max(params.topK ?? 5, 1), 20);
  const candidateLimit = Math.min(Math.max(params.candidateLimit ?? 20, 5), 50);

  // 1. Convert user query into embedding
  const queryEmbedding = await embedText(userQuery, "RETRIEVAL_QUERY");
  const vectorLiteral = toPgVectorLiteral(queryEmbedding);

  // 2. Semantic Vector Search (only latest document versions)
  const vectorPromise = dbQuery<SearchRow>(
    `SELECT
       dc.id,
       dc.document_id,
       d.original_name AS document_name,
       d.version,
       dc.page_number,
       dc.content,
       dc.headings,
       dc.subheadings,
       dc.has_table,
       (1 - (dc.embedding <=> $1::vector))::float8 AS score
     FROM document_chunks dc
     INNER JOIN documents d ON d.id = dc.document_id
     WHERE dc.user_id = $2 AND d.is_latest = TRUE
     ORDER BY dc.embedding <=> $1::vector ASC
     LIMIT $3`,
    [vectorLiteral, params.userId, candidateLimit]
  );

  // 3. BM25 Lexical Search (only latest document versions for this user)
  const corpusPromise = dbQuery<{
    id: string;
    document_id: string;
    document_name: string;
    version: number;
    page_number: number;
    content: string;
    headings: string[];
    subheadings: string[];
    has_table: boolean;
  }>(
    `SELECT
       dc.id,
       dc.document_id,
       d.original_name AS document_name,
       d.version,
       dc.page_number,
       dc.content,
       dc.headings,
       dc.subheadings,
       dc.has_table
     FROM document_chunks dc
     INNER JOIN documents d ON d.id = dc.document_id
     WHERE dc.user_id = $1 AND d.is_latest = TRUE`,
    [params.userId]
  );

  const [vectorRes, corpusRes] = await Promise.all([
    vectorPromise,
    corpusPromise,
  ]);

  const bm25Docs: Bm25Document[] = corpusRes.rows.map((r) => ({
    id: r.id,
    documentId: r.document_id,
    documentName: r.document_name,
    version: r.version,
    pageNumber: r.page_number,
    content: r.content,
    headings: r.headings,
    subheadings: r.subheadings,
    hasTable: r.has_table,
  }));

  const bm25Matches = bm25Search(userQuery, bm25Docs, candidateLimit);

  // 4. Reciprocal Rank Fusion (RRF)
  const RRF_K = 60;
  const fusedMap = new Map<string, RerankCandidate>();

  vectorRes.rows.forEach((row, idx) => {
    const rank = idx + 1;
    fusedMap.set(row.id, {
      id: row.id,
      documentId: row.document_id,
      documentName: row.document_name,
      version: row.version,
      pageNumber: row.page_number,
      content: row.content,
      headings: row.headings,
      subheadings: row.subheadings,
      hasTable: row.has_table,
      vectorScore: row.score,
      keywordScore: 0,
      rrfScore: 1 / (RRF_K + rank),
    });
  });

  bm25Matches.forEach((match, idx) => {
    const rank = idx + 1;
    const existing = fusedMap.get(match.id);
    if (existing) {
      existing.keywordScore = match.score;
      existing.rrfScore += 1 / (RRF_K + rank);
    } else {
      fusedMap.set(match.id, {
        id: match.id,
        documentId: match.documentId,
        documentName: match.documentName,
        version: match.version,
        pageNumber: match.pageNumber,
        content: match.content,
        headings: match.headings,
        subheadings: match.subheadings,
        hasTable: match.hasTable,
        vectorScore: 0,
        keywordScore: match.score,
        rrfScore: 1 / (RRF_K + rank),
      });
    }
  });

  const fusedCandidates = Array.from(fusedMap.values())
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, 12);

  // 5. Reranker model to fetch the best output
  const reranked = await rerankChunks(userQuery, fusedCandidates, topK);

  return {
    query: userQuery,
    queryEmbeddingDimensions: queryEmbedding.length,
    results: reranked,
    stats: {
      vectorMatches: vectorRes.rows.length,
      keywordMatches: bm25Matches.length,
      fusedCandidates: fusedCandidates.length,
      returned: reranked.length,
    },
  };
}

function isRelevantMatch(chunk: RerankedChunk): boolean {
  // Gemini reranker scores are 0..1 (whereas RRF fallback scores are <= ~0.033)
  if (chunk.rerankReason !== undefined || chunk.rerankScore > 0.1) {
    return chunk.rerankScore >= 0.35;
  }
  return chunk.vectorScore >= 0.48 || chunk.keywordScore >= 1.0;
}

function toStoredSources(chunks: RerankedChunk[]): StoredChatSource[] {
  return chunks.map((r) => ({
    documentId: r.documentId,
    documentName: r.documentName,
    version: r.version,
    pageNumber: r.pageNumber,
    headings: r.headings,
    subheadings: r.subheadings,
    rerankScore: r.rerankScore,
    vectorScore: r.vectorScore,
    keywordScore: r.keywordScore,
    snippet: r.content.slice(0, 800),
  }));
}

export async function ragChatWithDocuments(params: {
  userId: string;
  query: string;
  chatId?: string;
  topK?: number;
}) {
  const cleanQuery = params.query?.trim();
  if (!cleanQuery) {
    throw new AppError("Question is required", 400);
  }

  const chat = await ensureUserChat(params.userId, params.chatId, cleanQuery);

  await saveChatMessage({
    userId: params.userId,
    chatId: chat.id,
    role: "user",
    content: cleanQuery,
  });

  // Ensure the user only queries their own latest uploaded documents
  const hasDocsRes = await dbQuery<{ has_docs: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM documents
       WHERE user_id = $1 AND is_latest = TRUE
     ) AS has_docs`,
    [params.userId]
  );

  if (!hasDocsRes.rows[0]?.has_docs) {
    const answer =
      "You have not uploaded any documents yet. Please upload a PDF, TXT, or Markdown document first so I can answer based on your files.";
    await saveChatMessage({
      userId: params.userId,
      chatId: chat.id,
      role: "assistant",
      content: answer,
      sources: [],
    });
    return {
      chatId: chat.id,
      answer,
      query: cleanQuery,
      sources: [],
      stats: {
        vectorMatches: 0,
        keywordMatches: 0,
        fusedCandidates: 0,
        returned: 0,
      },
    };
  }

  const search = await hybridSearchAndRerank({
    ...params,
    query: cleanQuery,
  });

  const relevantResults = search.results.filter(isRelevantMatch);

  if (relevantResults.length === 0) {
    const answer =
      "I couldn't find that information in your uploaded documents. Please try rephrasing or asking about topics covered in your uploaded files.";
    await saveChatMessage({
      userId: params.userId,
      chatId: chat.id,
      role: "assistant",
      content: answer,
      sources: [],
    });
    return {
      chatId: chat.id,
      answer,
      query: search.query,
      sources: [],
      stats: { ...search.stats, returned: 0 },
    };
  }

  const answer = await generateGroundedAnswer(search.query, relevantResults);
  const sources = toStoredSources(relevantResults);

  await saveChatMessage({
    userId: params.userId,
    chatId: chat.id,
    role: "assistant",
    content: answer,
    sources,
  });

  return {
    chatId: chat.id,
    answer,
    query: search.query,
    sources,
    stats: search.stats,
  };
}

export async function ragChatStreamWithDocuments(
  params: {
    userId: string;
    query: string;
    chatId?: string;
    topK?: number;
  },
  callbacks: {
    onChat?: (chat: { id: string; title: string }) => void;
    onStatus?: (message: string) => void;
    onSources: (
      sources: StoredChatSource[],
      stats: HybridSearchResult["stats"]
    ) => void;
    onToken: (token: string) => void;
  }
): Promise<void> {
  const cleanQuery = params.query?.trim();
  if (!cleanQuery) {
    throw new AppError("Question is required", 400);
  }

  const chat = await ensureUserChat(params.userId, params.chatId, cleanQuery);
  callbacks.onChat?.({ id: chat.id, title: chat.title });

  await saveChatMessage({
    userId: params.userId,
    chatId: chat.id,
    role: "user",
    content: cleanQuery,
  });

  callbacks.onStatus?.("Checking workspace documents...");

  const hasDocsRes = await dbQuery<{ has_docs: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM documents
       WHERE user_id = $1 AND is_latest = TRUE
     ) AS has_docs`,
    [params.userId]
  );

  if (!hasDocsRes.rows[0]?.has_docs) {
    const fallback =
      "You have not uploaded any documents yet. Please upload a PDF, TXT, or Markdown document first so I can answer based on your files.";
    callbacks.onSources([], {
      vectorMatches: 0,
      keywordMatches: 0,
      fusedCandidates: 0,
      returned: 0,
    });
    callbacks.onToken(fallback);
    await saveChatMessage({
      userId: params.userId,
      chatId: chat.id,
      role: "assistant",
      content: fallback,
      sources: [],
    });
    return;
  }

  callbacks.onStatus?.("Searching your documents...");

  const search = await hybridSearchAndRerank({
    ...params,
    query: cleanQuery,
  });

  const relevantResults = search.results.filter(isRelevantMatch);

  if (relevantResults.length === 0) {
    const noMatchAnswer =
      "I couldn't find that information in your uploaded documents. Please try rephrasing or asking about topics covered in your uploaded files.";
    callbacks.onSources([], { ...search.stats, returned: 0 });
    callbacks.onToken(noMatchAnswer);
    await saveChatMessage({
      userId: params.userId,
      chatId: chat.id,
      role: "assistant",
      content: noMatchAnswer,
      sources: [],
    });
    return;
  }

  const sources = toStoredSources(relevantResults);

  callbacks.onSources(sources, { ...search.stats, returned: sources.length });

  callbacks.onStatus?.("Generating answer...");
  const fullAnswer = await streamGroundedAnswer(
    search.query,
    relevantResults,
    callbacks.onToken
  );

  await saveChatMessage({
    userId: params.userId,
    chatId: chat.id,
    role: "assistant",
    content: fullAnswer,
    sources,
  });
}
