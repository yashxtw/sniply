export type BlockType =
  | "highlight"
  | "thought"
  | "paragraph"
  | "heading"
  | "bullet_list"
  | "numbered_list"
  | "code";

export interface BlockFormatting {
  /** Serialized Tiptap document used to preserve inline formatting. */
  richContent?: string;
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  language?: string;
  items?: string[];
  marks?: {
    bold?: boolean;
    italic?: boolean;
    code?: boolean;
  };
}

export interface AnchorMetadata {
  prefix?: string;
  suffix?: string;
  capturedAt?: string;
  selectionLength?: number;
}

export interface UserProfile {
  id: string;
  displayName: string | null;
  avatarUrl: string | null;
  email?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Collection {
  id: string;
  userId: string;
  name: string;
  noteCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface NoteBlock {
  id: string;
  noteId: string;
  type: BlockType;
  content: string;
  formatting: BlockFormatting | null;
  originalText: string | null;
  sourceUrl: string | null;
  sourceTitle: string | null;
  sourceDomain: string | null;
  anchorMetadata: AnchorMetadata | null;
  position: number;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Note {
  id: string;
  userId: string;
  collectionId: string | null;
  collectionName?: string | null;
  title: string;
  isFavorite: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  blocks?: NoteBlock[];
  blockCount?: number;
  previewText?: string;
  sourceDomains?: string[];
  hasActiveShare?: boolean;
  isGuest?: boolean;
  hasConflict?: boolean;
}

export interface Share {
  id: string;
  noteId: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  isActive: boolean;
}

export interface CreatedShareResponse {
  share: Share;
  token: string;
  shareUrl: string;
}

export interface PublicSharedNote {
  noteId: string;
  title: string;
  updatedAt: string;
  expiresAt: string | null;
  blocks: Array<{
    id: string;
    type: BlockType;
    content: string;
    formatting: BlockFormatting | null;
    originalText: string | null;
    sourceUrl: string | null;
    sourceTitle: string | null;
    sourceDomain: string | null;
    position: number;
    createdAt: string;
  }>;
}

export type SyncStatus =
  | "saved_locally"
  | "synchronizing"
  | "synced"
  | "offline"
  | "failed"
  | "sign_in_required";

export type SyncOperationType =
  | "UPSERT_NOTE"
  | "DELETE_NOTE"
  | "RESTORE_NOTE"
  | "UPSERT_BLOCK"
  | "DELETE_BLOCK"
  | "REORDER_BLOCKS";

export interface SyncOperationPayload {
  note?: {
    id: string;
    title: string;
    collectionId?: string | null;
    isFavorite?: boolean;
    baseRevision?: number;
    createdAt?: string;
    updatedAt?: string;
    deletedAt?: string | null;
  };
  block?: {
    id: string;
    noteId: string;
    type: BlockType;
    content: string;
    formatting?: BlockFormatting | null;
    originalText?: string | null;
    sourceUrl?: string | null;
    sourceTitle?: string | null;
    sourceDomain?: string | null;
    anchorMetadata?: AnchorMetadata | null;
    position: number;
    baseRevision?: number;
    createdAt?: string;
    updatedAt?: string;
    deletedAt?: string | null;
  };
  reorder?: {
    noteId: string;
    blockIds: string[];
  };
}

export interface QueuedSyncOperation {
  operationId: string;
  operationType: SyncOperationType;
  payload: SyncOperationPayload;
  createdAt: string;
  attempts: number;
  nextRetryAt: number;
  lastError?: string | null;
  permanentFailure?: boolean;
}

export interface SyncConflict {
  entityType: "note" | "block";
  entityId: string;
  noteId: string;
  localRevision: number;
  serverRevision: number;
  message: string;
  preservedConflictNoteId?: string;
}

export interface SyncPushRequest {
  operations: Array<{
    operationId: string;
    operationType: SyncOperationType;
    payload: SyncOperationPayload;
  }>;
}

export interface SyncPushResultItem {
  operationId: string;
  status: "applied" | "duplicate" | "conflict" | "rejected";
  error?: string;
  serverNote?: Note;
  serverBlock?: NoteBlock;
  conflict?: SyncConflict;
}

export interface SyncPushResponse {
  results: SyncPushResultItem[];
  serverTime: string;
  cursor: string;
}

export interface SyncPullResponse {
  notes: Note[];
  blocks: NoteBlock[];
  collections: Collection[];
  cursor: string;
  hasMore: boolean;
  serverTime: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: {
    total?: number;
    limit?: number;
    offset?: number;
    cursor?: string;
  };
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export type NoteSortOption =
  | "recently_updated"
  | "recently_created"
  | "title_asc"
  | "oldest_first";

export type ThemePreference = "light" | "dark" | "system";

export interface FloatingWindowGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
}

export interface ExtensionPreferences {
  theme: ThemePreference;
  alternativeCaptureShortcut: string;
  enterToSaveEnabled: boolean;
  autoClearPageSelection: boolean;
  floatingWindow: FloatingWindowGeometry;
}

export interface ExtensionAuthState {
  isAuthenticated: boolean;
  userId: string | null;
  email: string | null;
  displayName: string | null;
  hasGuestNotes: boolean;
  guestNoteCount: number;
}

export interface ExtensionStateSnapshot {
  notes: Note[];
  activeNoteId: string | null;
  syncStatus: SyncStatus;
  pendingCount: number;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  preferences: ExtensionPreferences;
  auth: ExtensionAuthState;
  conflicts: SyncConflict[];
}

export interface SearchResultItem {
  note: Note;
  matchedFields: Array<"title" | "content" | "source" | "collection">;
  snippet: string;
  rank: number;
}
