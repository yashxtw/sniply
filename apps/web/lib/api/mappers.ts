import type {
  AnchorMetadata,
  BlockFormatting,
  BlockType,
  Collection,
  Note,
  NoteBlock,
  PublicSharedNote,
  Share,
} from "@margin/types";
import { buildNotePreview, extractNoteSourceDomains } from "@margin/utils";

export interface DbCollectionRow {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface DbNoteRow {
  id: string;
  user_id: string;
  collection_id: string | null;
  title: string;
  is_favorite: boolean;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface DbNoteBlockRow {
  id: string;
  note_id: string;
  type: string;
  content: string;
  formatting: BlockFormatting | null;
  original_text: string | null;
  source_url: string | null;
  source_title: string | null;
  source_domain: string | null;
  anchor_metadata: AnchorMetadata | null;
  position: number;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface DbShareRow {
  id: string;
  note_id: string;
  token_hash: string;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
}

export function mapCollectionRow(row: DbCollectionRow, noteCount?: number): Collection {
  return {
    id: row.id,
    user_id: undefined as never,
    userId: row.user_id,
    name: row.name,
    noteCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  } as Collection;
}

export function extractJoinedUserId(notesRel: unknown): string | null {
  if (Array.isArray(notesRel)) {
    const first = notesRel[0] as { user_id?: unknown } | undefined;
    return typeof first?.user_id === "string" ? first.user_id : null;
  }
  if (notesRel && typeof notesRel === "object") {
    const obj = notesRel as { user_id?: unknown };
    return typeof obj.user_id === "string" ? obj.user_id : null;
  }
  return null;
}

export function mapCleanCollection(row: DbCollectionRow, noteCount?: number): Collection {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    noteCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapNoteBlockRow(row: DbNoteBlockRow): NoteBlock {
  return {
    id: row.id,
    noteId: row.note_id,
    type: row.type as BlockType,
    content: row.content,
    formatting: row.formatting,
    originalText: row.original_text,
    sourceUrl: row.source_url,
    sourceTitle: row.source_title,
    sourceDomain: row.source_domain,
    anchorMetadata: row.anchor_metadata,
    position: Number(row.position),
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function mapNoteRow(
  row: DbNoteRow,
  options?: {
    blocks?: DbNoteBlockRow[];
    collectionName?: string | null;
    hasActiveShare?: boolean;
  },
): Note {
  const mappedBlocks = options?.blocks
    ? options.blocks
        .filter((b) => !b.deleted_at)
        .map(mapNoteBlockRow)
        .sort((a, b) => a.position - b.position)
    : undefined;

  return {
    id: row.id,
    userId: row.user_id,
    collectionId: row.collection_id,
    collectionName: options?.collectionName ?? null,
    title: row.title,
    isFavorite: row.is_favorite,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    blocks: mappedBlocks,
    blockCount: mappedBlocks ? mappedBlocks.length : undefined,
    previewText: mappedBlocks ? buildNotePreview(mappedBlocks) : undefined,
    sourceDomains: mappedBlocks ? extractNoteSourceDomains(mappedBlocks) : undefined,
    hasActiveShare: options?.hasActiveShare,
  };
}

export function mapShareRow(row: DbShareRow): Share {
  const now = Date.now();
  const expired = row.expires_at ? new Date(row.expires_at).getTime() <= now : false;
  return {
    id: row.id,
    noteId: row.note_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    isActive: row.revoked_at === null && !expired,
  };
}

export function mapPublicSharedNote(
  note: DbNoteRow,
  blocks: DbNoteBlockRow[],
  expiresAt: string | null,
): PublicSharedNote {
  return {
    noteId: note.id,
    title: note.title,
    updatedAt: note.updated_at,
    expiresAt,
    blocks: blocks
      .filter((b) => !b.deleted_at)
      .map(mapNoteBlockRow)
      .sort((a, b) => a.position - b.position)
      .map((b) => ({
        id: b.id,
        type: b.type,
        content: b.content,
        formatting: b.formatting,
        originalText: b.originalText,
        sourceUrl: b.sourceUrl,
        sourceTitle: b.sourceTitle,
        sourceDomain: b.sourceDomain,
        position: b.position,
        createdAt: b.createdAt,
      })),
  };
}
