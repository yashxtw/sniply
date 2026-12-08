import { describe, expect, it } from "vitest";
import {
  clampFloatingWindowGeometry,
  extractDomain,
  getDefaultFloatingWindowGeometry,
  isSafeHttpUrl,
  isWhitespaceOnly,
  normalizeSelectionText,
} from "@margin/utils";
import {
  isUnsupportedPageUrl,
  matchesShortcutString,
} from "../../apps/extension/utils/selection";

describe("Text selection & URL normalization", () => {
  it("rejects empty and whitespace-only selections", () => {
    expect(normalizeSelectionText("")).toBeNull();
    expect(normalizeSelectionText("   \n\t  \r\n ")).toBeNull();
    expect(isWhitespaceOnly("   \n  ")).toBe(true);
    expect(isWhitespaceOnly("margin")).toBe(false);
  });

  it("preserves meaningful line breaks and internal spacing", () => {
    const raw = "\n\n  First paragraph line.\n\nSecond paragraph line.  \n  ";
    expect(normalizeSelectionText(raw)).toBe(
      "First paragraph line.\n\nSecond paragraph line.",
    );
  });

  it("handles very large selections cleanly", () => {
    const huge = "word ".repeat(3000).trim();
    const normalized = normalizeSelectionText(`  ${huge}  `);
    expect(normalized).toBe(huge);
  });

  it("validates safe HTTP/HTTPS URLs and extracts domains", () => {
    expect(isSafeHttpUrl("https://www.example.com/docs/intro")).toBe(true);
    expect(isSafeHttpUrl("http://localhost:3000/article")).toBe(true);
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(extractDomain("https://www.developer.mozilla.org/en-US")).toBe(
      "developer.mozilla.org",
    );
  });
});

describe("Unsupported page detection", () => {
  it("flags chrome internal, web store, and PDF pages", () => {
    expect(isUnsupportedPageUrl("chrome://extensions").unsupported).toBe(true);
    expect(isUnsupportedPageUrl("chrome-extension://abc/popup.html").unsupported).toBe(true);
    expect(isUnsupportedPageUrl("https://chromewebstore.google.com/detail/foo").unsupported).toBe(true);
    expect(isUnsupportedPageUrl("https://example.com/paper.pdf").unsupported).toBe(true);
    expect(isUnsupportedPageUrl("about:blank").unsupported).toBe(true);
  });

  it("allows standard http and https articles", () => {
    expect(isUnsupportedPageUrl("https://martinfowler.com/articles/patterns.html")).toEqual({
      unsupported: false,
    });
    expect(isUnsupportedPageUrl("http://localhost:3000/test-article")).toEqual({
      unsupported: false,
    });
  });
});

describe("Floating window viewport clamping", () => {
  it("places default window in top-right area within viewport", () => {
    const geom = getDefaultFloatingWindowGeometry({ width: 1280, height: 800 });
    expect(geom.width).toBe(340);
    expect(geom.x).toBeGreaterThan(800);
    expect(geom.y).toBe(20);
    expect(geom.minimized).toBe(false);
  });

  it("clamps dragged coordinates back inside the viewport", () => {
    const clamped = clampFloatingWindowGeometry(
      { x: -200, y: 2000, width: 340, height: 500, minimized: false },
      { width: 1280, height: 800 },
    );
    expect(clamped.x).toBe(12);
    expect(clamped.y).toBe(800 - 500 - 12);
  });
});

describe("Alternative shortcut matching", () => {
  it("matches Alt+Shift+S accurately", () => {
    const matchingEvent = {
      key: "s",
      altKey: true,
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
    } as KeyboardEvent;
    const wrongEvent = {
      key: "s",
      altKey: false,
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
    } as KeyboardEvent;

    expect(matchesShortcutString(matchingEvent, "Alt+Shift+S")).toBe(true);
    expect(matchesShortcutString(wrongEvent, "Alt+Shift+S")).toBe(false);
  });
});
