import type { AnchorMetadata } from "@margin/types";
import { normalizeSelectionText } from "@margin/utils";

export const MARGIN_SHADOW_HOST_ID = "margin-extension-shadow-host";

export interface ExtractedSelection {
  text: string;
  anchorMetadata: AnchorMetadata;
}

const EDITABLE_INPUT_TYPES = new Set([
  "text",
  "search",
  "url",
  "tel",
  "email",
  "password",
  "number",
  "date",
  "datetime-local",
  "month",
  "time",
  "week",
]);

export function isNodeInsideMarginUi(
  node: Node | null,
  shadowHost?: HTMLElement | null,
): boolean {
  if (!node) return false;
  const host = shadowHost ?? document.getElementById(MARGIN_SHADOW_HOST_ID);
  if (!host) return false;

  if (node === host || host.contains(node)) {
    return true;
  }
  const root = node.getRootNode?.();
  if (root instanceof ShadowRoot && root.host === host) {
    return true;
  }
  return false;
}

export function isEditableElement(target: EventTarget | Node | null): boolean {
  if (!target) return false;
  const element =
    target instanceof Element
      ? target
      : target instanceof Node
        ? target.parentElement
        : null;
  if (!element) return false;

  if (element instanceof HTMLInputElement) {
    const type = (element.type || "text").toLowerCase();
    return EDITABLE_INPUT_TYPES.has(type) || type === "password";
  }

  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
    return true;
  }

  if (element instanceof HTMLElement && element.isContentEditable) {
    return true;
  }

  const closestEditable = element.closest(
    'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"]',
  );
  return closestEditable !== null;
}

export function extractWebpageSelection(
  shadowHost?: HTMLElement | null,
): ExtractedSelection | null {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }

  // Ignore if focus is inside an editable form element or password field
  if (isEditableElement(document.activeElement) && !isNodeInsideMarginUi(document.activeElement, shadowHost)) {
    return null;
  }

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return null;
  }

  // Ignore selections inside Margin's own Shadow DOM UI
  if (
    isNodeInsideMarginUi(selection.anchorNode, shadowHost) ||
    isNodeInsideMarginUi(selection.focusNode, shadowHost)
  ) {
    return null;
  }

  // Ignore selections inside editable elements
  if (
    isEditableElement(selection.anchorNode) ||
    isEditableElement(selection.focusNode)
  ) {
    return null;
  }

  const normalized = normalizeSelectionText(selection.toString());
  if (!normalized) {
    return null;
  }

  // Extract brief surrounding anchor context without reading the whole document
  let prefix: string | undefined;
  let suffix: string | undefined;
  try {
    const range = selection.getRangeAt(0);
    if (range.startContainer.nodeType === Node.TEXT_NODE) {
      const startText = range.startContainer.textContent ?? "";
      const startOffset = Math.max(0, range.startOffset - 48);
      prefix = startText.slice(startOffset, range.startOffset).trim() || undefined;
    }
    if (range.endContainer.nodeType === Node.TEXT_NODE) {
      const endText = range.endContainer.textContent ?? "";
      const endOffset = Math.min(endText.length, range.endOffset + 48);
      suffix = endText.slice(range.endOffset, endOffset).trim() || undefined;
    }
  } catch {
    // Range extraction is best-effort
  }

  return {
    text: normalized,
    anchorMetadata: {
      prefix,
      suffix,
      capturedAt: new Date().toISOString(),
      selectionLength: normalized.length,
    },
  };
}

export function matchesShortcutString(event: KeyboardEvent, shortcut: string): boolean {
  if (!shortcut) return false;
  const parts = shortcut
    .toLowerCase()
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;

  const keyPart = parts[parts.length - 1];
  const needsAlt = parts.includes("alt");
  const needsCtrl = parts.includes("ctrl") || parts.includes("control");
  const needsShift = parts.includes("shift");
  const needsMeta = parts.includes("meta") || parts.includes("cmd") || parts.includes("command");

  if (event.altKey !== needsAlt) return false;
  if (event.ctrlKey !== needsCtrl) return false;
  if (event.shiftKey !== needsShift) return false;
  if (event.metaKey !== needsMeta) return false;

  return event.key.toLowerCase() === keyPart;
}

export interface CaptureKeyOptions {
  panelOpen: boolean;
  panelMinimized: boolean;
  hasValidSelection: boolean;
  enterToSaveEnabled: boolean;
  alternativeCaptureShortcut: string;
  shadowHost?: HTMLElement | null;
}

export function shouldInterceptCaptureKey(
  event: KeyboardEvent,
  options: CaptureKeyOptions,
): boolean {
  if (!options.panelOpen || options.panelMinimized || !options.hasValidSelection) {
    return false;
  }

  // Ignore repeated keydown events and IME composition
  if (event.repeat || event.isComposing || event.keyCode === 229) {
    return false;
  }

  // Never hijack typing inside Margin's own inputs/textareas (e.g., personal thought input or note rename)
  // unless user pressed the explicit alternative capture shortcut? Even inside inputs, let's not steal Enter!
  const eventTarget = event.target as Node | null;
  if (isEditableElement(eventTarget) || isEditableElement(document.activeElement)) {
    return false;
  }

  // Never interfere with interactive buttons/links/forms on the host webpage
  if (eventTarget instanceof Element) {
    const interactive = eventTarget.closest(
      'button, a[href], [role="button"], [role="link"], summary, select, input, textarea',
    );
    if (interactive && !isNodeInsideMarginUi(interactive, options.shadowHost)) {
      return false;
    }
  }

  const isPlainEnter =
    options.enterToSaveEnabled &&
    event.key === "Enter" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey;

  const isAltShortcut =
    Boolean(options.alternativeCaptureShortcut) &&
    matchesShortcutString(event, options.alternativeCaptureShortcut);

  return isPlainEnter || isAltShortcut;
}

export function isUnsupportedPageUrl(rawUrl: string | null | undefined): {
  unsupported: boolean;
  reason?: string;
} {
  if (!rawUrl) {
    return { unsupported: true, reason: "No active webpage URL detected." };
  }

  try {
    const url = new URL(rawUrl);
    const protocol = url.protocol.toLowerCase();

    if (
      protocol === "chrome:" ||
      protocol === "chrome-extension:" ||
      protocol === "edge:" ||
      protocol === "about:" ||
      protocol === "devtools:" ||
      protocol === "view-source:"
    ) {
      return {
        unsupported: true,
        reason: "Browser internal pages cannot be accessed by extensions.",
      };
    }

    if (protocol === "file:") {
      return {
        unsupported: true,
        reason: "Local file URLs require explicit file access permission in Chrome extension settings.",
      };
    }

    if (protocol !== "http:" && protocol !== "https:") {
      return {
        unsupported: true,
        reason: `Unsupported URL protocol (${protocol}).`,
      };
    }

    if (
      url.hostname === "chromewebstore.google.com" ||
      (url.hostname === "chrome.google.com" && url.pathname.startsWith("/webstore"))
    ) {
      return {
        unsupported: true,
        reason: "Chrome Web Store pages restrict extension content scripts for security.",
      };
    }

    if (/\.pdf($|\?)/i.test(url.pathname)) {
      return {
        unsupported: true,
        reason: "Built-in browser PDF viewers do not expose standard DOM text selection to content scripts.",
      };
    }

    return { unsupported: false };
  } catch {
    return { unsupported: true, reason: "Invalid webpage URL." };
  }
}
