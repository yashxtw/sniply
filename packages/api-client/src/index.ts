import type {
  ApiResponse,
  BlockFormatting,
  BlockType,
  Collection,
  CreatedShareResponse,
  Note,
  NoteBlock,
  NoteSortOption,
  PublicSharedNote,
  SearchResultItem,
  Share,
  SyncPullResponse,
  SyncPushRequest,
  SyncPushResponse,
} from "@margin/types";

export class MarginApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "MarginApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiClientConfig {
  baseUrl: string;
  getAccessToken?: () => Promise<string | null> | string | null;
  fetchImpl?: typeof fetch;
}

export class MarginApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: () => Promise<string | null> | string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.getAccessToken = config.getAccessToken;
    this.fetchImpl = config.fetchImpl ?? fetch.bind(globalThis);
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has("Content-Type") && init.body) {
      headers.set("Content-Type", "application/json");
    }

    if (this.getAccessToken) {
      const token = await this.getAccessToken();
      if (token) {
        headers.set("Authorization", `Bearer ${token}`);
      }
    }

    const url = path.startsWith("http") ? path : `${this.baseUrl}${path}`;
    const response = await this.fetchImpl(url, {
      ...init,
      headers,
      credentials: init.credentials ?? "include",
    });

    let parsed: ApiResponse<T> | null = null;
    try {
      parsed = (await response.json()) as ApiResponse<T>;
    } catch {
      if (!response.ok) {
        throw new MarginApiError(
          response.status,
          "INVALID_RESPONSE",
          `Request failed with status ${response.status}.`,
        );
      }
      throw new MarginApiError(
        response.status,
        "INVALID_RESPONSE",
        "Server returned a non-JSON response.",
      );
    }

    if (!response.ok || !parsed.success) {
      if (parsed && !parsed.success) {
        throw new MarginApiError(
          response.status,
          parsed.error.code,
          parsed.error.message,
          parsed.error.details,
        );
      }
      throw new MarginApiError(
        response.status,
        "REQUEST_FAILED",
        `Request failed with status ${response.status}.`,
      );
    }

    return parsed.data;
  }

  // Notes
  listNotes(params?: {
    filter?: "all" | "recent" | "favorites" | "shared" | "trash";
    collectionId?: string;
    sort?: NoteSortOption;
    limit?: number;
    offset?: number;
  }): Promise<{ notes: Note[]; total: number }> {
    const qs = new URLSearchParams();
    if (params?.filter) qs.set("filter", params.filter);
    if (params?.collectionId) qs.set("collectionId", params.collectionId);
    if (params?.sort) qs.set("sort", params.sort);
    if (params?.limit !== undefined) qs.set("limit", String(params.limit));
    if (params?.offset !== undefined) qs.set("offset", String(params.offset));
    const query = qs.toString();
    return this.request(`/api/notes${query ? `?${query}` : ""}`);
  }

  getNote(noteId: string): Promise<{ note: Note }> {
    return this.request(`/api/notes/${encodeURIComponent(noteId)}`);
  }

  createNote(input: {
    id?: string;
    title: string;
    collectionId?: string | null;
    isFavorite?: boolean;
  }): Promise<{ note: Note }> {
    return this.request("/api/notes", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateNote(
    noteId: string,
    input: {
      title?: string;
      collectionId?: string | null;
      isFavorite?: boolean;
      expectedRevision?: number;
    },
  ): Promise<{ note: Note }> {
    return this.request(`/api/notes/${encodeURIComponent(noteId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  softDeleteNote(noteId: string): Promise<{ note: Note }> {
    return this.request(`/api/notes/${encodeURIComponent(noteId)}`, {
      method: "DELETE",
    });
  }

  restoreNote(noteId: string): Promise<{ note: Note }> {
    return this.request(`/api/notes/${encodeURIComponent(noteId)}/restore`, {
      method: "POST",
    });
  }

  permanentDeleteNote(noteId: string): Promise<{ deletedId: string }> {
    return this.request(`/api/notes/${encodeURIComponent(noteId)}/permanent`, {
      method: "DELETE",
    });
  }

  // Blocks
  createBlock(
    noteId: string,
    input: {
      id?: string;
      type: BlockType;
      content: string;
      formatting?: BlockFormatting | null;
      originalText?: string | null;
      sourceUrl?: string | null;
      sourceTitle?: string | null;
      sourceDomain?: string | null;
      anchorMetadata?: {
        prefix?: string;
        suffix?: string;
        capturedAt?: string;
        selectionLength?: number;
      } | null;
      position?: number;
    },
  ): Promise<{ block: NoteBlock }> {
    return this.request(`/api/notes/${encodeURIComponent(noteId)}/blocks`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateBlock(
    blockId: string,
    input: {
      type?: BlockType;
      content?: string;
      formatting?: BlockFormatting | null;
      position?: number;
      expectedRevision?: number;
    },
  ): Promise<{ block: NoteBlock }> {
    return this.request(`/api/blocks/${encodeURIComponent(blockId)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  }

  deleteBlock(blockId: string): Promise<{ deletedId: string }> {
    return this.request(`/api/blocks/${encodeURIComponent(blockId)}`, {
      method: "DELETE",
    });
  }

  reorderBlocks(noteId: string, blockIds: string[]): Promise<{ blocks: NoteBlock[] }> {
    return this.request(`/api/notes/${encodeURIComponent(noteId)}/reorder`, {
      method: "POST",
      body: JSON.stringify({ blockIds }),
    });
  }

  // Collections
  listCollections(): Promise<{ collections: Collection[] }> {
    return this.request("/api/collections");
  }

  createCollection(input: { id?: string; name: string }): Promise<{ collection: Collection }> {
    return this.request("/api/collections", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  updateCollection(collectionId: string, name: string): Promise<{ collection: Collection }> {
    return this.request(`/api/collections/${encodeURIComponent(collectionId)}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
  }

  deleteCollection(collectionId: string): Promise<{ deletedId: string }> {
    return this.request(`/api/collections/${encodeURIComponent(collectionId)}`, {
      method: "DELETE",
    });
  }

  // Sharing
  createShare(
    noteId: string,
    input?: { expiresInDays?: number | null; regenerate?: boolean },
  ): Promise<CreatedShareResponse> {
    return this.request(`/api/notes/${encodeURIComponent(noteId)}/share`, {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    });
  }

  listShares(noteId: string): Promise<{ shares: Share[] }> {
    return this.request(`/api/notes/${encodeURIComponent(noteId)}/shares`);
  }

  revokeShare(shareId: string): Promise<{ revokedId: string }> {
    return this.request(`/api/shares/${encodeURIComponent(shareId)}`, {
      method: "DELETE",
    });
  }

  getSharedNote(token: string): Promise<{ sharedNote: PublicSharedNote }> {
    return this.request(`/api/shared/${encodeURIComponent(token)}`);
  }

  // Search
  search(params: {
    q: string;
    collectionId?: string;
    favoritesOnly?: boolean;
    limit?: number;
  }): Promise<{ results: SearchResultItem[] }> {
    const qs = new URLSearchParams({ q: params.q });
    if (params.collectionId) qs.set("collectionId", params.collectionId);
    if (params.favoritesOnly) qs.set("favoritesOnly", "true");
    if (params.limit !== undefined) qs.set("limit", String(params.limit));
    return this.request(`/api/search?${qs.toString()}`);
  }

  // Sync
  pushSync(payload: SyncPushRequest): Promise<SyncPushResponse> {
    return this.request("/api/sync", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  pullSync(cursor?: string | null): Promise<SyncPullResponse> {
    const qs = new URLSearchParams();
    if (cursor) qs.set("cursor", cursor);
    const query = qs.toString();
    return this.request(`/api/sync${query ? `?${query}` : ""}`);
  }

  // Account deletion
  deleteAccount(): Promise<{ deleted: boolean }> {
    return this.request("/api/account", {
      method: "DELETE",
    });
  }
}
