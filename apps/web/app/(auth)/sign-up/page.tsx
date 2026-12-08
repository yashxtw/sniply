"use client";

import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Button, Input } from "@/components/ui/primitives";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export default function SignUpPage() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const origin = window.location.origin;
      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: displayName.trim()
            ? { display_name: displayName.trim() }
            : undefined,
          emailRedirectTo: `${origin}/auth/callback`,
        },
      });
      if (signUpErr) {
        setError(signUpErr.message);
        return;
      }
      if (!data.session) {
        setVerificationSent(true);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create account.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm space-y-6 rounded-2xl border-2 border-ink bg-surface p-7 shadow-brutal">
        <div className="space-y-1.5 text-center">
          <Link href="/" className="mx-auto inline-flex items-center gap-2">
            <Image
              src="/logo.png"
              alt="Sniply"
              width={32}
              height={32}
              className="h-8 w-8 object-contain"
            />
            <span className="font-display text-base font-bold">Sniply</span>
          </Link>
          <h1 className="pt-2 font-display text-xl font-bold tracking-tight">
            Create account
          </h1>
          <p className="text-xs text-muted">
            Sync highlights across Chrome and your web workspace.
          </p>
        </div>

        {verificationSent ? (
          <div className="space-y-3 rounded-lg border border-success/30 bg-success/10 p-4 text-xs text-success">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4" />
              Verify your email
            </div>
            <p className="leading-relaxed">
              We sent a confirmation link to <strong>{email}</strong>. Open the link to
              activate your Sniply account.
            </p>
            <Link
              href="/sign-in"
              className="inline-block font-medium underline"
            >
              Return to sign in
            </Link>
          </div>
        ) : (
          <>
            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="displayName" className="text-xs font-medium">
                  Display name
                </label>
                <Input
                  id="displayName"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alex Rivera"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="email" className="text-xs font-medium">
                  Email
                </label>
                <Input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="password" className="text-xs font-medium">
                  Password
                </label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                />
              </div>

              <Button type="submit" disabled={loading} className="w-full">
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Create account
              </Button>
            </form>
          </>
        )}

        <p className="text-center text-xs text-muted">
          Already have an account?{" "}
          <Link href="/sign-in" className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
