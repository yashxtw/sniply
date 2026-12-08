"use client";

import React, { useEffect } from "react";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Code2,
  Heading2,
  List,
  ListOrdered,
  Pilcrow,
} from "lucide-react";
import type { BlockFormatting, BlockType } from "@margin/types";

interface NoteBlockTiptapProps {
  blockId: string;
  blockType: BlockType;
  content: string;
  formatting: BlockFormatting | null;
  onChange: (nextContent: string, nextType: BlockType, nextFormatting: BlockFormatting | null) => void;
}

function buildInitialEditorHtml(
  content: string,
  blockType: BlockType,
  formatting: BlockFormatting | null,
): string {
  const escaped = content
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  if (blockType === "heading") {
    const level = formatting?.headingLevel ?? 2;
    return `<h${level}>${escaped}</h${level}>`;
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
}) => {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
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
    onUpdate: ({ editor: ed }) => {
      const plain = ed.getText({ blockSeparator: "\n" });
      if (!plain.trim()) return;

      let resolvedType: BlockType = blockType;
      let resolvedFormatting: BlockFormatting | null = formatting;

      if (blockType !== "highlight" && blockType !== "thought") {
        if (ed.isActive("heading", { level: 1 })) {
          resolvedType = "heading";
          resolvedFormatting = { headingLevel: 1 };
        } else if (ed.isActive("heading", { level: 2 })) {
          resolvedType = "heading";
          resolvedFormatting = { headingLevel: 2 };
        } else if (ed.isActive("heading", { level: 3 })) {
          resolvedType = "heading";
          resolvedFormatting = { headingLevel: 3 };
        } else if (ed.isActive("bulletList")) {
          resolvedType = "bullet_list";
          resolvedFormatting = {
            items: plain.split("\n").filter(Boolean),
          };
        } else if (ed.isActive("orderedList")) {
          resolvedType = "numbered_list";
          resolvedFormatting = {
            items: plain.split("\n").filter(Boolean),
          };
        } else if (ed.isActive("codeBlock")) {
          resolvedType = "code";
          resolvedFormatting = { language: formatting?.language ?? "plaintext" };
        } else {
          resolvedType = "paragraph";
          resolvedFormatting = null;
        }
      }

      onChange(plain, resolvedType, resolvedFormatting);
    },
  });

  // Update editor if external blockId changes
  useEffect(() => {
    if (!editor) return;
    const currentText = editor.getText({ blockSeparator: "\n" });
    if (currentText !== content && !editor.isFocused) {
      editor.commands.setContent(buildInitialEditorHtml(content, blockType, formatting));
    }
  }, [blockId, content, blockType, formatting, editor]);

  const showToolbar = blockType !== "highlight" && blockType !== "thought";

  return (
    <div className="space-y-1.5">
      {showToolbar && editor && (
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
      )}

      <div className="text-sm leading-relaxed text-foreground">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
};
