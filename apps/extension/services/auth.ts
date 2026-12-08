import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Note, QueuedSyncOperation } from "@margin/types";
import { generateUuid } from "@margin/utils";
import {
  getActiveNoteId,
  getAuthSession,
  getStoredNotes,
  getSyncQueue,
  setActiveNoteId,
  setAuthSession,
  setConflicts,
  setLastSyncedAt,
  setLastSyncError,
  setStoredNotes,
  setSyncCursor,
  setSyncQueue,
  type StoredAuthSession,
} from "./storage";

export function getApiBaseUrl(): string {
  const configured = import.meta.env.WXT_PUBLIC_API_URL;
  if (configured && typeof configured === "string") {
    return configured.replace(/\/+$/, "");
  }
  return "http://localhost:3000";
}

function getSupabaseClient(): SupabaseClient | null {
  const url = import.meta.env.WXT_PUBLIC_SUPABASE_URL;
  const key = import.meta.env.WXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export async function getValidAccessToken(): Promise<string | null> {
  const session = await getAuthSession();
  if (!session) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  // Refresh if expiring within 90 seconds
  if (session.expiresAt - nowSec > 90) {
    return session.accessToken;
  }

  const supabase = getSupabaseClient();
  if (!supabase || !session.refreshToken) {
    return session.expiresAt > nowSec ? session.accessToken : null;
  }

  try {
    const { data, error } = await supabase.auth.refreshSession({
      refresh_token: session.refreshToken,
    });
    if (error || !data.session || !data.user) {
      await setAuthSession(null);
      return null;
    }

    const updated: StoredAuthSession = {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at ?? nowSec + 3600,
      userId: data.user.id,
      email: data.user.email ?? null,
      displayName:
        (data.user.user_metadata?.display_name as string | undefined) ?? null,
    };
    await setAuthSession(updated);
    return updated.accessToken;
  } catch {
    return null;
  }
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<StoredAuthSession> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error(
      "Supabase environment variables are not configured in the extension.",
    );
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error || !data.session || !data.user) {
    throw new Error(error?.message ?? "Invalid email or password.");
  }

  const session: StoredAuthSession = {
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresAt: data.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
    userId: data.user.id,
    email: data.user.email ?? null,
    displayName:
      (data.user.user_metadata?.display_name as string | undefined) ?? null,
  };

  await handleAccountSwitchCleanup(session.userId);
  await setAuthSession(session);
  return session;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName?: string,
): Promise<{ session: StoredAuthSession | null; requiresEmailVerification: boolean }> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error(
      "Supabase environment variables are not configured in the extension.",
    );
  }

  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: displayName ? { display_name: displayName.trim() } : undefined,
      emailRedirectTo: `${getApiBaseUrl()}/auth/callback`,
    },
  });

  if (error) {
    throw new Error(error.message);
  }

  if (!data.session || !data.user) {
    return { session: null, requiresEmailVerification: true };
  }

  const session: StoredAuthSession = {
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    expiresAt: data.session.expires_at ?? Math.floor(Date.now() / 1000) + 3600,
    userId: data.user.id,
    email: data.user.email ?? null,
    displayName: displayName?.trim() ?? null,
  };

  await handleAccountSwitchCleanup(session.userId);
  await setAuthSession(session);
  return { session, requiresEmailVerification: false };
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const verifier = base64UrlEncode(randomBytes);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge };
}

/**
 * PKCE Web Auth Flow via chrome.identity.launchWebAuthFlow.
 * Never passes access or refresh tokens in URLs — exchanges a short-lived authorization code.
 */
