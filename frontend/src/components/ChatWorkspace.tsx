"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  FileText,
  Loader2,
  Menu,
  Paperclip,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  ChatMessage,
  ChatSource,
  ChatSummary,
  DocumentItem,
  User,
} from "@/types";
import {
  apiChatWithDocumentsStream,
  apiDeleteChat,
  apiDeleteDocument,
  apiGetChatMessages,
  apiListChats,
  apiListDocuments,
  apiUploadDocuments,
} from "@/lib/api";
import { formatFileSize } from "@/lib/docChat";
import { Sidebar } from "./Sidebar";
import { ProfileModal } from "./ProfileModal";

interface ChatWorkspaceProps {
  user: User;
  onLogout: () => void;
  onUpdateProfileName: (name: string) => Promise<void> | void;
}

function cleanMarkdownSymbols(text: string): string {
  return text
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,!?;:]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "• ");
}

function isNoMatchResponse(content: string): boolean {
  const lower = content.toLowerCase();
  return (
    lower.includes("couldn't find") ||
    lower.includes("could not find") ||
    lower.includes("not found in") ||
    lower.includes("have not uploaded any documents")
  );
}

function renderTextWithVersionHighlight(text: string): React.ReactNode {
  const cleaned = cleanMarkdownSymbols(text);
  const parts = cleaned.split(/(\b(?:version\s+\d+|v\d+)\b)/gi);

  return parts.map((part, idx) => {
    if (/^(?:version\s+\d+|v\d+)$/i.test(part)) {
      return (
        <span
          key={idx}
          className="inline-block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-xs font-medium text-emerald-700 align-baseline"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function ChatWorkspace({
  user,
  onLogout,
  onUpdateProfileName,
}: ChatWorkspaceProps) {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [docsLoading, setDocsLoading] = useState<boolean>(true);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState<boolean>(true);
  const [deletingChatIds, setDeletingChatIds] = useState<string[]>([]);
  const [activeSource, setActiveSource] = useState<ChatSource | null>(null);
  const [activeView, setActiveView] = useState<"chat" | "documents">("chat");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [input, setInput] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState<string[]>([]);
  const [deletingDocIds, setDeletingDocIds] = useState<string[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [streamStatus, setStreamStatus] = useState<string>(
    "Searching your documents...",
  );
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;

    Promise.all([apiListDocuments(), apiListChats()])
      .then(async ([docs, chatList]) => {
        if (cancelled) return;
        setDocuments(docs);
        setChats(chatList);
        setErrorBanner(null);

        if (chatList.length > 0) {
          const firstChatId = chatList[0].id;
          setActiveChatId(firstChatId);
          const msgs = await apiGetChatMessages(firstChatId);
          if (!cancelled) {
            setMessages(msgs);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorBanner(
            err instanceof Error ? err.message : "Failed to load workspace data",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setDocsLoading(false);
          setChatLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, isThinking]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || isUploading) return;

    const fileNames = Array.from(files).map((f) => f.name);
    setIsUploading(true);
    setUploadingFiles(fileNames);
    setErrorBanner(null);

    try {
      const uploaded = await apiUploadDocuments(files);
      // Replace older version in state if the same filename was re-uploaded
      setDocuments((prev) => {
        const uploadedNames = new Set(uploaded.map((d) => d.name));
        const remaining = prev.filter((d) => !uploadedNames.has(d.name));
        return [...uploaded, ...remaining];
      });
      setUploadNotice(
        `Uploaded & indexed ${uploaded.length} ${
          uploaded.length === 1 ? "document" : "documents"
        }`,
      );
      setTimeout(() => setUploadNotice(null), 2600);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to upload document",
      );
    } finally {
      setIsUploading(false);
      setUploadingFiles([]);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const triggerUpload = () => {
    if (isUploading) return;
    fileInputRef.current?.click();
  };

  const handleDeleteDoc = async (docId: string) => {
    if (deletingDocIds.includes(docId)) return;
    setErrorBanner(null);
    setDeletingDocIds((prev) => [...prev, docId]);
    try {
      await apiDeleteDocument(docId);
      // Refresh list from backend so if an earlier version was promoted, state stays accurate
      const updated = await apiListDocuments();
      setDocuments(updated);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to delete document"
      );
    } finally {
      setDeletingDocIds((prev) => prev.filter((id) => id !== docId));
    }
  };

  const handleNewChat = () => {
    if (isThinking) return;
    setActiveChatId(null);
    setMessages([]);
    setActiveSource(null);
    setActiveView("chat");
  };

  const handleSelectChat = async (chatId: string) => {
    if (isThinking || deletingChatIds.includes(chatId)) return;
    setActiveView("chat");
    setActiveSource(null);
    if (chatId === activeChatId) return;

    setActiveChatId(chatId);
    setChatLoading(true);
    setErrorBanner(null);
    try {
      const msgs = await apiGetChatMessages(chatId);
      setMessages(msgs);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to load chat messages",
      );
    } finally {
      setChatLoading(false);
    }
  };

  const handleDeleteChat = async (chatId: string) => {
    if (deletingChatIds.includes(chatId) || isThinking) return;
    setErrorBanner(null);
    setDeletingChatIds((prev) => [...prev, chatId]);
    try {
      await apiDeleteChat(chatId);
      const remaining = chats.filter((c) => c.id !== chatId);
      setChats(remaining);

      if (activeChatId === chatId) {
        setActiveSource(null);
        if (remaining.length > 0) {
          const nextId = remaining[0].id;
          setActiveChatId(nextId);
          setChatLoading(true);
          const msgs = await apiGetChatMessages(nextId);
          setMessages(msgs);
          setChatLoading(false);
        } else {
          setActiveChatId(null);
          setMessages([]);
        }
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to delete chat",
      );
    } finally {
      setDeletingChatIds((prev) => prev.filter((id) => id !== chatId));
    }
  };

  const sendMessage = async (textOverride?: string) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || isThinking) return;

    setErrorBanner(null);

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    const assistantId = crypto.randomUUID();
    const initialAssistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
    };

    let liveMessages = [...messages, userMsg, initialAssistantMsg];
    setMessages(liveMessages);
    setInput("");
    setIsThinking(true);
    setStreamStatus("Searching your documents...");

    const updateAssistant = (updater: (msg: ChatMessage) => ChatMessage) => {
      liveMessages = liveMessages.map((m) =>
        m.id === assistantId ? updater(m) : m,
      );
      setMessages(liveMessages);
    };

    try {
      await apiChatWithDocumentsStream(
        trimmed,
        {
          onChat: (createdChat) => {
            setActiveChatId(createdChat.id);
            setChats((prev) => {
              const without = prev.filter((c) => c.id !== createdChat.id);
              const now = new Date().toISOString();
              return [
                {
                  id: createdChat.id,
                  title: createdChat.title,
                  createdAt: now,
                  updatedAt: now,
                },
                ...without,
              ];
            });
          },
          onStatus: (statusMsg) => {
            setStreamStatus(statusMsg);
          },
          onSources: (sources) => {
            const uniqueDocs = Array.from(
              new Set(sources.map((s) => s.documentName)),
            );
            updateAssistant((m) => ({
              ...m,
              referencedDocs: uniqueDocs,
              sources,
            }));
          },
          onToken: (token) => {
            updateAssistant((m) => ({
              ...m,
              content: m.content + token,
            }));
          },
        },
        { chatId: activeChatId ?? undefined, topK: 5 },
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to get response";
      setErrorBanner(message);
      updateAssistant((m) => ({
        ...m,
        content: m.content || `Unable to process your request: ${message}`,
      }));
    } finally {
      setIsThinking(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div
      className="flex h-screen w-full bg-white text-[#37352f] overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isUploading) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (!isUploading) {
          handleFilesSelected(e.dataTransfer.files);
        }
      }}
    >
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        disabled={isUploading}
        accept=".pdf,.txt,.md,.markdown"
        className="hidden"
        onChange={(e) => handleFilesSelected(e.target.files)}
      />

      {/* Drag overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-50 bg-white/85 backdrop-blur-[1px] flex items-center justify-center p-6 pointer-events-none">
          <div className="rounded-xl border-2 border-dashed border-[#9ca3af] bg-[#fbfbfa] px-10 py-8 text-center">
            <Upload
              className="h-7 w-7 mx-auto text-[#37352f] mb-2"
              strokeWidth={1.75}
            />
            <p className="text-sm font-medium text-[#37352f]">
              Drop documents to upload
            </p>
            <p className="text-xs text-[#787774] mt-1">
              Supports PDF, TXT, and Markdown (.md)
            </p>
          </div>
        </div>
      )}

      {/* Left Sidebar */}
      <Sidebar
        user={user}
        documents={documents}
        chats={chats}
        activeChatId={activeChatId}
        activeView={activeView}
        isOpen={sidebarOpen}
        isUploading={isUploading}
        isThinking={isThinking}
        deletingDocIds={deletingDocIds}
        deletingChatIds={deletingChatIds}
        onClose={() => setSidebarOpen(false)}
        onSelectView={setActiveView}
        onNewChat={handleNewChat}
        onSelectChat={handleSelectChat}
        onDeleteChat={handleDeleteChat}
        onDeleteDoc={handleDeleteDoc}
        onTriggerUpload={triggerUpload}
        onOpenProfile={() => setProfileOpen(true)}
      />

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 bg-white">
        {/* Top bar */}
        <header className="h-12 px-4 border-b border-[#e5e7eb] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
              className="lg:hidden p-1.5 rounded-md text-[#787774] hover:bg-[#efefed] hover:text-[#37352f]"
            >
              <Menu className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <h1 className="text-sm font-medium text-[#37352f] truncate">
              {activeView === "documents" ? "Documents" : "Document Chatbot"}
            </h1>

            {activeView === "chat" && (
              <span className="hidden sm:inline-flex items-center rounded-md border border-[#e5e7eb] bg-[#fbfbfa] px-2 py-0.5 text-[11px] text-[#787774]">
                {docsLoading
                  ? "Loading documents..."
                  : documents.length === 0
                    ? "No documents uploaded"
                    : `${documents.length} ${
                        documents.length === 1 ? "document" : "documents"
                      } indexed`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {uploadNotice && (
              <span className="hidden sm:inline-flex items-center gap-1 rounded-md border border-[#e5e7eb] bg-[#fbfbfa] px-2.5 py-1 text-xs text-[#37352f]">
                <Check className="h-3 w-3 text-emerald-600" strokeWidth={2.5} />
                {uploadNotice}
              </span>
            )}

            {activeView === "chat" && messages.length > 0 && (
              <button
                type="button"
                disabled={isThinking}
                onClick={handleNewChat}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-xs font-medium text-[#37352f] hover:bg-[#f3f3f1] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                New chat
              </button>
            )}

            <button
              type="button"
              onClick={triggerUpload}
              disabled={isUploading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#37352f] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#2a2924] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {isUploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
              ) : (
                <Upload className="h-3.5 w-3.5" strokeWidth={2} />
              )}
              {isUploading ? "Uploading..." : "Upload document"}
            </button>
          </div>
        </header>

        {isUploading && (
          <div
            role="status"
            aria-live="polite"
            className="px-4 py-2.5 bg-[#fbfbfa] border-b border-[#e5e7eb] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Loader2
                className="h-4 w-4 text-[#37352f] animate-spin shrink-0"
                strokeWidth={2}
              />
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#37352f] truncate">
                  Uploading &amp; indexing{" "}
                  {uploadingFiles.length === 1
                    ? uploadingFiles[0]
                    : `${uploadingFiles.length} documents`}
                  ...
                </p>
                <p className="text-[11px] text-[#787774]">
                  Parsing text, tables, and generating vector embeddings. Please
                  wait before starting another upload.
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded border border-[#e5e7eb] bg-white px-2 py-0.5 text-[11px] font-medium text-[#5f5e5b]">
              In progress
            </span>
          </div>
        )}

        {errorBanner && (
          <div className="px-4 py-2 bg-red-50 border-b border-red-200 flex items-center justify-between text-xs text-red-700">
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="underline hover:text-red-900 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main View */}
        {activeView === "documents" ? (
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-8">
            <div className="max-w-3xl mx-auto">
              <div className="flex items-center justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-lg font-semibold text-[#37352f]">
                    Uploaded Documents
                  </h2>
                  <p className="text-xs text-[#787774] mt-0.5">
                    Only the latest version of your documents is indexed and
                    queried by your workspace chatbot.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={triggerUpload}
                  disabled={isUploading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#37352f] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#2a2924] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" strokeWidth={2} />
                  {isUploading ? "Uploading..." : "Upload document"}
                </button>
              </div>

              {docsLoading ? (
                <div className="py-12 text-center text-xs text-[#787774]">
                  Loading documents...
                </div>
              ) : documents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#d4d4d0] bg-[#fbfbfa] p-10 text-center">
                  <FileText
                    className="h-8 w-8 mx-auto text-[#9b9a97] mb-3"
                    strokeWidth={1.5}
                  />
                  <p className="text-sm font-medium text-[#37352f]">
                    No documents uploaded yet
                  </p>
                  <p className="text-xs text-[#787774] mt-1 mb-4">
                    Upload a PDF, TXT, or Markdown (.md) file to get started.
                  </p>
                  <button
                    type="button"
                    onClick={triggerUpload}
                    disabled={isUploading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4d4d0] bg-white px-3.5 py-1.5 text-xs font-medium text-[#37352f] hover:bg-[#f3f3f1] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isUploading ? (
                      <Loader2 className="h-3.5 w-3.5 text-[#5f5e5b] animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5 text-[#5f5e5b]" />
                    )}
                    {isUploading ? "Uploading..." : "Choose files"}
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-[#e5e7eb] divide-y divide-[#e5e7eb] bg-white overflow-hidden">
                  {documents.map((doc) => {
                    const meta = doc.parsed?.metadata;
                    return (
                      <div
                        key={doc.id}
                        className="flex items-start justify-between gap-4 p-4 hover:bg-[#fbfbfa] transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span className="mt-0.5 h-7 w-7 rounded-md border border-[#e5e7eb] bg-[#fbfbfa] flex items-center justify-center shrink-0">
                            <FileText
                              className="h-3.5 w-3.5 text-[#5f5e5b]"
                              strokeWidth={1.75}
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-medium text-[#37352f] truncate">
                                {doc.name}
                              </p>
                              {doc.version && (
                                <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                                  v{doc.version}
                                </span>
                              )}
                              {meta?.hasTables && (
                                <span className="rounded border border-[#e5e7eb] bg-white px-1.5 py-0.5 text-[10px] text-[#787774]">
                                  Tables
                                </span>
                              )}
                              {meta?.isScanned && (
                                <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-700">
                                  Scanned PDF
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#787774] mt-0.5">
                              {formatFileSize(doc.size)}
                              {meta?.pageCount
                                ? ` · ${meta.pageCount} ${
                                    meta.pageCount === 1 ? "page" : "pages"
                                  }`
                                : ""}
                              {" · "}Uploaded{" "}
                              {new Date(doc.createdAt).toLocaleDateString()}
                            </p>
                            {meta && meta.headings.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {meta.headings.slice(0, 4).map((h) => (
                                  <span
                                    key={h}
                                    className="rounded bg-[#efefed] px-1.5 py-0.5 text-[10px] text-[#5f5e5b]"
                                  >
                                    {h}
                                  </span>
                                ))}
                              </div>
                            )}
                            <p className="text-xs text-[#5f5e5b] mt-2 line-clamp-2">
                              {doc.content}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDeleteDoc(doc.id)}
                          aria-label={`Delete ${doc.name}`}
                          className="p-1.5 rounded-md border border-[#e5e7eb] bg-white text-[#787774] hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Chat messages */}
            <div className="flex-1 overflow-y-auto px-4 py-6">
              <div className="max-w-2xl mx-auto">
                {chatLoading ? (
                  <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#787774]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading chat history...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-16 text-center">
                    <div className="h-10 w-10 rounded-xl border border-[#e5e7eb] bg-[#fbfbfa] flex items-center justify-center mx-auto mb-4">
                      <Sparkles
                        className="h-5 w-5 text-[#37352f]"
                        strokeWidth={1.5}
                      />
                    </div>
                    <h2 className="text-xl font-semibold tracking-tight text-[#37352f]">
                      Ask anything about your documents
                    </h2>
                    <p className="mt-1.5 text-sm text-[#787774] max-w-md mx-auto">
                      {documents.length === 0
                        ? "Upload PDF, TXT, or Markdown files, then ask questions answered strictly from your workspace documents."
                        : `Hybrid semantic + keyword search across all ${documents.length} ${
                            documents.length === 1 ? "document" : "documents"
                          } in your workspace.`}
                    </p>

                    {documents.length === 0 ? (
                      <div className="mt-7 max-w-sm mx-auto">
                        <button
                          type="button"
                          onClick={triggerUpload}
                          disabled={isUploading}
                          className="w-full rounded-xl border border-dashed border-[#d4d4d0] bg-[#fbfbfa] px-6 py-6 hover:bg-[#f3f3f1] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          {isUploading ? (
                            <Loader2
                              className="h-5 w-5 mx-auto text-[#37352f] mb-2 animate-spin"
                              strokeWidth={1.75}
                            />
                          ) : (
                            <Upload
                              className="h-5 w-5 mx-auto text-[#5f5e5b] mb-2"
                              strokeWidth={1.75}
                            />
                          )}
                          <span className="block text-xs font-medium text-[#37352f]">
                            {isUploading
                              ? "Uploading & indexing document..."
                              : "Click to upload a document"}
                          </span>
                          <span className="block text-[11px] text-[#9b9a97] mt-0.5">
                            {isUploading
                              ? "Please wait until this upload finishes"
                              : "PDF, TXT, or Markdown (.md)"}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
                        {[
                          "Summarize my uploaded documents",
                          "What are the key points?",
                          "List important numbers or tables",
                        ].map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => sendMessage(prompt)}
                            className="rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs font-medium text-[#37352f] hover:bg-[#fbfbfa] transition-colors cursor-pointer"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-5">
                    {messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex ${
                          msg.role === "user" ? "justify-end" : "justify-start"
                        }`}
                      >
                        <div
                          className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                            msg.role === "user"
                              ? "border border-[#e5e7eb] bg-[#fbfbfa] text-[#37352f]"
                              : "border border-[#e5e7eb] bg-white text-[#37352f]"
                          }`}
                        >
                          <div className="whitespace-pre-wrap">
                            {msg.role === "assistant"
                              ? msg.content
                                ? renderTextWithVersionHighlight(msg.content)
                                : isThinking && (
                                    <span className="inline-flex items-center gap-2 text-xs text-[#787774]">
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      {streamStatus}
                                    </span>
                                  )
                              : msg.content}
                          </div>

                          {!isNoMatchResponse(msg.content) &&
                          msg.sources &&
                          msg.sources.length > 0 ? (
                            <div className="mt-3 pt-2.5 border-t border-[#e5e7eb] flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] text-[#9b9a97]">
                                Sources:
                              </span>
                              {msg.sources.map((src, idx) => (
                                <button
                                  type="button"
                                  key={`${src.documentId}-${src.pageNumber}-${idx}`}
                                  onClick={() => setActiveSource(src)}
                                  title="Click to inspect source snippet"
                                  className="inline-flex items-center gap-1.5 rounded border border-[#e5e7eb] bg-[#fbfbfa] px-1.5 py-0.5 text-[11px] text-[#5f5e5b] hover:bg-[#efefed] hover:border-[#d4d4d0] hover:text-[#37352f] transition-colors cursor-pointer"
                                >
                                  <FileText className="h-2.5 w-2.5" />
                                  <span>{src.documentName}</span>
                                  <span className="rounded border border-emerald-200 bg-emerald-50 px-1 py-0 text-[10px] font-medium text-emerald-700">
                                    v{src.version}
                                  </span>
                                  <span>p.{src.pageNumber}</span>
                                </button>
                              ))}
                            </div>
                          ) : (
                            !isNoMatchResponse(msg.content) &&
                            msg.referencedDocs &&
                            msg.referencedDocs.length > 0 && (
                              <div className="mt-3 pt-2.5 border-t border-[#e5e7eb] flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] text-[#9b9a97]">
                                  Sources:
                                </span>
                                {msg.referencedDocs.map((docName) => (
                                  <span
                                    key={docName}
                                    className="inline-flex items-center gap-1 rounded border border-[#e5e7eb] bg-[#fbfbfa] px-1.5 py-0.5 text-[11px] text-[#5f5e5b]"
                                  >
                                    <FileText className="h-2.5 w-2.5" />
                                    {docName}
                                  </span>
                                ))}
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    ))}

                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>
            </div>

            {/* Chat Composer */}
            <div className="px-4 pb-5 pt-2 bg-white">
              <div className="max-w-2xl mx-auto">
                <div className="rounded-xl border border-[#e5e7eb] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-[#9ca3af] transition-colors">
                  <textarea
                    rows={2}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={
                      documents.length === 0
                        ? "Upload a document first, then ask a question..."
                        : "Ask a question across all your uploaded documents..."
                    }
                    className="w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-sm text-[#37352f] placeholder:text-[#a8a7a3] focus:outline-none"
                  />
                  <div className="flex items-center justify-between px-3 pb-2.5 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={triggerUpload}
                        disabled={isUploading}
                        title="Upload document"
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#d4d4d0] bg-white px-2.5 py-1 text-xs font-medium text-[#37352f] hover:bg-[#f3f3f1] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        {isUploading ? (
                          <Loader2
                            className="h-3.5 w-3.5 text-[#5f5e5b] animate-spin"
                            strokeWidth={1.75}
                          />
                        ) : (
                          <Paperclip
                            className="h-3.5 w-3.5 text-[#5f5e5b]"
                            strokeWidth={1.75}
                          />
                        )}
                        {isUploading ? "Uploading..." : "Upload"}
                      </button>
                      {documents.length > 0 && (
                        <span className="text-[11px] text-[#9b9a97] hidden sm:inline">
                          Searching all {documents.length}{" "}
                          {documents.length === 1 ? "doc" : "docs"}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => sendMessage()}
                      disabled={!input.trim() || isThinking}
                      aria-label="Send message"
                      className="inline-flex items-center justify-center h-8 w-8 rounded-lg bg-[#37352f] text-white hover:bg-[#2a2924] disabled:bg-[#e5e7eb] disabled:text-[#787774] transition-colors cursor-pointer"
                    >
                      <ArrowUp className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Source Snippet Preview Drawer */}
      {activeSource && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/20"
          onClick={() => setActiveSource(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="source-drawer-title"
        >
          <div
            className="w-full max-w-md h-full bg-white border-l border-[#e5e7eb] shadow-xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-12 px-4 border-b border-[#e5e7eb] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="h-4 w-4 text-[#5f5e5b] shrink-0" />
                <h2
                  id="source-drawer-title"
                  className="text-sm font-semibold text-[#37352f] truncate"
                >
                  Source Preview
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveSource(null)}
                aria-label="Close source preview"
                className="p-1 rounded-md text-[#787774] hover:bg-[#efefed] hover:text-[#37352f] cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div>
                <p className="text-sm font-semibold text-[#37352f] break-words">
                  {activeSource.documentName}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    v{activeSource.version}
                  </span>
                  <span className="rounded border border-[#e5e7eb] bg-[#fbfbfa] px-2 py-0.5 text-[11px] text-[#5f5e5b]">
                    Page {activeSource.pageNumber}
                  </span>
                </div>
              </div>

              {(activeSource.headings.length > 0 ||
                activeSource.subheadings.length > 0) && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#9b9a97]">
                    Section Context
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeSource.headings.map((h) => (
                      <span
                        key={`h-${h}`}
                        className="rounded bg-[#efefed] px-2 py-0.5 text-[11px] font-medium text-[#37352f]"
                      >
                        {h}
                      </span>
                    ))}
                    {activeSource.subheadings.map((sh) => (
                      <span
                        key={`sh-${sh}`}
                        className="rounded border border-[#e5e7eb] bg-[#fbfbfa] px-2 py-0.5 text-[11px] text-[#5f5e5b]"
                      >
                        {sh}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-[#e5e7eb] bg-[#fbfbfa] p-2.5">
                  <div className="text-[10px] text-[#787774]">Rerank</div>
                  <div className="text-xs font-semibold text-[#37352f] tabular-nums mt-0.5">
                    {activeSource.rerankScore.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#e5e7eb] bg-[#fbfbfa] p-2.5">
                  <div className="text-[10px] text-[#787774]">Vector</div>
                  <div className="text-xs font-semibold text-[#37352f] tabular-nums mt-0.5">
                    {Math.round(activeSource.vectorScore * 100)}%
                  </div>
                </div>
                <div className="rounded-lg border border-[#e5e7eb] bg-[#fbfbfa] p-2.5">
                  <div className="text-[10px] text-[#787774]">BM25</div>
                  <div className="text-xs font-semibold text-[#37352f] tabular-nums mt-0.5">
                    {activeSource.keywordScore.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-medium uppercase tracking-wider text-[#9b9a97]">
                  Retrieved Chunk
                </p>
                <div className="rounded-xl border border-[#e5e7eb] bg-[#fbfbfa] p-4 text-xs leading-relaxed text-[#37352f] whitespace-pre-wrap">
                  {activeSource.snippet}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Profile Modal */}
      {profileOpen && (
        <ProfileModal
          user={user}
          documentCount={documents.length}
          messageCount={messages.length}
          onClose={() => setProfileOpen(false)}
          onUpdateName={onUpdateProfileName}
          onLogout={() => {
            setProfileOpen(false);
            onLogout();
          }}
        />
      )}
    </div>
  );
}
