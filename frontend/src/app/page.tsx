"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { ChatWorkspace } from "@/components/ChatWorkspace";

export default function HomePage() {
  const router = useRouter();
  const { user, isLoading, logout, updateProfileName } = useAuth();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace("/login");
    }
  }, [isLoading, user, router]);

  if (isLoading || !user) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="h-5 w-5 rounded-full border-2 border-[#e5e7eb] border-t-[#37352f] animate-spin" />
      </div>
    );
  }

  return (
    <ChatWorkspace
      key={user.id}
      user={user}
      onLogout={() => {
        logout();
        router.replace("/login");
      }}
      onUpdateProfileName={updateProfileName}
    />
  );
}
