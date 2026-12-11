"use client";

import React, { useState } from "react";
import { LogOut, X, User as UserIcon, FileText, Mail, Loader2 } from "lucide-react";
import type { User } from "@/types";

interface ProfileModalProps {
  user: User;
  documentCount: number;
  messageCount: number;
  onClose: () => void;
  onUpdateName: (name: string) => Promise<void> | void;
  onLogout: () => void;
}

export function ProfileModal({
  user,
  documentCount,
  messageCount,
  onClose,
  onUpdateName,
  onLogout,
}: ProfileModalProps) {
  const [name, setName] = useState(user.name);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const initials = user.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !name.trim()) return;
    setSaving(true);
    try {
      await onUpdateName(name.trim());
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#e5e7eb] bg-white shadow-lg overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#e5e7eb]">
          <h2
            id="profile-modal-title"
            className="text-sm font-semibold text-[#37352f]"
          >
            Profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="p-1 rounded-md text-[#787774] hover:bg-[#efefed] hover:text-[#37352f] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* User header */}
          <div className="flex items-center gap-3.5">
            <div className="h-12 w-12 rounded-full border border-[#e5e7eb] bg-[#fbfbfa] flex items-center justify-center text-sm font-semibold text-[#37352f]">
              {initials || <UserIcon className="h-5 w-5" />}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#37352f] truncate">
                {user.name}
              </p>
              <p className="text-xs text-[#787774] flex items-center gap-1 truncate">
                <Mail className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                {user.email}
              </p>
            </div>
          </div>

          {/* Stats */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg border border-[#e5e7eb] bg-[#fbfbfa] px-3.5 py-2.5">
              <div className="text-[11px] text-[#787774] flex items-center gap-1">
                <FileText className="h-3 w-3" strokeWidth={1.75} />
                Documents
              </div>
              <div className="mt-0.5 text-base font-semibold text-[#37352f] tabular-nums">
                {documentCount}
              </div>
            </div>
            <div className="rounded-lg border border-[#e5e7eb] bg-[#fbfbfa] px-3.5 py-2.5">
              <div className="text-[11px] text-[#787774]">Messages</div>
              <div className="mt-0.5 text-base font-semibold text-[#37352f] tabular-nums">
                {messageCount}
              </div>
            </div>
          </div>

          {/* Edit name */}
          <form onSubmit={handleSave} className="space-y-3">
            <div>
              <label
                htmlFor="profile-name"
                className="block text-xs font-medium text-[#37352f] mb-1.5"
              >
                Display name
              </label>
              <div className="flex gap-2">
                <input
                  id="profile-name"
                  type="text"
                  disabled={saving}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="flex-1 rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-sm text-[#37352f] focus:outline-none focus:border-[#9ca3af] disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs font-medium text-[#37352f] hover:bg-[#f3f3f1] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  {saving && <Loader2 className="h-3 w-3 animate-spin" />}
                  {saving ? "Saving..." : saved ? "Saved" : "Save"}
                </button>
              </div>
            </div>
          </form>
        </div>

        <div className="px-5 py-3.5 bg-[#fbfbfa] border-t border-[#e5e7eb] flex items-center justify-between">
          <span className="text-[11px] text-[#787774]">
            Signed in as {user.email}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
            Log out
          </button>
        </div>
      </div>
    </div>
  );
}
