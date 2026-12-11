"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";
import type { User } from "@/types";
import {
  apiGetMe,
  apiLogin,
  apiSignup,
  apiUpdateMe,
  getAuthToken,
  setAuthToken,
} from "@/lib/api";

interface AuthContextValue {
  user: User | null;
  isLoading: boolean;
  login: (params: {
    email: string;
    password: string;
  }) => Promise<{ ok: true; user: User } | { ok: false; error: string }>;
  signup: (params: {
    name: string;
    email: string;
    password: string;
  }) => Promise<{ ok: true; user: User } | { ok: false; error: string }>;
  logout: () => void;
  updateProfileName: (name: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    const token = getAuthToken();

    if (!token) {
      Promise.resolve().then(() => {
        if (!cancelled) setIsLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }

    apiGetMe()
      .then((me) => {
        if (!cancelled) {
          setUser(me);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (params: { email: string; password: string }) => {
    try {
      const res = await apiLogin(params);
      setUser(res.user);
      return { ok: true as const, user: res.user };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to log in";
      return { ok: false as const, error: message };
    }
  };

  const signup = async (params: {
    name: string;
    email: string;
    password: string;
  }) => {
    try {
      const res = await apiSignup(params);
      setUser(res.user);
      return { ok: true as const, user: res.user };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to create account";
      return { ok: false as const, error: message };
    }
  };

  const logout = () => {
    setAuthToken(null);
    setUser(null);
  };

  const updateProfileName = async (name: string) => {
    if (!user) return;
    const updated = await apiUpdateMe(name);
    setUser(updated);
  };

  return (
    <AuthContext.Provider
      value={{ user, isLoading, login, signup, logout, updateProfileName }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
