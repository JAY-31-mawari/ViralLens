"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, FileText, ArrowRight, Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export default function SignupPage() {
  const router = useRouter();
  const { user, isLoading, signup } = useAuth();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isLoading && user) {
      router.replace("/");
    }
  }, [isLoading, user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setSubmitting(true);

    const res = await signup({ name, email, password });
    if (!res.ok) {
      setError(res.error);
      setSubmitting(false);
      return;
    }

    setName("");
    setEmail("");
    setPassword("");
    setShowPassword(false);
    setError("");
    setSubmitting(false);
    router.replace("/");
  };

  if (isLoading || user) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="h-5 w-5 rounded-full border-2 border-[#e5e7eb] border-t-[#37352f] animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between px-4 py-8">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <Link href="/signup" className="flex items-center gap-2 text-[#37352f]">
          <span className="h-7 w-7 rounded-md border border-[#e5e7eb] bg-[#fbfbfa] flex items-center justify-center">
            <FileText className="h-4 w-4 text-[#37352f]" strokeWidth={1.75} />
          </span>
          <span className="text-sm font-semibold tracking-tight">ViralLens</span>
        </Link>
        <Link
          href="/login"
          className="inline-flex items-center rounded-lg border border-[#d4d4d0] bg-[#f3f3f1] px-3 py-1.5 text-xs font-medium text-[#37352f] hover:bg-[#e7e7e4] transition-colors"
        >
          Log in
        </Link>
      </header>

      <main className="w-full max-w-[380px] mx-auto my-auto py-12">
        <div className="mb-7">
          <h1 className="text-2xl font-semibold tracking-tight text-[#37352f]">
            Create your account
          </h1>
          <p className="mt-1.5 text-sm text-[#787774]">
            Upload documents and chat with them in a clean workspace.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          autoComplete="on"
          className="rounded-xl border border-[#e5e7eb] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-4"
        >
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-xs text-red-700"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="name"
              className="block text-xs font-medium text-[#37352f] mb-1.5"
            >
              Full name
            </label>
            <input
              id="name"
              name="name"
              type="text"
              autoComplete="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Alex Rivera"
              className="w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-sm text-[#37352f] placeholder:text-[#a8a7a3] focus:outline-none focus:border-[#9ca3af] focus:ring-2 focus:ring-[#37352f]/5 transition"
            />
          </div>

          <div>
            <label
              htmlFor="email"
              className="block text-xs font-medium text-[#37352f] mb-1.5"
            >
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-sm text-[#37352f] placeholder:text-[#a8a7a3] focus:outline-none focus:border-[#9ca3af] focus:ring-2 focus:ring-[#37352f]/5 transition"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-medium text-[#37352f] mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 pr-9 text-sm text-[#37352f] placeholder:text-[#a8a7a3] focus:outline-none focus:border-[#9ca3af] focus:ring-2 focus:ring-[#37352f]/5 transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#787774] hover:text-[#37352f] p-0.5"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <Eye className="h-4 w-4" strokeWidth={1.75} />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#37352f] px-4 py-2 text-sm font-medium text-white hover:bg-[#2a2924] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} />
                Creating account...
              </>
            ) : (
              <>
                Sign up
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
              </>
            )}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-[#787774]">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-medium text-[#37352f] underline underline-offset-4 hover:text-black"
          >
            Log in
          </Link>
        </p>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-[11px] text-[#a8a7a3]">
        Minimalist Document Workspace
      </footer>
    </div>
  );
}
