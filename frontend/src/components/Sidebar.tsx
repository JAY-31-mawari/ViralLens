"use client";

import React, { useState } from "react";
import {
  FileText,
  FolderOpen,
  MessageSquare,
  Plus,
  Trash2,
  Upload,
  User as UserIcon,
  ChevronDown,
  ChevronRight,
  Loader2,
  X,
} from "lucide-react";
import type { ChatSummary, DocumentItem, User } from "@/types";
import { formatFileSize } from "@/lib/docChat";

interface SidebarProps {
  user: User;
  documents: DocumentItem[];
  chats: ChatSummary[];
  activeChatId: string | null;
  activeView: "chat" | "documents";
  isOpen: boolean;
  isUploading: boolean;
  isThinking: boolean;
  deletingDocIds: string[];
  deletingChatIds: string[];
  onClose: () => void;
  onSelectView: (view: "chat" | "documents") => void;
  onNewChat: () => void;
  onSelectChat: (chatId: string) => void;
  onDeleteChat: (chatId: string) => void;
  onDeleteDoc: (docId: string) => void;
  onTriggerUpload: () => void;
  onOpenProfile: () => void;
}

export function Sidebar({
  user,
  documents,
  chats,
  activeChatId,
  activeView,
  isOpen,
  isUploading,
  isThinking,
  deletingDocIds,
  deletingChatIds,
  onClose,
  onSelectView,
  onNewChat,
  onSelectChat,
  onDeleteChat,
  onDeleteDoc,
  onTriggerUpload,
  onOpenProfile,
}: SidebarProps) {
  const [docsExpanded, setDocsExpanded] = useState(true);

  const initials = user.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-30 bg-black/20 lg:hidden"
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#fbfbfa] border-r border-[#e5e7eb] flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Top brand & mobile close */}
        <div className="h-12 px-3 flex items-center justify-between border-b border-[#e5e7eb]">
          <div className="flex items-center gap-2 px-1">
            <span className="h-6 w-6 rounded-md border border-[#e5e7eb] bg-white flex items-center justify-center">
              <FileText className="h-3.5 w-3.5 text-[#37352f]" strokeWidth={1.75} />
            </span>
            <span className="text-sm font-semibold tracking-tight text-[#37352f]">
              ViralLens
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="lg:hidden p-1 rounded-md text-[#787774] hover:bg-[#efefed] hover:text-[#37352f]"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Primary navigation & upload */}
        <div className="p-2.5 space-y-1.5">
          <button
            type="button"
            disabled={isThinking}
            onClick={() => {
              onNewChat();
              onClose();
            }}
            className="w-full flex items-center gap-2 rounded-lg bg-[#37352f] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#2a2924] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            New chat
          </button>

          <button
            type="button"
            onClick={onTriggerUpload}
            disabled={isUploading}
            className="w-full flex items-center gap-2 rounded-lg border border-[#e5e7eb] bg-white px-2.5 py-1.5 text-xs font-medium text-[#37352f] hover:bg-[#f3f3f1] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {isUploading ? (
              <Loader2 className="h-3.5 w-3.5 text-[#5f5e5b] animate-spin" strokeWidth={1.75} />
            ) : (
              <Upload className="h-3.5 w-3.5 text-[#5f5e5b]" strokeWidth={1.75} />
            )}
            {isUploading ? "Uploading..." : "Upload document"}
          </button>
        </div>

        {/* Scrollable Documents + Chats */}
        <div className="flex-1 overflow-y-auto px-2 py-1 space-y-4">
          {/* Documents section */}
          <div>
            <div className="flex items-center justify-between px-1.5 py-1">
              <button
                type="button"
                onClick={() => {
                  onSelectView("documents");
                  setDocsExpanded(true);
                  onClose();
                }}
                className={`flex-1 flex items-center gap-1.5 text-left rounded-md px-1.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  activeView === "documents"
                    ? "bg-[#efefed] text-[#37352f]"
                    : "text-[#787774] hover:bg-[#efefed] hover:text-[#37352f]"
                }`}
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>Documents</span>
                <span className="ml-auto text-[11px] text-[#9b9a97] tabular-nums">
                  {documents.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDocsExpanded((prev) => !prev)}
                aria-label={docsExpanded ? "Collapse documents" : "Expand documents"}
                className="p-1 rounded-md text-[#787774] hover:bg-[#efefed] hover:text-[#37352f] cursor-pointer"
              >
                {docsExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
              </button>
            </div>

            {docsExpanded && (
              <div className="mt-1 space-y-0.5 pl-1">
                {documents.length === 0 ? (
                  <p className="px-2.5 py-2 text-[11px] text-[#9b9a97]">
                    No documents uploaded yet.
                  </p>
                ) : (
                  documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="group flex items-center gap-2 rounded-md px-2 py-1.5 text-xs text-[#5f5e5b] hover:bg-[#efefed]/70 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectView("documents");
                          onClose();
                        }}
                        className="flex-1 flex items-center gap-2 min-w-0 text-left cursor-pointer"
                      >
                        <FileText
                          className="h-3.5 w-3.5 shrink-0 text-[#787774]"
                          strokeWidth={1.75}
                        />
                        <span className="truncate font-medium text-[#37352f]">
                          {doc.name}
                        </span>
                      </button>
                      <span className="text-[10px] text-[#9b9a97] shrink-0 group-hover:hidden">
                        {formatFileSize(doc.size)}
                      </span>
                      <button
                        type="button"
                        disabled={deletingDocIds.includes(doc.id)}
                        onClick={() => onDeleteDoc(doc.id)}
                        aria-label={`Remove ${doc.name}`}
                        className={`p-0.5 rounded text-[#787774] hover:text-red-600 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer ${
                          deletingDocIds.includes(doc.id)
                            ? "inline-flex"
                            : "hidden group-hover:inline-flex"
                        }`}
                      >
                        {deletingDocIds.includes(doc.id) ? (
                          <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                        ) : (
                          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                        )}
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Chats section */}
          <div>
            <div className="px-3 py-1 flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-[#9b9a97]">
              <span>Chats</span>
              <span className="tabular-nums">{chats.length}</span>
            </div>
            <div className="mt-1 space-y-0.5">
              {chats.length === 0 ? (
                <p className="px-3 py-1.5 text-[11px] text-[#9b9a97]">
                  No saved chats yet.
                </p>
              ) : (
                chats.map((chat) => {
                  const isActive =
                    activeView === "chat" && activeChatId === chat.id;
                  const isDeleting = deletingChatIds.includes(chat.id);
                  return (
                    <div
                      key={chat.id}
                      className={`group flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                        isActive
                          ? "bg-[#efefed] text-[#37352f] font-medium"
                          : "text-[#5f5e5b] hover:bg-[#efefed]/70"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isThinking || isDeleting}
                        onClick={() => {
                          onSelectChat(chat.id);
                          onClose();
                        }}
                        className="flex-1 flex items-center gap-2 min-w-0 text-left disabled:opacity-60 cursor-pointer"
                      >
                        <MessageSquare
                          className="h-3.5 w-3.5 shrink-0 text-[#787774]"
                          strokeWidth={1.75}
                        />
                        <span className="truncate">{chat.title}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isDeleting || isThinking}
                        onClick={() => onDeleteChat(chat.id)}
                        aria-label={`Delete chat ${chat.title}`}
                        className={`p-0.5 rounded text-[#787774] hover:text-red-600 disabled:opacity-60 disabled:cursor-not-allowed transition-opacity cursor-pointer ${
                          isDeleting
                            ? "opacity-100"
                            : "opacity-0 group-hover:opacity-100"
                        }`}
                      >
                        {isDeleting ? (
                          <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                        ) : (
                          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Profile option pinned at bottom */}
        <div className="p-2.5 border-t border-[#e5e7eb]">
          <button
            type="button"
            onClick={onOpenProfile}
            className="w-full flex items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-[#efefed] transition-colors cursor-pointer"
          >
            <div className="h-7 w-7 rounded-full border border-[#e5e7eb] bg-white flex items-center justify-center text-[11px] font-semibold text-[#37352f] shrink-0">
              {initials || <UserIcon className="h-3.5 w-3.5" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[#37352f] truncate">
                {user.name}
              </div>
              <div className="text-[11px] text-[#787774] truncate">
                {user.email}
              </div>
            </div>
            <span className="text-[11px] text-[#787774] border border-[#e5e7eb] bg-white rounded px-1.5 py-0.5">
              Profile
            </span>
          </button>
        </div>
      </aside>
    </>
  );
}
