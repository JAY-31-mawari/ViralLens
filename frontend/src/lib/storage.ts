import type { ChatMessage, ChatSession, DocumentItem, StoredAccount, User } from "@/types";

const KEYS = {
  USER: "virallens_active_user",
  ACCOUNTS: "virallens_accounts",
  DOCS_PREFIX: "virallens_docs_",
  CHATS_PREFIX: "virallens_chats_",
  MESSAGES_PREFIX: "virallens_messages_",
} as const;

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

function readJson<T>(key: string, fallback: T): T {
  if (!isBrowser()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function getActiveUser(): User | null {
  return readJson<User | null>(KEYS.USER, null);
}

export function setActiveUser(user: User | null): void {
  if (!isBrowser()) return;
  if (!user) {
    window.localStorage.removeItem(KEYS.USER);
    return;
  }
  writeJson(KEYS.USER, user);
}

export function getAccounts(): StoredAccount[] {
  return readJson<StoredAccount[]>(KEYS.ACCOUNTS, []);
}

export function registerAccount(params: {
  name: string;
  email: string;
  password: string;
}): { ok: true; user: User } | { ok: false; error: string } {
  const name = params.name.trim();
  const email = params.email.trim().toLowerCase();
  const password = params.password;

  if (!name) return { ok: false, error: "Please enter your name." };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Please enter a valid email address." };
  }
  if (password.length < 6) {
    return { ok: false, error: "Password must be at least 6 characters." };
  }

  const accounts = getAccounts();
  if (accounts.some((acc) => acc.email.toLowerCase() === email)) {
    return { ok: false, error: "An account with this email already exists." };
  }

  const newAccount: StoredAccount = {
    id: crypto.randomUUID(),
    name,
    email,
    password,
    createdAt: new Date().toISOString(),
  };

  writeJson(KEYS.ACCOUNTS, [...accounts, newAccount]);

  const publicUser: User = {
    id: newAccount.id,
    name: newAccount.name,
    email: newAccount.email,
    createdAt: newAccount.createdAt,
  };
  setActiveUser(publicUser);
  return { ok: true, user: publicUser };
}

export function authenticateAccount(params: {
  email: string;
  password: string;
}): { ok: true; user: User } | { ok: false; error: string } {
  const email = params.email.trim().toLowerCase();
  const password = params.password;

  if (!email) return { ok: false, error: "Please enter your email." };
  if (!password) return { ok: false, error: "Please enter your password." };

  const accounts = getAccounts();
  const match = accounts.find(
    (acc) => acc.email.toLowerCase() === email && acc.password === password
  );

  if (!match) {
    return { ok: false, error: "Invalid email or password." };
  }

  const publicUser: User = {
    id: match.id,
    name: match.name,
    email: match.email,
    createdAt: match.createdAt,
  };
  setActiveUser(publicUser);
  return { ok: true, user: publicUser };
}

export function updateAccountName(userId: string, name: string): User | null {
  const trimmed = name.trim();
  if (!trimmed) return null;

  const accounts = getAccounts();
  const updatedAccounts = accounts.map((acc) =>
    acc.id === userId ? { ...acc, name: trimmed } : acc
  );
  writeJson(KEYS.ACCOUNTS, updatedAccounts);

  const active = getActiveUser();
  if (active && active.id === userId) {
    const nextUser: User = { ...active, name: trimmed };
    setActiveUser(nextUser);
    return nextUser;
  }
  return active;
}

export function getUserDocuments(userId: string): DocumentItem[] {
  return readJson<DocumentItem[]>(`${KEYS.DOCS_PREFIX}${userId}`, []);
}

export function saveUserDocuments(userId: string, docs: DocumentItem[]): void {
  writeJson(`${KEYS.DOCS_PREFIX}${userId}`, docs);
}

export function getUserChats(userId: string): ChatSession[] {
  return readJson<ChatSession[]>(`${KEYS.CHATS_PREFIX}${userId}`, []);
}

export function saveUserChats(userId: string, chats: ChatSession[]): void {
  writeJson(`${KEYS.CHATS_PREFIX}${userId}`, chats);
}

export function getUserMessages(userId: string): ChatMessage[] {
  return readJson<ChatMessage[]>(`${KEYS.MESSAGES_PREFIX}${userId}`, []);
}

export function saveUserMessages(userId: string, messages: ChatMessage[]): void {
  writeJson(`${KEYS.MESSAGES_PREFIX}${userId}`, messages);
}
