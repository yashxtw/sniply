import type {
  FloatingWindowGeometry,
  Note,
  NoteBlock,
  QueuedSyncOperation,
} from "@margin/types";

export function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function sanitizeHttpUrl(url: string | null | undefined): string | null {
  if (!url || !isSafeHttpUrl(url)) return null;
  return new URL(url.trim()).toString();
}

export function extractDomain(url: string | null | undefined): string | null {
  if (!url || !isSafeHttpUrl(url)) return null;
  try {
    const host = new URL(url).hostname;
    return host.replace(/^www\./i, "") || null;
  } catch {
    return null;
  }
}

/**
 * Normalizes selected webpage text while preserving meaningful line breaks and internal spacing.
 * Returns null if the selection is empty or whitespace-only.
 */
export function normalizeSelectionText(rawText: string | null | undefined): string | null {
  if (!rawText) return null;
  const normalizedLineEndings = rawText.replace(/\r\n?/g, "\n");
  // Trim leading/trailing blank lines and spaces at the outer edges while preserving internal line breaks
  const lines = normalizedLineEndings.split("\n");
  while (lines.length > 0 && lines[0]!.trim() === "") {
    lines.shift();
  }
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === "") {
    lines.pop();
  }
  if (lines.length === 0) return null;

  const cleaned = lines
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/^\s+|\s+$/g, "");

  return cleaned.length > 0 ? cleaned : null;
}

export function isWhitespaceOnly(text: string | null | undefined): boolean {
  return !text || text.trim().length === 0;
}

export function calculateBackoffMs(
  attemptCount: number,
  baseMs = 5_000,
  maxMs = 15 * 60_000,
): number {
  const safeAttempt = Math.max(0, attemptCount);
  const exponential = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
  const jitter = Math.floor(exponential * 0.2 * Math.random());
  return Math.min(maxMs, exponential + jitter);
}

export function isPermanentHttpError(status: number): boolean {
  // 400, 403, 404, 422 are non-retryable client validation/permission errors.
  // 401 may recover after token refresh; 408, 429, 5xx are transient.
  return status === 400 || status === 403 || status === 404 || status === 422;
}

export function clampFloatingWindowGeometry(
  geometry: FloatingWindowGeometry,
  viewport: { width: number; height: number },
): FloatingWindowGeometry {
  const minWidth = 280;
  const maxWidth = Math.max(minWidth, Math.min(640, viewport.width - 24));
  const width = Math.min(Math.max(geometry.width, minWidth), maxWidth);

  const minHeight = geometry.minimized ? 48 : 260;
  const maxHeight = Math.max(minHeight, Math.floor(viewport.height * 0.85));
  const height = Math.min(Math.max(geometry.height, minHeight), maxHeight);

  const effectiveHeight = geometry.minimized ? 48 : height;
  const margin = 12;

  const maxX = Math.max(margin, viewport.width - width - margin);
  const maxY = Math.max(margin, viewport.height - effectiveHeight - margin);

  const x = Math.min(Math.max(geometry.x, margin), maxX);
  const y = Math.min(Math.max(geometry.y, margin), maxY);

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
    minimized: geometry.minimized,
  };
}

export function getDefaultFloatingWindowGeometry(viewport: {
  width: number;
  height: number;
}): FloatingWindowGeometry {
  const width = 340;
  const height = Math.min(520, Math.floor(viewport.height * 0.75));
  return clampFloatingWindowGeometry(
    {
      x: viewport.width - width - 20,
      y: 20,
      width,
      height,
      minimized: false,
    },
    viewport,
  );
}

export function buildNotePreview(blocks: NoteBlock[] | undefined, maxLength = 180): string {
  if (!blocks || blocks.length === 0) return "";
  const activeBlocks = blocks
    .filter((b) => !b.deletedAt)
    .sort((a, b) => a.position - b.position);
  const joined = activeBlocks
    .map((b) => b.content.trim())
    .filter(Boolean)
    .join(" · ");
  if (joined.length <= maxLength) return joined;
  return `${joined.slice(0, maxLength - 1).trimEnd()}…`;
}

export function extractNoteSourceDomains(blocks: NoteBlock[] | undefined): string[] {
  if (!blocks || blocks.length === 0) return [];
  const seen = new Set<string>();
  for (const block of blocks) {
    if (block.deletedAt) continue;
    const domain = block.sourceDomain ?? extractDomain(block.sourceUrl);
    if (domain) seen.add(domain);
  }
  return Array.from(seen);
}

export function formatRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
}

export function createConflictPreservedCopy(
  localNote: Note,
  serverNoteTitle: string,
): Note {
  const now = new Date().toISOString();
  const newNoteId = generateUuid();
  const preservedBlocks: NoteBlock[] = (localNote.blocks ?? [])
    .filter((b) => !b.deletedAt)
    .map((b, index) => ({
      ...b,
      id: generateUuid(),
      noteId: newNoteId,
      position: index,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }));

  return {
    ...localNote,
    id: newNoteId,
    title: `${serverNoteTitle} (Local conflict copy)`,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    hasConflict: true,
    blocks: preservedBlocks,
  };
}

export function deduplicateQueuedOperations(
  queue: QueuedSyncOperation[],
): QueuedSyncOperation[] {
  const seen = new Set<string>();
  const result: QueuedSyncOperation[] = [];
  for (const op of queue) {
    if (!seen.has(op.operationId)) {
      seen.add(op.operationId);
      result.push(op);
    }
  }
  return result;
}

export function buildSearchSnippet(text: string, query: string, maxLength = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const lower = clean.toLowerCase();
  const qLower = query.trim().toLowerCase();
  const idx = qLower ? lower.indexOf(qLower) : -1;
  if (idx === -1) {
    return clean.length <= maxLength ? clean : `${clean.slice(0, maxLength - 1)}…`;
  }
  const half = Math.floor((maxLength - qLower.length) / 2);
  const start = Math.max(0, idx - half);
  const end = Math.min(clean.length, start + maxLength);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < clean.length ? "…" : "";
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}
