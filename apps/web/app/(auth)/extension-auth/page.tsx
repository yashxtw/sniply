"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/primitives";

function ExtensionAuthContent() {
  const searchParams = useSearchParams();
  const redirectUri = searchParams.get("redirect_uri") ?? "";
  const codeChallenge = searchParams.get("code_challenge") ?? "";
  const state = searchParams.get("state") ?? "";

  const [error, setError] = useState<string | null>(null);
  const [authorizing, setAuthorizing] = useState(false);

  const isValidParams = Boolean(redirectUri && codeChallenge && state);

  useEffect(() => {
    if (!isValidParams) {
      setError("Missing PKCE authorization parameters.");
    }
  }, [isValidParams]);

  const handleAuthorize = async () => {
    setError(null);
    setAuthorizing(true);
    try {
      const response = await fetch("/api/auth/extension/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codeChallenge, redirectUri }),
      });

      const payload = (await response.json()) as {
        success: boolean;
        data?: { code: string };
        error?: { message: string };
      };

      if (!response.ok || !payload.success || !payload.data?.code) {
        setError(payload.error?.message ?? "Failed to authorize Chrome extension.");
        return;
      }

      const target = new URL(redirectUri);
      target.searchParams.set("code", payload.data.code);
      target.searchParams.set("state", state);
      window.location.href = target.toString();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authorization failed.");
    } finally {
      setAuthorizing(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md space-y-5 rounded-[12px] border border-border bg-surface p-7 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">Connect Sniply Chrome Extension</h1>
            <p className="text-xs text-muted">
              Authorize via single-use PKCE code exchange.
            </p>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-muted">
          Clicking authorize grants your local Sniply browser extension access to sync
          notes and highlights with your account. No tokens are placed in the URL.
        </p>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Button
          onClick={handleAuthorize}
          disabled={!isValidParams || authorizing}
          className="w-full"
        >
          {authorizing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          Authorize Extension
        </Button>
      </div>
    </div>
  );
}

export default function ExtensionAuthPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <ExtensionAuthContent />
    </Suspense>
  );
}
