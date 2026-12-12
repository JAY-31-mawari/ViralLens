import { query } from "../config/db";
import { AppError } from "../utils/appError";

export interface StoredChatSource {
  documentId: string;
  documentName: string;
  version: number;
  pageNumber: number;
  headings: string[];
  subheadings: string[];
  rerankScore: number;
  vectorScore: number;
  keywordScore: number;
  snippet: string;
}

export interface ChatRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageRecord {
  id: string;
  chatId: string | null;
  role: "user" | "assistant";
  content: string;
  sources: StoredChatSource[];
  createdAt: string;
}

interface ChatRow {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface ChatMessageRow {
  id: string;
  chat_id: string | null;
  role: "user" | "assistant";
  content: string;
  sources: StoredChatSource[];
  created_at: string;
}

function toChatRecord(row: ChatRow): ChatRecord {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toChatMessageRecord(row: ChatMessageRow): ChatMessageRecord {
  return {
    id: row.id,
    chatId: row.chat_id,
    role: row.role,
    content: row.content,
    sources: Array.isArray(row.sources) ? row.sources : [],
    createdAt: row.created_at,
  };
}

function deriveChatTitle(text?: string): string {
  const clean = text?.trim().replace(/\s+/g, " ") ?? "";
  if (!clean) return "New chat";
  return clean.length > 52 ? `${clean.slice(0, 52)}...` : clean;
}

export async function listUserChats(userId: string): Promise<ChatRecord[]> {
  const result = await query<ChatRow>(
    `SELECT id, title, created_at, updated_at
     FROM chats
     WHERE user_id = $1
     ORDER BY updated_at DESC`,
    [userId]
  );

  return result.rows.map(toChatRecord);
}

export async function createUserChat(
  userId: string,
  title?: string
): Promise<ChatRecord> {
  const result = await query<ChatRow>(
    `INSERT INTO chats (user_id, title)
     VALUES ($1, $2)
     RETURNING id, title, created_at, updated_at`,
    [userId, deriveChatTitle(title)]
  );

  return toChatRecord(result.rows[0]);
}

export async function ensureUserChat(
  userId: string,
  chatId?: string,
  firstMessage?: string
): Promise<ChatRecord> {
  if (chatId) {
    const existing = await query<ChatRow>(
      `SELECT id, title, created_at, updated_at
       FROM chats
       WHERE id = $1 AND user_id = $2`,
      [chatId, userId]
    );
    if (existing.rows[0]) {
      return toChatRecord(existing.rows[0]);
    }
    throw new AppError("Chat not found", 404);
  }

  return createUserChat(userId, firstMessage);
}

export async function deleteUserChat(
  userId: string,
  chatId: string
): Promise<void> {
  const result = await query<{ id: string }>(
    `DELETE FROM chats
     WHERE id = $1 AND user_id = $2
     RETURNING id`,
    [chatId, userId]
  );

  if (result.rows.length === 0) {
    throw new AppError("Chat not found", 404);
  }
}

export async function listChatMessages(
  userId: string,
  chatId?: string
): Promise<ChatMessageRecord[]> {
  if (chatId) {
    const result = await query<ChatMessageRow>(
      `SELECT id, chat_id, role, content, sources, created_at
       FROM chat_messages
       WHERE user_id = $1 AND chat_id = $2
       ORDER BY created_at ASC`,
      [userId, chatId]
    );
    return result.rows.map(toChatMessageRecord);
  }

  const result = await query<ChatMessageRow>(
    `SELECT id, chat_id, role, content, sources, created_at
     FROM chat_messages
     WHERE user_id = $1
     ORDER BY created_at ASC`,
    [userId]
  );

  return result.rows.map(toChatMessageRecord);
}

export async function saveChatMessage(params: {
  userId: string;
  chatId: string;
  role: "user" | "assistant";
  content: string;
  sources?: StoredChatSource[];
}): Promise<ChatMessageRecord> {
  const result = await query<ChatMessageRow>(
    `INSERT INTO chat_messages (user_id, chat_id, role, content, sources)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     RETURNING id, chat_id, role, content, sources, created_at`,
    [
      params.userId,
      params.chatId,
      params.role,
      params.content,
      JSON.stringify(params.sources ?? []),
    ]
  );

  if (params.role === "user") {
    await query(
      `UPDATE chats
       SET updated_at = NOW(),
           title = CASE WHEN title = 'New chat' THEN $3 ELSE title END
       WHERE id = $1 AND user_id = $2`,
      [params.chatId, params.userId, deriveChatTitle(params.content)]
    );
  } else {
    await query(
      `UPDATE chats SET updated_at = NOW() WHERE id = $1 AND user_id = $2`,
      [params.chatId, params.userId]
    );
  }

  return toChatMessageRecord(result.rows[0]);
}

export async function clearChatMessages(userId: string): Promise<void> {
  await query("DELETE FROM chats WHERE user_id = $1", [userId]);
  await query("DELETE FROM chat_messages WHERE user_id = $1", [userId]);
}
