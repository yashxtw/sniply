"use client";

import React, { useEffect, useRef } from "react";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Mark } from "@tiptap/core";
import {
  Code2,
  Heading2,
  List,
  ListOrdered,
  Pilcrow,
} from "lucide-react";
import type { BlockFormatting, BlockType } from "@margin/types";

const PermanentHighlight = Mark.create({
  name: "permanentHighlight",
  inclusive: false,
  parseHTML() {
    return [{ tag: 'mark[data-permanent-highlight="true"]' }];
  },
  renderHTML() {
    return ["mark", { "data-permanent-highlight": "true", class: "permanent-text-highlight" }, 0];
  },
});

interface NoteBlockTiptapProps {
  blockId: string;
  blockType: BlockType;
  content: string;
  formatting: BlockFormatting | null;
  onChange?: (nextContent: string, nextType: BlockType, nextFormatting: BlockFormatting | null) => void;
  readOnly?: boolean;
}

function buildInitialEditorHtml(
  content: string,
  blockType: BlockType,
  formatting: BlockFormatting | null,
): string {
  if (formatting?.richContent) return formatting.richContent;
  const escaped = content
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  if (formatting?.headingLevel) {
    const level = formatting.headingLevel;
    return `<h${level}>${escaped.replace(/\n/g, "<br />")}</h${level}>`;
  }

  if (blockType === "heading") {
    const level = formatting?.headingLevel ?? 2;
    return `<h${level}>${escaped.replace(/\n/g, "<br />")}</h${level}>`;
  }
  if (blockType === "code") {
    return `<pre><code>${escaped}</code></pre>`;
  }
  if (blockType === "bullet_list") {
    const items = content
      .split("\n")
      .map((l) => l.replace(/^[-*]\s+/, "").trim())
      .filter(Boolean);
    const li = (items.length > 0 ? items : [escaped]).map((i) => `<li><p>${i}</p></li>`).join("");
    return `<ul>${li}</ul>`;
  }
  if (blockType === "numbered_list") {
    const items = content
      .split("\n")
      .map((l) => l.replace(/^\d+\.\s+/, "").trim())
      .filter(Boolean);
    const li = (items.length > 0 ? items : [escaped]).map((i) => `<li><p>${i}</p></li>`).join("");
    return `<ol>${li}</ol>`;
  }

  return escaped
    .split("\n")
    .map((line) => `<p>${line || "<br />"}</p>`)
    .join("");
}

