"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Link2,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import type { Share } from "@margin/types";
import { formatRelativeTime } from "@margin/utils";
import { Button } from "@/components/ui/primitives";
import { webApiClient } from "@/lib/web-api";

interface ShareDialogProps {
  noteId: string;
  open: boolean;
  onClose: () => void;
  onShareChanged?: () => void;
}

export const ShareDialog: React.FC<ShareDialogProps> = ({
  noteId,
  open,
  onClose,
  onShareChanged,
}) => {
  const [shares, setShares] = useState<Share[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState<number | null>(null);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    void webApiClient
      .listShares(noteId)
      .then((res) => setShares(res.shares))
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Failed to load sharing links."),
      )
      .finally(() => setLoading(false));
  }, [noteId, open]);

  if (!open) return null;

  const activeShares = shares.filter((s) => s.isActive);

  const handleCreateOrRegenerate = async (regenerate: boolean) => {
    setCreating(true);
    setError(null);
    try {
      const res = await webApiClient.createShare(noteId, {
        expiresInDays,
        regenerate,
      });
      setGeneratedUrl(res.shareUrl);
      const updated = await webApiClient.listShares(noteId);
      setShares(updated.shares);
      onShareChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create sharing link.");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (shareId: string) => {
    setCreating(true);
    setError(null);
    try {
      await webApiClient.revokeShare(shareId);
      setGeneratedUrl(null);
      const updated = await webApiClient.listShares(noteId);
      setShares(updated.shares);
      onShareChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke link.");
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedUrl) return;
    await navigator.clipboard.writeText(generatedUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Share note"
    >
      <div className="w-full max-w-md rounded-[12px] border border-border bg-surface p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-accent" />
            <h2 className="text-base font-semibold">Share Note</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted hover:bg-background hover:text-foreground"
            aria-label="Close share dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-muted">
          Notes are private by default. Enabling link sharing creates a read-only URL that
          anyone with the link can view without signing in.
        </p>

        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <label className="text-xs font-medium text-foreground">
            Link expiration
          </label>
          <select
            value={expiresInDays === null ? "never" : String(expiresInDays)}
            onChange={(e) =>
              setExpiresInDays(
                e.target.value === "never" ? null : Number(e.target.value),
              )
            }
            className="h-9 w-full rounded-[10px] border border-border bg-background px-3 text-xs outline-none focus:border-accent"
          >
            <option value="never">No expiration</option>
            <option value="7">Expires in 7 days</option>
            <option value="30">Expires in 30 days</option>
            <option value="90">Expires in 90 days</option>
          </select>
        </div>

        {generatedUrl && (
          <div className="space-y-1.5 rounded-[10px] border border-accent/40 bg-accent/5 p-3">
            <p className="text-[11px] font-medium text-accent">
              Share link ready (copy now — raw tokens are not stored in plaintext):
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={generatedUrl}
                data-testid="share-generated-url"
                className="flex-1 rounded-md border border-border bg-surface px-2.5 py-1.5 font-mono text-xs outline-none"
              />
              <Button size="sm" variant="secondary" onClick={handleCopy}>
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2">
          {activeShares.length === 0 ? (
            <Button
              onClick={() => void handleCreateOrRegenerate(false)}
              disabled={creating}
              className="flex-1"
              data-testid="share-enable-btn"
            >
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              Enable Link Sharing
            </Button>
          ) : (
            <Button
              variant="secondary"
              onClick={() => void handleCreateOrRegenerate(true)}
              disabled={creating}
              className="flex-1"
              data-testid="share-regenerate-btn"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate New Link
            </Button>
          )}
        </div>

        <div className="border-t border-border pt-3 space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Active links ({activeShares.length})
          </h3>
          {loading ? (
            <div className="flex items-center gap-2 py-2 text-xs text-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading links…
            </div>
          ) : activeShares.length === 0 ? (
            <p className="text-xs text-muted">No active sharing links.</p>
          ) : (
            <div className="space-y-1.5">
              {activeShares.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-medium">Shared link</p>
                    <p className="text-[11px] text-muted">
                      Created {formatRelativeTime(s.createdAt)}
                      {s.expiresAt
                        ? ` · Expires ${new Date(s.expiresAt).toLocaleDateString()}`
                        : " · Never expires"}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={creating}
                    onClick={() => void handleRevoke(s.id)}
                    data-testid="share-revoke-btn"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
