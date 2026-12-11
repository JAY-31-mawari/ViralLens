import type { ChatSource, DocumentItem, User } from "@/types";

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
