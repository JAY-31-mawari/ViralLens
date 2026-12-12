export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface StoredAccount extends User {
  password: string;
}

export interface ParsedPage {
  pageNumber: number;
  text: string;
  charCount: number;
  wordCount: number;
  hasTable: boolean;
  headings: string[];
  subheadings: string[];
}

export interface DocumentMetadata {
  fileName: string;
  format: "pdf" | "txt" | "md";
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  wordCount: number;
  charCount: number;
  hasTables: boolean;
  isScanned: boolean;
  headings: string[];
  subheadings: string[];
  warnings: string[];
}

export interface ParsedDocument {
  text: string;
  pages: ParsedPage[];
  metadata: DocumentMetadata;
}

export interface DocumentItem {
  id: string;
  name: string;
  storedName?: string;
  size: number;
  mimeType: string;
  version?: number;
  isLatest?: boolean;
  content: string;
  parsed?: ParsedDocument;
  createdAt: string;
}

export interface ChatSource {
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

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  referencedDocs?: string[];
  sources?: ChatSource[];
}

export interface ChatSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  selectedDocIds: string[];
  updatedAt: string;
}
