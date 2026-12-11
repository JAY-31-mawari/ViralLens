import { NextFunction, Request, Response } from "express";
import {
  deleteUserDocument,
  getParsedUserDocument,
  listUserDocuments,
  saveUploadedDocuments,
} from "../services/document.service";
import {
  hybridSearchAndRerank,
  ragChatStreamWithDocuments,
  ragChatWithDocuments,
} from "../services/rag.service";
import { AppError } from "../utils/appError";

export async function uploadDocuments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }
    const files = (req.files as Express.Multer.File[]) ?? [];
    const documents = await saveUploadedDocuments(req.user.userId, files);
    res.status(201).json({ documents });
  } catch (err) {
    next(err);
  }
}

export async function listDocuments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }
    const documents = await listUserDocuments(req.user.userId);
    res.status(200).json({ documents });
  } catch (err) {
    next(err);
  }
}

export async function getParsedDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }
    const rawId = req.params.id;
    const documentId = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!documentId) {
      throw new AppError("Document ID is required", 400);
    }
    const document = await getParsedUserDocument(req.user.userId, documentId);
    res.status(200).json({ document, parsed: document.parsed });
  } catch (err) {
    next(err);
  }
}

export async function deleteDocument(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }
    const rawId = req.params.id;
    const documentId = Array.isArray(rawId) ? rawId[0] : rawId;
    if (!documentId) {
      throw new AppError("Document ID is required", 400);
    }
    await deleteUserDocument(req.user.userId, documentId);
    res.status(200).json({ message: "Document deleted successfully" });
  } catch (err) {
    next(err);
  }
}

export async function searchDocuments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }
    const { query, topK } = req.body as { query?: string; topK?: number };
    const result = await hybridSearchAndRerank({
      userId: req.user.userId,
      query: query ?? "",
      topK,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function chatWithDocuments(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError("Unauthorized", 401);
    }
    const { query, topK } = req.body as { query?: string; topK?: number };
    const result = await ragChatWithDocuments({
      userId: req.user.userId,
      query: query ?? "",
      topK,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function chatWithDocumentsStream(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user) {
    next(new AppError("Unauthorized", 401));
    return;
  }

  const { query, topK } = req.body as { query?: string; topK?: number };
  if (!query?.trim()) {
    next(new AppError("Question is required", 400));
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await ragChatStreamWithDocuments(
      {
        userId: req.user.userId,
        query,
        topK,
      },
      {
        onStatus: (message) => sendEvent("status", { message }),
        onSources: (sources, stats) => sendEvent("sources", { sources, stats }),
        onToken: (text) => sendEvent("token", { text }),
      }
    );
    sendEvent("done", { ok: true });
    res.end();
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to stream response";
    sendEvent("error", { error: message });
    res.end();
  }
}
