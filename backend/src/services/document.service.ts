import fs from "fs/promises";
import path from "path";
import { pool, query } from "../config/db";
import { env } from "../config/env";
import { AppError } from "../utils/appError";
import { parseDocumentFile, ParsedDocument } from "./parser.service";
import { indexDocumentChunks } from "./rag.service";

interface DocumentRow {
  id: string;
  user_id: string;
  original_name: string;
  stored_name: string;
  file_path: string;
  mime_type: string;
  size: string;
  version: number;
  is_latest: boolean;
  created_at: string;
}

export interface DocumentRecord {
  id: string;
  name: string;
  storedName: string;
  mimeType: string;
  size: number;
  version: number;
  isLatest: boolean;
  content: string;
  parsed: ParsedDocument;
  createdAt: string;
}

async function safeRemoveFile(filePath: string): Promise<void> {
  try {
    await fs.unlink(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      console.error("Failed to clean up file:", filePath, err);
    }
  }
}

async function toDocumentRecord(row: DocumentRow): Promise<DocumentRecord> {
  const diskPath = row.file_path || path.join(env.uploadDir, row.stored_name);
  let parsed: ParsedDocument;

  try {
    parsed = await parseDocumentFile({
      filePath: diskPath,
      fileName: row.original_name,
      mimeType: row.mime_type,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to parse stored document";
    parsed = {
      text: "",
      pages: [],
      metadata: {
        fileName: row.original_name,
        format: row.original_name.toLowerCase().endsWith(".pdf")
          ? "pdf"
          : row.original_name.toLowerCase().endsWith(".md") ||
            row.original_name.toLowerCase().endsWith(".markdown")
          ? "md"
          : "txt",
        mimeType: row.mime_type,
        sizeBytes: Number(row.size),
        pageCount: 0,
        wordCount: 0,
        charCount: 0,
        hasTables: false,
        isScanned: false,
        headings: [],
        subheadings: [],
        warnings: [message],
      },
    };
  }

  const content =
    parsed.text ||
    parsed.metadata.warnings[0] ||
    `[Document "${row.original_name}" has no extractable text.]`;

  return {
    id: row.id,
    name: row.original_name,
    storedName: row.stored_name,
    mimeType: row.mime_type,
    size: Number(row.size),
    version: row.version,
    isLatest: row.is_latest,
    content: content.slice(0, 100_000),
    parsed,
    createdAt: row.created_at,
  };
}

export async function saveUploadedDocuments(
  userId: string,
  files: Express.Multer.File[]
): Promise<DocumentRecord[]> {
  if (!files || files.length === 0) {
    throw new AppError("At least one document file is required", 400);
  }

  // Parse and validate every file first before persisting to DB
  const parsedList: { file: Express.Multer.File; parsed: ParsedDocument }[] = [];
  try {
    for (const file of files) {
      const parsed = await parseDocumentFile({
        filePath: file.path,
        fileName: file.originalname,
        mimeType: file.mimetype || "application/octet-stream",
      });
      parsedList.push({ file, parsed });
    }
  } catch (err) {
    await Promise.all(files.map((f) => safeRemoveFile(f.path)));
    throw err;
  }

  const client = await pool.connect();
  const saved: DocumentRecord[] = [];

  try {
    await client.query("BEGIN");

    for (const { file, parsed } of parsedList) {
      // Find latest version for this user + filename
      const versionRes = await client.query<{ max_version: number | null }>(
        `SELECT MAX(version) AS max_version
         FROM documents
         WHERE user_id = $1 AND original_name = $2`,
        [userId, file.originalname]
      );
      const nextVersion = (versionRes.rows[0]?.max_version ?? 0) + 1;

      // Mark older versions as no longer latest so queries only hit current version
      await client.query(
        `UPDATE documents
         SET is_latest = FALSE
         WHERE user_id = $1 AND original_name = $2 AND is_latest = TRUE`,
        [userId, file.originalname]
      );

      const inserted = await client.query<DocumentRow>(
        `INSERT INTO documents (
           user_id, original_name, stored_name, file_path, mime_type, size, version, is_latest
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
         RETURNING id, user_id, original_name, stored_name, file_path, mime_type, size, version, is_latest, created_at`,
        [
          userId,
          file.originalname,
          file.filename,
          file.path,
          file.mimetype || "application/octet-stream",
          file.size,
          nextVersion,
        ]
      );

      const row = inserted.rows[0];
      await indexDocumentChunks(client, {
        userId,
        documentId: row.id,
        parsed,
      });

      const content =
        parsed.text ||
        parsed.metadata.warnings[0] ||
        `[Document "${row.original_name}" has no extractable text.]`;

      saved.push({
        id: row.id,
        name: row.original_name,
        storedName: row.stored_name,
        mimeType: row.mime_type,
        size: Number(row.size),
        version: row.version,
        isLatest: row.is_latest,
        content: content.slice(0, 100_000),
        parsed,
        createdAt: row.created_at,
      });
    }

    await client.query("COMMIT");
    return saved;
  } catch (err) {
    await client.query("ROLLBACK");
    await Promise.all(files.map((f) => safeRemoveFile(f.path)));
    throw err;
  } finally {
    client.release();
  }
}

export async function listUserDocuments(
  userId: string
): Promise<DocumentRecord[]> {
  const result = await query<DocumentRow>(
    `SELECT id, user_id, original_name, stored_name, file_path, mime_type, size, version, is_latest, created_at
     FROM documents
     WHERE user_id = $1 AND is_latest = TRUE
     ORDER BY created_at DESC`,
    [userId]
  );

  return Promise.all(result.rows.map(toDocumentRecord));
}

export async function getParsedUserDocument(
  userId: string,
  documentId: string
): Promise<DocumentRecord> {
  const result = await query<DocumentRow>(
    `SELECT id, user_id, original_name, stored_name, file_path, mime_type, size, version, is_latest, created_at
     FROM documents
     WHERE id = $1 AND user_id = $2 AND is_latest = TRUE`,
    [documentId, userId]
  );

  const row = result.rows[0];
  if (!row) {
    throw new AppError("Document not found", 404);
  }

  return toDocumentRecord(row);
}

export async function deleteUserDocument(
  userId: string,
  documentId: string
): Promise<void> {
  const result = await query<{
    id: string;
    original_name: string;
    stored_name: string;
    file_path: string;
    is_latest: boolean;
  }>(
    `DELETE FROM documents
     WHERE id = $1 AND user_id = $2
     RETURNING id, original_name, stored_name, file_path, is_latest`,
    [documentId, userId]
  );

  const deleted = result.rows[0];
  if (!deleted) {
    throw new AppError("Document not found", 404);
  }

  // If the deleted document was the latest version, promote the most recent prior version if any
  if (deleted.is_latest) {
    await query(
      `UPDATE documents
       SET is_latest = TRUE
       WHERE id = (
         SELECT id FROM documents
         WHERE user_id = $1 AND original_name = $2
         ORDER BY version DESC
         LIMIT 1
       )`,
      [userId, deleted.original_name]
    );
  }

  const diskPath =
    deleted.file_path || path.join(env.uploadDir, deleted.stored_name);

  await safeRemoveFile(diskPath);
}
