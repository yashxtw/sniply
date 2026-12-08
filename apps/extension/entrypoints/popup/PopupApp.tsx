import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  LogIn,
  LogOut,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
} from "lucide-react";
import type { ExtensionStateSnapshot } from "@margin/types";
import { SyncStatusBadge } from "../../components/SyncStatusBadge";
import { getApiBaseUrl } from "../../services/auth";
import { DEFAULT_PREFERENCES } from "../../services/storage";
import type { ExtensionRequestMessage, ExtensionResponse } from "../../utils/messages";
import { isUnsupportedPageUrl } from "../../utils/selection";

async function sendBg<T = unknown>(
  message: ExtensionRequestMessage,
): Promise<ExtensionResponse<T>> {
  return (await chrome.runtime.sendMessage(message)) as ExtensionResponse<T>;
}

const INITIAL_STATE: ExtensionStateSnapshot = {
  notes: [],
  activeNoteId: null,
  syncStatus: "sign_in_required",
  pendingCount: 0,
  lastSyncedAt: null,
  lastSyncError: null,
  preferences: DEFAULT_PREFERENCES,
  auth: {
    isAuthenticated: false,
    userId: null,
    email: null,
    displayName: null,
    hasGuestNotes: false,
    guestNoteCount: 0,
  },
  conflicts: [],
};

