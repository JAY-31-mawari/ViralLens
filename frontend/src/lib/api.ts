import type {
  ChatMessage,
  ChatSource,
  ChatSummary,
  DocumentItem,
  User,
} from "@/types";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "http://localhost:5000";

const TOKEN_KEY = "virallens_jwt_token";

export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (!token) {
    window.localStorage.removeItem(TOKEN_KEY);
    return;
  }
  window.localStorage.setItem(TOKEN_KEY, token);
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers);

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error(
      "Unable to reach the backend server. Make sure it is running on " +
        API_BASE_URL
    );
  }

  const data = (await response.json().catch(() => ({}))) as {
    error?: string;
  } & T;

  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }

  return data;
}

export async function apiSignup(params: {
  name: string;
  email: string;
  password: string;
}): Promise<{ user: User; token: string }> {
  const data = await apiRequest<{ user: User; token: string }>(
    "/api/auth/signup",
    {
      method: "POST",
      body: JSON.stringify(params),
    }
  );
  setAuthToken(data.token);
  return data;
}

export async function apiLogin(params: {
  email: string;
  password: string;
}): Promise<{ user: User; token: string }> {
  const data = await apiRequest<{ user: User; token: string }>(
    "/api/auth/login",
    {
      method: "POST",
      body: JSON.stringify(params),
    }
  );
  setAuthToken(data.token);
  return data;
}

export async function apiGetMe(): Promise<User> {
  const data = await apiRequest<{ user: User }>("/api/auth/me", {
    method: "GET",
  });
  return data.user;
}

export async function apiUpdateMe(name: string): Promise<User> {
  const data = await apiRequest<{ user: User }>("/api/auth/me", {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
  return data.user;
}

export async function apiListDocuments(): Promise<DocumentItem[]> {
  const data = await apiRequest<{ documents: DocumentItem[] }>(
    "/api/documents",
    {
      method: "GET",
    }
  );
  return data.documents;
}

export async function apiUploadDocuments(
  files: FileList | File[]
): Promise<DocumentItem[]> {
  const formData = new FormData();
  for (const file of Array.from(files)) {
    formData.append("files", file);
  }

  const data = await apiRequest<{ documents: DocumentItem[] }>(
    "/api/documents/upload",
    {
      method: "POST",
      body: formData,
    }
  );
  return data.documents;
}

export async function apiDeleteDocument(id: string): Promise<void> {
  await apiRequest<{ message: string }>(`/api/documents/${id}`, {
    method: "DELETE",
  });
}

export interface RagChatResponse {
  answer: string;
  query: string;
  sources: ChatSource[];
  stats: {
    vectorMatches: number;
    keywordMatches: number;
    fusedCandidates: number;
    returned: number;
  };
}

export async function apiChatWithDocuments(
  query: string,
  topK = 5
): Promise<RagChatResponse> {
  return apiRequest<RagChatResponse>("/api/documents/chat", {
    method: "POST",
    body: JSON.stringify({ query, topK }),
  });
}

export async function apiChatWithDocumentsStream(
  query: string,
  handlers: {
    onChat?: (chat: { id: string; title: string }) => void;
    onStatus?: (message: string) => void;
    onSources?: (sources: ChatSource[]) => void;
    onToken?: (token: string) => void;
  },
  options: { chatId?: string; topK?: number } = {}
): Promise<void> {
  const token = getAuthToken();
  const headers = new Headers({ "Content-Type": "application/json" });
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/documents/chat/stream`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        query,
        chatId: options.chatId,
        topK: options.topK ?? 5,
      }),
    });
  } catch {
    throw new Error(
      "Unable to reach the backend server. Make sure it is running on " +
        API_BASE_URL
    );
  }

  if (!response.ok || !response.body) {
    const errData = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new Error(errData.error || `Request failed (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processEventBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    const payload = JSON.parse(rawData) as {
      chat?: { id: string; title: string };
      message?: string;
      sources?: ChatSource[];
      text?: string;
      error?: string;
    };

    if (eventName === "chat" && payload.chat) {
      handlers.onChat?.(payload.chat);
    } else if (eventName === "status" && payload.message) {
      handlers.onStatus?.(payload.message);
    } else if (eventName === "sources" && payload.sources) {
      handlers.onSources?.(payload.sources);
    } else if (eventName === "token" && payload.text) {
      handlers.onToken?.(payload.text);
    } else if (eventName === "error") {
      throw new Error(payload.error || "Streaming error occurred");
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? "";

    for (const block of blocks) {
      if (block.trim()) {
        processEventBlock(block);
      }
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer);
  }
}

export async function apiGetChatHistory(): Promise<ChatMessage[]> {
  const data = await apiRequest<{ messages: ChatMessage[] }>(
    "/api/documents/chat/history",
    {
      method: "GET",
    }
  );
  return data.messages;
}

export async function apiClearChatHistory(): Promise<void> {
  await apiRequest<{ message: string }>("/api/documents/chat/history", {
    method: "DELETE",
  });
}

export async function apiListChats(): Promise<ChatSummary[]> {
  const data = await apiRequest<{ chats: ChatSummary[] }>(
    "/api/documents/chats",
    {
      method: "GET",
    }
  );
  return data.chats;
}

export async function apiGetChatMessages(
  chatId: string
): Promise<ChatMessage[]> {
  const data = await apiRequest<{ messages: ChatMessage[] }>(
    `/api/documents/chats/${chatId}/messages`,
    {
      method: "GET",
    }
  );
  return data.messages;
}

export async function apiDeleteChat(chatId: string): Promise<void> {
  await apiRequest<{ message: string }>(`/api/documents/chats/${chatId}`, {
    method: "DELETE",
  });
}
