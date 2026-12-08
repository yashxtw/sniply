import type {
  ExtensionAuthState,
  ExtensionPreferences,
  ExtensionStateSnapshot,
  Note,
  QueuedSyncOperation,
  SyncConflict,
  SyncStatus,
} from "@margin/types";

export const STORAGE_KEYS = {
  NOTES: "margin_notes",
  ACTIVE_NOTE_ID: "margin_active_note_id",
  SYNC_QUEUE: "margin_sync_queue",
  SYNC_CURSOR: "margin_sync_cursor",
  LAST_SYNCED_AT: "margin_last_synced_at",
  LAST_SYNC_ERROR: "margin_last_sync_error",
  CONFLICTS: "margin_conflicts",
  PREFERENCES: "margin_preferences",
  AUTH_SESSION: "margin_auth_session",
  PANEL_OPEN: "margin_panel_open",
  IS_SYNCHRONIZING: "margin_is_synchronizing",
} as const;

export interface StoredAuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // unix seconds
  userId: string;
  email: string | null;
  displayName: string | null;
}

export const DEFAULT_PREFERENCES: ExtensionPreferences = {
  theme: "system",
  alternativeCaptureShortcut: "Alt+Shift+S",
  enterToSaveEnabled: true,
  autoClearPageSelection: true,
  floatingWindow: {
    x: 920,
    y: 20,
    width: 340,
    height: 500,
    minimized: false,
  },
};

async function getRaw<T>(key: string, fallback: T): Promise<T> {
  const result = await chrome.storage.local.get(key);
  if (result[key] === undefined) return fallback;
  return result[key] as T;
}

async function setRaw(items: Record<string, unknown>): Promise<void> {
  await chrome.storage.local.set(items);
}

export async function getStoredNotes(): Promise<Note[]> {
  return getRaw<Note[]>(STORAGE_KEYS.NOTES, []);
}

export async function setStoredNotes(notes: Note[]): Promise<void> {
  await setRaw({ [STORAGE_KEYS.NOTES]: notes });
}

export async function getActiveNoteId(): Promise<string | null> {
  return getRaw<string | null>(STORAGE_KEYS.ACTIVE_NOTE_ID, null);
}

export async function setActiveNoteId(noteId: string | null): Promise<void> {
  await setRaw({ [STORAGE_KEYS.ACTIVE_NOTE_ID]: noteId });
}

export async function getSyncQueue(): Promise<QueuedSyncOperation[]> {
  return getRaw<QueuedSyncOperation[]>(STORAGE_KEYS.SYNC_QUEUE, []);
}

export async function setSyncQueue(queue: QueuedSyncOperation[]): Promise<void> {
  await setRaw({ [STORAGE_KEYS.SYNC_QUEUE]: queue });
}

export async function getSyncCursor(): Promise<string | null> {
  return getRaw<string | null>(STORAGE_KEYS.SYNC_CURSOR, null);
}

export async function setSyncCursor(cursor: string | null): Promise<void> {
  await setRaw({ [STORAGE_KEYS.SYNC_CURSOR]: cursor });
}

export async function getLastSyncedAt(): Promise<string | null> {
  return getRaw<string | null>(STORAGE_KEYS.LAST_SYNCED_AT, null);
}

export async function setLastSyncedAt(iso: string | null): Promise<void> {
  await setRaw({ [STORAGE_KEYS.LAST_SYNCED_AT]: iso });
}

export async function getLastSyncError(): Promise<string | null> {
  return getRaw<string | null>(STORAGE_KEYS.LAST_SYNC_ERROR, null);
}

export async function setLastSyncError(error: string | null): Promise<void> {
  await setRaw({ [STORAGE_KEYS.LAST_SYNC_ERROR]: error });
}

export async function getConflicts(): Promise<SyncConflict[]> {
  return getRaw<SyncConflict[]>(STORAGE_KEYS.CONFLICTS, []);
}

export async function setConflicts(conflicts: SyncConflict[]): Promise<void> {
  await setRaw({ [STORAGE_KEYS.CONFLICTS]: conflicts });
}

