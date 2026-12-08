import type {
  AnchorMetadata,
  ExtensionPreferences,
  ExtensionStateSnapshot,
  FloatingWindowGeometry,
  Note,
  NoteBlock,
} from "@margin/types";

export type ExtensionRequestMessage =
  | { type: "MARGIN_GET_STATE" }
  | { type: "MARGIN_CREATE_NOTE"; payload: { title: string; setActive?: boolean } }
  | { type: "MARGIN_RENAME_NOTE"; payload: { noteId: string; title: string } }
  | { type: "MARGIN_SET_ACTIVE_NOTE"; payload: { noteId: string } }
  | {
      type: "MARGIN_CAPTURE_BLOCK";
      payload: {
        noteId?: string;
        fallbackTitle?: string;
        type: "highlight" | "thought";
        content: string;
        sourceUrl?: string | null;
        sourceTitle?: string | null;
        sourceDomain?: string | null;
        anchorMetadata?: AnchorMetadata | null;
      };
    }
  | { type: "MARGIN_UPDATE_BLOCK"; payload: { noteId: string; blockId: string; content: string } }
  | { type: "MARGIN_DELETE_BLOCK"; payload: { noteId: string; blockId: string } }
  | { type: "MARGIN_UPDATE_PREFS"; payload: Partial<ExtensionPreferences> }
  | { type: "MARGIN_UPDATE_WINDOW_GEOMETRY"; payload: Partial<FloatingWindowGeometry> }
  | { type: "MARGIN_TOGGLE_PANEL"; payload?: { open?: boolean; tabId?: number } }
  | { type: "MARGIN_MINIMIZE_PANEL" }
  | { type: "MARGIN_TRIGGER_SYNC" }
  | { type: "MARGIN_RESOLVE_CONFLICT"; payload: { entityId: string } }
  | { type: "MARGIN_SIGN_IN_EMAIL"; payload: { email: string; password: string } }
  | { type: "MARGIN_SIGN_UP_EMAIL"; payload: { email: string; password: string; displayName?: string } }
  | { type: "MARGIN_SIGN_IN_PKCE" }
  | { type: "MARGIN_SIGN_OUT"; payload?: { force?: boolean } }
  | { type: "MARGIN_MIGRATE_GUEST_NOTES"; payload: { action: "import" | "discard" } };

export type ExtensionBroadcastMessage =
  | { type: "MARGIN_STATE_UPDATED"; payload: ExtensionStateSnapshot }
  | { type: "MARGIN_CONTENT_TOGGLE"; payload?: { open?: boolean } }
  | { type: "MARGIN_CONTENT_MINIMIZE" };

export interface ExtensionResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export interface CaptureBlockResult {
  note: Note;
  block: NoteBlock;
  state: ExtensionStateSnapshot;
}

const VALID_REQUEST_TYPES = new Set<ExtensionRequestMessage["type"]>([
  "MARGIN_GET_STATE",
  "MARGIN_CREATE_NOTE",
  "MARGIN_RENAME_NOTE",
  "MARGIN_SET_ACTIVE_NOTE",
  "MARGIN_CAPTURE_BLOCK",
  "MARGIN_UPDATE_BLOCK",
  "MARGIN_DELETE_BLOCK",
  "MARGIN_UPDATE_PREFS",
  "MARGIN_UPDATE_WINDOW_GEOMETRY",
  "MARGIN_TOGGLE_PANEL",
  "MARGIN_MINIMIZE_PANEL",
  "MARGIN_TRIGGER_SYNC",
  "MARGIN_RESOLVE_CONFLICT",
  "MARGIN_SIGN_IN_EMAIL",
  "MARGIN_SIGN_UP_EMAIL",
  "MARGIN_SIGN_IN_PKCE",
  "MARGIN_SIGN_OUT",
  "MARGIN_MIGRATE_GUEST_NOTES",
]);

export function isValidExtensionRequest(
  message: unknown,
  senderId?: string,
  runtimeId?: string,
): message is ExtensionRequestMessage {
  if (runtimeId && senderId && senderId !== runtimeId) {
    return false;
  }
  if (!message || typeof message !== "object") {
    return false;
  }
  const candidate = message as { type?: unknown };
  return (
    typeof candidate.type === "string" &&
    VALID_REQUEST_TYPES.has(candidate.type as ExtensionRequestMessage["type"])
  );
}
