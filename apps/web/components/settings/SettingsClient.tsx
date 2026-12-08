"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, ShieldAlert, Trash2 } from "lucide-react";
import { useTheme } from "@/components/providers/QueryAndThemeProvider";
import { Button, Input } from "@/components/ui/primitives";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { webApiClient } from "@/lib/web-api";

interface SettingsClientProps {
  userEmail: string | null;
  userId: string;
}

export const SettingsClient: React.FC<SettingsClientProps> = ({
  userEmail,
  userId,
}) => {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDeleteAccount = async () => {
    if (confirmText.trim() !== "DELETE") return;
    setDeleting(true);
    setError(null);
    try {
      await webApiClient.deleteAccount();
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete account.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-xs text-muted">Manage your Sniply account and preferences.</p>
      </div>

      {/* Account info */}
      <section className="rounded-[12px] border border-border bg-surface p-5 space-y-3">
        <h2 className="text-sm font-semibold">Account</h2>
        <div className="grid gap-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-muted">Email</span>
            <span className="font-medium">{userEmail ?? "—"}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted">User ID</span>
            <span className="font-mono text-[11px] text-muted">{userId}</span>
          </div>
        </div>
      </section>

      {/* Theme */}
      <section className="rounded-[12px] border border-border bg-surface p-5 space-y-3">
        <h2 className="text-sm font-semibold">Appearance</h2>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium">Dashboard theme</p>
            <p className="text-[11px] text-muted">
              Choose light, dark, or follow system appearance.
            </p>
          </div>
          <select
            value={theme}
            onChange={(e) => setTheme(e.target.value as "light" | "dark" | "system")}
            className="h-9 rounded-[10px] border border-border bg-background px-3 text-xs outline-none focus:border-accent"
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>
      </section>

      {/* Danger zone */}
      <section className="rounded-[12px] border border-destructive/40 bg-surface p-5 space-y-4">
        <div className="flex items-center gap-2 text-destructive">
          <ShieldAlert className="h-4 w-4" />
          <h2 className="text-sm font-semibold">Delete Account</h2>
        </div>
        <p className="text-xs leading-relaxed text-muted">
          Permanently deletes your account, all notes, highlights, thoughts, collections, and
          synchronization logs, and immediately revokes all active sharing links. This action
          cannot be undone.
        </p>

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-2">
          <label className="text-xs font-medium">
            Type <code className="font-mono">DELETE</code> to confirm
          </label>
          <div className="flex items-center gap-2">
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              className="max-w-xs"
            />
            <Button
              variant="danger"
              disabled={confirmText.trim() !== "DELETE" || deleting}
              onClick={() => void handleDeleteAccount()}
            >
              {deleting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Delete account
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
};