export const PopupApp: React.FC = () => {
  const [state, setState] = useState<ExtensionStateSnapshot>(INITIAL_STATE);
  const [newNoteTitle, setNewNoteTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [authMode, setAuthMode] = useState<"closed" | "signin" | "signup">("closed");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmLogoutUnsynced, setConfirmLogoutUnsynced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [activeTabUrl, setActiveTabUrl] = useState<string | null>(null);
  const [sitePermissionGranted, setSitePermissionGranted] = useState<boolean>(false);

  const isDark = useMemo(() => {
    if (state.preferences.theme === "dark") return true;
    if (state.preferences.theme === "light") return false;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  }, [state.preferences.theme]);

  const loadState = useCallback(async () => {
    const res = await sendBg<ExtensionStateSnapshot>({ type: "MARGIN_GET_STATE" });
    if (res.ok && res.data) {
      setState(res.data);
    }
  }, []);

  useEffect(() => {
    void loadState();

    void chrome.tabs
      .query({ active: true, lastFocusedWindow: true })
      .then(async ([tab]) => {
        if (!tab?.url) return;
        setActiveTabUrl(tab.url);
        const check = isUnsupportedPageUrl(tab.url);
        if (!check.unsupported) {
          const originPattern = `${new URL(tab.url).origin}/*`;
          const granted = await chrome.permissions.contains({
            origins: [originPattern],
          });
          setSitePermissionGranted(granted);
        }
      });

    const listener = (msg: { type?: string; payload?: unknown }) => {
      if (msg?.type === "MARGIN_STATE_UPDATED" && msg.payload) {
        setState(msg.payload as ExtensionStateSnapshot);
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [loadState]);

  const activeNote = useMemo(
    () => state.notes.find((n) => n.id === state.activeNoteId) ?? null,
    [state.notes, state.activeNoteId],
  );

  const pageCompatibility = useMemo(
    () => isUnsupportedPageUrl(activeTabUrl),
    [activeTabUrl],
  );

  const handleToggleWindow = async () => {
    setErrorMessage(null);
    const res = await sendBg({ type: "MARGIN_TOGGLE_PANEL" });
    if (!res.ok) {
      setErrorMessage(res.error ?? "Unable to open floating window on this tab.");
      return;
    }
    window.close();
  };

  const handleGrantSitePermission = async () => {
    if (!activeTabUrl || pageCompatibility.unsupported) return;
    const originPattern = `${new URL(activeTabUrl).origin}/*`;
    const granted = await chrome.permissions.request({
      origins: [originPattern],
    });
    setSitePermissionGranted(granted);
  };

  const handleCreateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteTitle.trim()) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await sendBg<{ state: ExtensionStateSnapshot }>({
        type: "MARGIN_CREATE_NOTE",
        payload: { title: newNoteTitle.trim(), setActive: true },
      });
      if (res.ok && res.data?.state) {
        setState(res.data.state);
        setNewNoteTitle("");
        setCreating(false);
      } else {
        setErrorMessage(res.error ?? "Failed to create note.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (authMode === "signin") {
        const res = await sendBg<ExtensionStateSnapshot>({
          type: "MARGIN_SIGN_IN_EMAIL",
          payload: { email, password },
        });
        if (!res.ok) {
          setErrorMessage(res.error ?? "Sign in failed.");
          return;
        }
        if (res.data) setState(res.data);
        setAuthMode("closed");
        setPassword("");
      } else {
        const res = await sendBg<{
          requiresEmailVerification: boolean;
          state: ExtensionStateSnapshot;
        }>({
          type: "MARGIN_SIGN_UP_EMAIL",
          payload: { email, password, displayName },
        });
        if (!res.ok) {
          setErrorMessage(res.error ?? "Sign up failed.");
          return;
        }
        if (res.data?.state) setState(res.data.state);
        if (res.data?.requiresEmailVerification) {
          setStatusMessage("Check your inbox to verify your email, then sign in.");
          setAuthMode("signin");
        } else {
          setAuthMode("closed");
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePkceSignIn = async () => {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await sendBg<ExtensionStateSnapshot>({
        type: "MARGIN_SIGN_IN_PKCE",
      });
      if (!res.ok) {
        setErrorMessage(res.error ?? "Web sign-in failed.");
        return;
      }
      if (res.data) setState(res.data);
      setAuthMode("closed");
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async (force = false) => {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await sendBg<ExtensionStateSnapshot>({
        type: "MARGIN_SIGN_OUT",
        payload: { force },
      });
      if (!res.ok && res.code === "UNSYNCED_CHANGES") {
        setConfirmLogoutUnsynced(true);
        return;
      }
      if (!res.ok) {
        setErrorMessage(res.error ?? "Logout failed.");
        return;
      }
      setConfirmLogoutUnsynced(false);
      if (res.data) setState(res.data);
    } finally {
      setBusy(false);
    }
  };

  const handleGuestMigration = async (action: "import" | "discard") => {
    setBusy(true);
    try {
      const res = await sendBg<ExtensionStateSnapshot>({
        type: "MARGIN_MIGRATE_GUEST_NOTES",
        payload: { action },
      });
      if (res.ok && res.data) setState(res.data);
    } finally {
      setBusy(false);
    }
  };

  const openDashboard = () => {
    void chrome.tabs.create({ url: `${getApiBaseUrl()}/dashboard` });
  };

  const openSettings = () => {
    void chrome.runtime.openOptionsPage();
  };

  return (
    <div
      className={`margin-theme-root w-[340px] bg-[var(--margin-bg)] text-[var(--margin-text)] ${
        isDark ? "dark" : ""
      }`}
    >
      {/* Top Bar */}
      <header className="flex items-center justify-between border-b border-[var(--margin-border)] bg-[var(--margin-surface)] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <img
            src={chrome.runtime.getURL("/icon/128.png")}
            alt="Sniply"
            className="h-7 w-7 shrink-0 rounded-lg object-contain"
          />
          <div>
            <h1 className="font-display text-sm font-bold leading-none tracking-tight">
              Sniply
            </h1>
            <p className="mt-0.5 font-serif text-xs italic text-[var(--margin-muted)]">
              Capture while you read
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void sendBg({ type: "MARGIN_TRIGGER_SYNC" })}
            className="rounded-md p-1.5 text-[var(--margin-muted)] hover:bg-[var(--margin-bg)] hover:text-[var(--margin-text)]"
            title="Sync now"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={openSettings}
            className="rounded-md p-1.5 text-[var(--margin-muted)] hover:bg-[var(--margin-bg)] hover:text-[var(--margin-text)]"
            title="Extension settings"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="space-y-3 p-4">
        {/* Auth status / guest prompt */}
        <section className="rounded-[10px] border border-[var(--margin-border)] bg-[var(--margin-surface)] p-3">
          {state.auth.isAuthenticated ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">
                  {state.auth.displayName || state.auth.email || "Signed in"}
                </p>
                {state.auth.email && state.auth.displayName && (
                  <p className="truncate text-[11px] text-[var(--margin-muted)]">
                    {state.auth.email}
                  </p>
                )}
                <div className="mt-1">
                  <SyncStatusBadge
                    status={state.syncStatus}
                    pendingCount={state.pendingCount}
                    lastError={state.lastSyncError}
                    onRetry={() => void sendBg({ type: "MARGIN_TRIGGER_SYNC" })}
                  />
                </div>
                {state.syncStatus === "failed" && state.lastSyncError && (
                  <p className="mt-1 text-[10px] leading-snug text-[#DC2626]">
                    {state.lastSyncError}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSignOut(false)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--margin-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--margin-text)] hover:bg-[var(--margin-bg)]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold">Guest mode (Local only)</p>
                  <p className="text-[11px] text-[var(--margin-muted)]">
                    Sign in to sync across devices & web dashboard.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAuthMode((m) => (m === "closed" ? "signin" : "closed"))
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--margin-accent)] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--margin-accent-hover)]"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign in
                </button>
              </div>
            </div>
          )}

          {confirmLogoutUnsynced && (
            <div className="mt-2.5 rounded-md border border-[#D97706]/30 bg-[#D97706]/10 p-2 text-[11px] text-[#D97706]">
              <p className="font-medium">
                You have {state.pendingCount} unsynchronized change(s).
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSignOut(true)}
                  className="rounded bg-[#DC2626] px-2 py-1 text-[11px] font-medium text-white"
                >
                  Sign out anyway
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmLogoutUnsynced(false)}
                  className="underline"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {state.auth.isAuthenticated && state.auth.hasGuestNotes && (
            <div className="mt-2.5 rounded-md border border-[var(--margin-accent)]/30 bg-[var(--margin-accent)]/10 p-2.5 text-[11px]">
              <p className="font-medium text-[var(--margin-text)]">
                You have {state.auth.guestNoteCount} local guest{" "}
                {state.auth.guestNoteCount === 1 ? "note" : "notes"}. Import into your
                account?
              </p>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGuestMigration("import")}
                  className="rounded bg-[var(--margin-accent)] px-2.5 py-1 font-medium text-white hover:bg-[var(--margin-accent-hover)]"
                >
                  Import notes
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGuestMigration("discard")}
                  className="rounded border border-[var(--margin-border)] px-2.5 py-1 text-[var(--margin-muted)] hover:text-[var(--margin-text)]"
                >
                  Discard guest notes
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Inline Auth Form */}
        {!state.auth.isAuthenticated && authMode !== "closed" && (
          <section className="rounded-[10px] border border-[var(--margin-border)] bg-[var(--margin-surface)] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">
                {authMode === "signin" ? "Sign in to Sniply" : "Create Sniply account"}
              </span>
              <button
                type="button"
                onClick={() =>
                  setAuthMode((m) => (m === "signin" ? "signup" : "signin"))
                }
                className="text-[11px] text-[var(--margin-accent)] hover:underline"
              >
                {authMode === "signin" ? "Need an account?" : "Have an account?"}
              </button>
            </div>

            <form onSubmit={handleEmailAuth} className="space-y-2">
              {authMode === "signup" && (
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Display name"
                  className="w-full rounded-md border border-[var(--margin-border)] bg-[var(--margin-bg)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--margin-accent)]"
                />
              )}
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="w-full rounded-md border border-[var(--margin-border)] bg-[var(--margin-bg)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--margin-accent)]"
              />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full rounded-md border border-[var(--margin-border)] bg-[var(--margin-bg)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--margin-accent)]"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-md bg-[var(--margin-accent)] py-1.5 text-xs font-medium text-white hover:bg-[var(--margin-accent-hover)] disabled:opacity-50"
              >
                {authMode === "signin" ? "Sign in" : "Create account"}
              </button>
            </form>

            <div className="relative py-1 text-center">
              <span className="bg-[var(--margin-surface)] px-2 text-[10px] uppercase text-[var(--margin-muted)]">
                or
              </span>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePkceSignIn()}
              className="w-full rounded-md border border-[var(--margin-border)] py-1.5 text-xs font-medium hover:bg-[var(--margin-bg)]"
            >
              Sign in via Sniply Web (PKCE)
            </button>
          </section>
        )}

        {statusMessage && (
          <div className="rounded-lg border border-[#16A34A]/30 bg-[#16A34A]/10 px-3 py-2 text-xs text-[#16A34A]">
            {statusMessage}
          </div>
        )}

        {errorMessage && (
          <div className="flex items-start gap-2 rounded-lg border border-[#DC2626]/30 bg-[#DC2626]/10 px-3 py-2 text-xs text-[#DC2626]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Primary Floating Window Action */}
        <section className="space-y-2">
          <button
            type="button"
            disabled={pageCompatibility.unsupported}
            onClick={() => void handleToggleWindow()}
            className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-[var(--margin-ink)] bg-[var(--margin-accent)] px-3 py-2.5 font-display text-xs font-bold text-white shadow-brutal-sm transition-all hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="popup-toggle-window"
          >
            <PanelRightOpen className="h-4 w-4" />
            Toggle Floating Note Window
          </button>

          {pageCompatibility.unsupported ? (
            <p className="text-[11px] text-[#D97706]">
              {pageCompatibility.reason}
            </p>
          ) : (
            <div className="flex items-center justify-between font-mono text-[10px] text-[var(--margin-muted)]">
              <span>ALT + SHIFT + N</span>
              {!sitePermissionGranted && (
                <button
                  type="button"
                  onClick={() => void handleGrantSitePermission()}
                  className="inline-flex items-center gap-1 font-sans text-[11px] font-medium text-[var(--margin-accent)] hover:underline"
                >
                  <ShieldCheck className="h-3 w-3" />
                  Keep open on reload
                </button>
              )}
            </div>
          )}
        </section>

        {/* Active Note Selector & Quick Create */}
        <section className="rounded-xl border border-[var(--margin-border)] bg-[var(--margin-surface)] p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--margin-muted)]">
              Active note
            </span>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex items-center gap-1 font-display text-[11px] font-semibold text-[var(--margin-accent)] hover:underline"
            >
              <Plus className="h-3 w-3" />
              New note
            </button>
          </div>

          {creating && (
            <form onSubmit={handleCreateNote} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newNoteTitle}
                onChange={(e) => setNewNoteTitle(e.target.value)}
                placeholder="Note title..."
                autoFocus
                className="flex-1 rounded-md border border-[var(--margin-border)] bg-[var(--margin-bg)] px-2 py-1 text-xs outline-none focus:border-[var(--margin-accent)]"
              />
              <button
                type="submit"
                disabled={busy || !newNoteTitle.trim()}
                className="rounded-md border border-[var(--margin-ink)] bg-[var(--margin-accent)] px-2.5 py-1 font-display text-xs font-semibold text-white disabled:opacity-50"
              >
                Add
              </button>
            </form>
          )}

          {state.notes.length > 0 ? (
            <select
              value={activeNote?.id ?? ""}
              onChange={(e) =>
                void sendBg({
                  type: "MARGIN_SET_ACTIVE_NOTE",
                  payload: { noteId: e.target.value },
                })
              }
              className="w-full rounded-lg border border-[var(--margin-border)] bg-[var(--margin-bg)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--margin-accent)]"
            >
              {state.notes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title} ({(n.blocks ?? []).filter((b) => !b.deletedAt).length})
                </option>
              ))}
            </select>
          ) : (
            <p className="text-xs text-[var(--margin-muted)]">
              No notes yet. Create one or open the floating window on an article.
            </p>
          )}
        </section>

        {/* Dashboard Link */}
        <button
          type="button"
          onClick={openDashboard}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--margin-border)] bg-[var(--margin-surface)] px-3 py-2 font-display text-xs font-semibold hover:border-[var(--margin-ink)] transition-colors"
        >
          Open Web Dashboard
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