export async function getPreferences(): Promise<ExtensionPreferences> {
  const stored = await getRaw<Partial<ExtensionPreferences>>(
    STORAGE_KEYS.PREFERENCES,
    {},
  );
  return {
    ...DEFAULT_PREFERENCES,
    ...stored,
    floatingWindow: {
      ...DEFAULT_PREFERENCES.floatingWindow,
      ...(stored.floatingWindow ?? {}),
    },
  };
}

export async function setPreferences(
  prefs: ExtensionPreferences,
): Promise<void> {
  await setRaw({ [STORAGE_KEYS.PREFERENCES]: prefs });
}

export async function getAuthSession(): Promise<StoredAuthSession | null> {
  return getRaw<StoredAuthSession | null>(STORAGE_KEYS.AUTH_SESSION, null);
}

export async function setAuthSession(
  session: StoredAuthSession | null,
): Promise<void> {
  await setRaw({ [STORAGE_KEYS.AUTH_SESSION]: session });
}

export async function getPanelOpen(): Promise<boolean> {
  return getRaw<boolean>(STORAGE_KEYS.PANEL_OPEN, false);
}

export async function setPanelOpen(open: boolean): Promise<void> {
  await setRaw({ [STORAGE_KEYS.PANEL_OPEN]: open });
}

export async function getIsSynchronizing(): Promise<boolean> {
  return getRaw<boolean>(STORAGE_KEYS.IS_SYNCHRONIZING, false);
}

export async function setIsSynchronizing(val: boolean): Promise<void> {
  await setRaw({ [STORAGE_KEYS.IS_SYNCHRONIZING]: val });
}

export function computeSyncStatus(params: {
  isAuthenticated: boolean;
  isOnline: boolean;
  isSynchronizing: boolean;
  queue: QueuedSyncOperation[];
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}): SyncStatus {
  if (!params.isAuthenticated) {
    return "sign_in_required";
  }
  if (!params.isOnline) {
    return "offline";
  }
  if (params.isSynchronizing) {
    return "synchronizing";
  }
  const hasFailed = params.queue.some(
    (op) => op.permanentFailure || op.attempts > 0,
  );
  if (hasFailed || params.lastSyncError) {
    return "failed";
  }
  if (params.queue.length > 0) {
    return "saved_locally";
  }
  if (params.lastSyncedAt) {
    return "synced";
  }
  return "saved_locally";
}

export async function buildStateSnapshot(): Promise<ExtensionStateSnapshot> {
  const [
    notes,
    activeNoteId,
    queue,
    lastSyncedAt,
    lastSyncError,
    conflicts,
    preferences,
    session,
    isSynchronizing,
  ] = await Promise.all([
    getStoredNotes(),
    getActiveNoteId(),
    getSyncQueue(),
    getLastSyncedAt(),
    getLastSyncError(),
    getConflicts(),
    getPreferences(),
    getAuthSession(),
    getIsSynchronizing(),
  ]);

  const activeNotes = notes.filter((n) => !n.deletedAt);
  const guestNotes = activeNotes.filter((n) => n.isGuest);
  const resolvedActiveId =
    activeNoteId && activeNotes.some((n) => n.id === activeNoteId)
      ? activeNoteId
      : (activeNotes[0]?.id ?? null);

  const auth: ExtensionAuthState = {
    isAuthenticated: Boolean(session?.accessToken && session.userId),
    userId: session?.userId ?? null,
    email: session?.email ?? null,
    displayName: session?.displayName ?? null,
    hasGuestNotes: guestNotes.length > 0,
    guestNoteCount: guestNotes.length,
  };

  const isOnline =
    typeof navigator !== "undefined" ? navigator.onLine : true;

  const syncStatus = computeSyncStatus({
    isAuthenticated: auth.isAuthenticated,
    isOnline,
    isSynchronizing,
    queue,
    lastSyncedAt,
    lastSyncError,
  });

  return {
    notes: activeNotes,
    activeNoteId: resolvedActiveId,
    syncStatus,
    pendingCount: queue.length,
    lastSyncedAt,
    lastSyncError,
    preferences,
    auth,
    conflicts,
  };
}
