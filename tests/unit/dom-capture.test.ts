// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  extractWebpageSelection,
  isEditableElement,
  isNodeInsideMarginUi,
  MARGIN_SHADOW_HOST_ID,
  shouldInterceptCaptureKey,
} from "../../apps/extension/utils/selection";

describe("DOM selection extraction and Enter-to-save guards", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    window.getSelection()?.removeAllRanges();
  });

  it("detects editable form controls and password inputs", () => {
    const input = document.createElement("input");
    input.type = "text";
    const pwd = document.createElement("input");
    pwd.type = "password";
    const textarea = document.createElement("textarea");
    const editableDiv = document.createElement("div");
    editableDiv.setAttribute("contenteditable", "true");
    // jsdom does not always populate isContentEditable from attribute alone
    Object.defineProperty(editableDiv, "isContentEditable", { value: true });
    const paragraph = document.createElement("p");

    expect(isEditableElement(input)).toBe(true);
    expect(isEditableElement(pwd)).toBe(true);
    expect(isEditableElement(textarea)).toBe(true);
    expect(isEditableElement(editableDiv)).toBe(true);
    expect(isEditableElement(paragraph)).toBe(false);
  });

  it("ignores selections inside Margin's Shadow DOM host", () => {
    const host = document.createElement("div");
    host.id = MARGIN_SHADOW_HOST_ID;
    const shadow = host.attachShadow({ mode: "open" });
    const shadowP = document.createElement("p");
    shadowP.textContent = "Inside Margin UI";
    shadow.appendChild(shadowP);
    document.body.appendChild(host);

    expect(isNodeInsideMarginUi(shadowP, host)).toBe(true);

    const outsideP = document.createElement("p");
    outsideP.textContent = "Article text";
    document.body.appendChild(outsideP);
    expect(isNodeInsideMarginUi(outsideP, host)).toBe(false);
  });

  it("extracts webpage selection with anchor context and ignores whitespace", () => {
    const p = document.createElement("p");
    p.textContent = "Before text. Highlighted phrase for capture. After text.";
    document.body.appendChild(p);

    const textNode = p.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 13);
    range.setEnd(textNode, 44);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);

    const extracted = extractWebpageSelection(null);
    expect(extracted).not.toBeNull();
    expect(extracted?.text).toBe("Highlighted phrase for capture.");
    expect(extracted?.anchorMetadata.prefix).toContain("Before text.");
    expect(extracted?.anchorMetadata.suffix).toContain("After text.");
  });

  it("only intercepts Enter when capture conditions are met", () => {
    const p = document.createElement("p");
    document.body.appendChild(p);

    const makeKeyEvent = (overrides: Partial<KeyboardEvent> = {}) =>
      ({
        key: "Enter",
        repeat: false,
        isComposing: false,
        keyCode: 13,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        target: p,
        ...overrides,
      }) as unknown as KeyboardEvent;

    const baseOpts = {
      panelOpen: true,
      panelMinimized: false,
      hasValidSelection: true,
      enterToSaveEnabled: true,
      alternativeCaptureShortcut: "Alt+Shift+S",
      shadowHost: null,
    };

    expect(shouldInterceptCaptureKey(makeKeyEvent(), baseOpts)).toBe(true);
    expect(shouldInterceptCaptureKey(makeKeyEvent({ repeat: true }), baseOpts)).toBe(false);
    expect(shouldInterceptCaptureKey(makeKeyEvent({ isComposing: true }), baseOpts)).toBe(false);
    expect(shouldInterceptCaptureKey(makeKeyEvent({ keyCode: 229 }), baseOpts)).toBe(false);
    expect(shouldInterceptCaptureKey(makeKeyEvent({ shiftKey: true }), baseOpts)).toBe(false);
    expect(
      shouldInterceptCaptureKey(makeKeyEvent(), { ...baseOpts, hasValidSelection: false }),
    ).toBe(false);
    expect(
      shouldInterceptCaptureKey(makeKeyEvent(), { ...baseOpts, panelMinimized: true }),
    ).toBe(false);

    // Input fields and buttons must never be intercepted
    const input = document.createElement("input");
    const button = document.createElement("button");
    document.body.appendChild(input);
    document.body.appendChild(button);
    expect(shouldInterceptCaptureKey(makeKeyEvent({ target: input }), baseOpts)).toBe(false);
    expect(shouldInterceptCaptureKey(makeKeyEvent({ target: button }), baseOpts)).toBe(false);

    // Alternative shortcut works when Enter-to-save is disabled
    expect(
      shouldInterceptCaptureKey(
        makeKeyEvent({ key: "s", altKey: true, shiftKey: true }),
        { ...baseOpts, enterToSaveEnabled: false },
      ),
    ).toBe(true);
  });
});