export async function signInWithWebPkce(): Promise<StoredAuthSession> {
  if (!chrome.identity?.launchWebAuthFlow) {
    throw new Error("Chrome identity API is unavailable in this browser.");
  }

  const redirectUri = chrome.identity.getRedirectURL("margin-auth");
  const state = generateUuid();
  const { verifier, challenge } = await generatePkcePair();

  const authUrl = new URL(`${getApiBaseUrl()}/extension-auth`);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("state", state);

  const callbackUrlStr = await chrome.identity.launchWebAuthFlow({
    url: authUrl.toString(),
    interactive: true,
  });

  if (!callbackUrlStr) {
    throw new Error("Authentication window was closed before completing sign-in.");
  }

  const callbackUrl = new URL(callbackUrlStr);
  const returnedState = callbackUrl.searchParams.get("state");
  const code = callbackUrl.searchParams.get("code");
  const errorParam = callbackUrl.searchParams.get("error");

  if (errorParam) {
    throw new Error(`Authentication failed: ${errorParam}`);
  }
  if (!code || returnedState !== state) {
    throw new Error("Invalid OAuth/PKCE state or authorization code.");
  }

  const response = await fetch(`${getApiBaseUrl()}/api/auth/extension/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code,
      codeVerifier: verifier,
      redirectUri,
    }),
  });

  const payload = (await response.json()) as {
    success: boolean;
    data?: StoredAuthSession;
    error?: { message: string };
  };

  if (!response.ok || !payload.success || !payload.data) {
    throw new Error(payload.error?.message ?? "Failed to exchange authorization code.");
  }

  await handleAccountSwitchCleanup(payload.data.userId);
  await setAuthSession(payload.data);
  return payload.data;
}

/**
 * Prevents notes belonging to a previous authenticated account from mixing with a new account,
 * while preserving unowned local guest notes (`isGuest: true`) so the user can choose whether to import them.
 */
async function handleAccountSwitchCleanup(newUserId: string): Promise<void> {
  const existingNotes = await getStoredNotes();
  const preservedGuestNotes = existingNotes.filter((n) => n.isGuest);
  const foreignAccountNotes = existingNotes.filter(
    (n) => !n.isGuest && n.userId !== newUserId,
  );

  if (foreignAccountNotes.length > 0) {
    await setStoredNotes(preservedGuestNotes);
    await setSyncQueue([]);
    await setSyncCursor(null);
    await setLastSyncedAt(null);
    await setLastSyncError(null);
    await setConflicts([]);
    const activeId = await getActiveNoteId();
    if (activeId && !preservedGuestNotes.some((n) => n.id === activeId)) {
      await setActiveNoteId(preservedGuestNotes[0]?.id ?? null);
    }
  }
}

export async function signOutExtension(force = false): Promise<{
  requiresConfirmation: boolean;
  pendingCount: number;
}> {
  const queue = await getSyncQueue();
  if (!force && queue.length > 0) {
    return { requiresConfirmation: true, pendingCount: queue.length };
  }

  const session = await getAuthSession();
  const supabase = getSupabaseClient();
  if (supabase && session?.accessToken) {
    try {
      await supabase.auth.signOut();
    } catch {
      // Best-effort remote revoke
    }
  }

  // Clear account-specific cached data on logout, keeping only local guest notes if any
  const notes = await getStoredNotes();
  const guestOnly = notes.filter((n) => n.isGuest);

  await setAuthSession(null);
  await setStoredNotes(guestOnly);
  await setSyncQueue([]);
  await setSyncCursor(null);
  await setLastSyncedAt(null);
  await setLastSyncError(null);
  await setConflicts([]);
  await setActiveNoteId(guestOnly[0]?.id ?? null);

  return { requiresConfirmation: false, pendingCount: 0 };
}

export async function migrateGuestNotes(
  action: "import" | "discard",
): Promise<QueuedSyncOperation[]> {
  const session = await getAuthSession();
  if (!session) {
    throw new Error("Sign in required before migrating guest notes.");
  }

  const notes = await getStoredNotes();

  if (action === "discard") {
    const remaining = notes.filter((n) => !n.isGuest);
    await setStoredNotes(remaining);
    const activeId = await getActiveNoteId();
    if (activeId && !remaining.some((n) => n.id === activeId)) {
      await setActiveNoteId(remaining[0]?.id ?? null);
    }
    return [];
  }

  // Convert guest notes to authenticated user notes & enqueue sync operations
  const newOps: QueuedSyncOperation[] = [];
  const now = new Date().toISOString();

  const updatedNotes: Note[] = notes.map((note) => {
    if (!note.isGuest) return note;

    const migratedNote: Note = {
      ...note,
      userId: session.userId,
      isGuest: false,
      updatedAt: now,
    };

    newOps.push({
      operationId: generateUuid(),
      operationType: "UPSERT_NOTE",
      createdAt: now,
      attempts: 0,
      nextRetryAt: 0,
      payload: {
        note: {
          id: migratedNote.id,
          title: migratedNote.title,
          collectionId: migratedNote.collectionId,
          isFavorite: migratedNote.isFavorite,
          baseRevision: 0,
          createdAt: migratedNote.createdAt,
          updatedAt: migratedNote.updatedAt,
        },
      },
    });

    for (const block of migratedNote.blocks ?? []) {
      if (block.deletedAt) continue;
      newOps.push({
        operationId: generateUuid(),
        operationType: "UPSERT_BLOCK",
        createdAt: now,
        attempts: 0,
        nextRetryAt: 0,
        payload: {
          block: {
            id: block.id,
            noteId: migratedNote.id,
            type: block.type,
            content: block.content,
            formatting: block.formatting,
            originalText: block.originalText,
            sourceUrl: block.sourceUrl,
            sourceTitle: block.sourceTitle,
            sourceDomain: block.sourceDomain,
            anchorMetadata: block.anchorMetadata,
            position: block.position,
            baseRevision: 0,
            createdAt: block.createdAt,
            updatedAt: block.updatedAt,
          },
        },
      });
    }

    return migratedNote;
  });

  await setStoredNotes(updatedNotes);
  const existingQueue = await getSyncQueue();
  await setSyncQueue([...existingQueue, ...newOps]);
  return newOps;
}