export const NoteBlockTiptap: React.FC<NoteBlockTiptapProps> = ({
  blockId,
  blockType,
  content,
  formatting,
  onChange,
  readOnly = false,
}) => {
  const suppressUpdateRef = useRef(false);
  const lastHeadingLevelRef = useRef<number | undefined>(formatting?.headingLevel);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
      }),
      PermanentHighlight,
      Placeholder.configure({
        placeholder:
          blockType === "highlight"
            ? "Captured highlight…"
            : blockType === "thought"
              ? "Personal thought…"
              : "Write here…",
      }),
    ],
    content: buildInitialEditorHtml(content, blockType, formatting),
    immediatelyRender: false,
    editable: !readOnly,
    editorProps: {
      handleKeyDown: (view, event) => {
        if (event.key !== "Enter" || view.state.selection.empty) return false;
        const highlightMark = view.state.schema.marks.permanentHighlight;
        if (!highlightMark) return false;
        event.preventDefault();
        const { from, to } = view.state.selection;
        view.dispatch(
          view.state.tr.addMark(from, to, highlightMark.create()),
        );
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      if (readOnly) return;
      if (suppressUpdateRef.current) {
        return;
      }

      const plain = ed.getText({ blockSeparator: "\n" });
      if (!plain.trim()) return;

      let resolvedType: BlockType = blockType;
      let resolvedFormatting: BlockFormatting | null = formatting;

      if (blockType !== "highlight" && blockType !== "thought") {
        let matchedHeading: 1 | 2 | 3 | 4 | 5 | 6 | undefined;
        for (const lvl of [1, 2, 3, 4, 5, 6] as const) {
          if (ed.isActive("heading", { level: lvl })) {
            matchedHeading = lvl;
            break;
          }
        }

        if (matchedHeading) {
          resolvedType = "heading";
          resolvedFormatting = { ...(formatting ?? {}), headingLevel: matchedHeading };
        } else if (ed.isActive("bulletList")) {
          resolvedType = "bullet_list";
          resolvedFormatting = {
            ...(formatting ?? {}),
            items: plain.split("\n").filter(Boolean),
          };
        } else if (ed.isActive("orderedList")) {
          resolvedType = "numbered_list";
          resolvedFormatting = {
            ...(formatting ?? {}),
            items: plain.split("\n").filter(Boolean),
          };
        } else if (ed.isActive("codeBlock")) {
          resolvedType = "code";
          resolvedFormatting = { ...(formatting ?? {}), language: formatting?.language ?? "plaintext" };
        } else {
          resolvedType = "paragraph";
          resolvedFormatting = formatting;
        }
      }

      const withRichContent = {
        ...(resolvedFormatting ?? {}),
        richContent: ed.getHTML(),
      };
      onChange?.(plain, resolvedType, withRichContent);
    },
  });

  // Sync heading level changes triggered by the block's p -> h6..h1 -> p button
  useEffect(() => {
    if (!editor) return;
    const nextLevel = formatting?.headingLevel;
    if (nextLevel === lastHeadingLevelRef.current) return;
    lastHeadingLevelRef.current = nextLevel;

    if (nextLevel) editor.chain().focus().setHeading({ level: nextLevel }).run();
    else editor.chain().focus().setParagraph().run();
  }, [editor, blockType, content, formatting, readOnly]);

  // Update editor if external blockId or content changes while not focused
  useEffect(() => {
    if (!editor) return;
    const currentText = editor.getText({ blockSeparator: "\n" });
    if (currentText !== content && !editor.isFocused) {
      lastHeadingLevelRef.current = formatting?.headingLevel;
      editor.commands.setContent(buildInitialEditorHtml(content, blockType, formatting));
    }
  }, [blockId, content, blockType, formatting, editor]);

  // const showToolbar =
  //   blockType === "bullet_list" ||
  //   blockType === "numbered_list" ||
  //   blockType === "code";

  return (
    <div className="space-y-1.5">
      {/* {showToolbar && editor && (
        <div className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-1.5">
          <button
            type="button"
            onClick={() => editor.chain().focus().setParagraph().run()}
            className={`rounded p-1 text-xs ${
              editor.isActive("paragraph") && !editor.isActive("bulletList") && !editor.isActive("orderedList")
                ? "bg-accent/15 text-accent"
                : "text-muted hover:text-foreground"
            }`}
            title="Paragraph"
          >
            <Pilcrow className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            className={`rounded p-1 text-xs ${
              editor.isActive("heading")
                ? "bg-accent/15 text-accent"
                : "text-muted hover:text-foreground"
            }`}
            title="Heading"
          >
            <Heading2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={`rounded p-1 text-xs ${
              editor.isActive("bulletList")
                ? "bg-accent/15 text-accent"
                : "text-muted hover:text-foreground"
            }`}
            title="Bullet list"
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={`rounded p-1 text-xs ${
              editor.isActive("orderedList")
                ? "bg-accent/15 text-accent"
                : "text-muted hover:text-foreground"
            }`}
            title="Numbered list"
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
            className={`rounded p-1 text-xs ${
              editor.isActive("codeBlock")
                ? "bg-accent/15 text-accent"
                : "text-muted hover:text-foreground"
            }`}
            title="Code block"
          >
            <Code2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )} */}

      <div className="text-sm leading-relaxed text-foreground">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
};
