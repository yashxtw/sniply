import { z } from "zod";

export const uuidSchema = z.string().uuid("Invalid UUID format.");

export const blockTypeSchema = z.enum([
  "highlight",
  "thought",
  "paragraph",
  "heading",
  "bullet_list",
  "numbered_list",
  "code",
]);

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(2048, "URL is too long.")
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must use http:// or https:// protocol." },
  );

export const blockFormattingSchema = z
  .object({
    richContent: z.string().max(100000).optional(),
    headingLevel: z
      .union([
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
        z.literal(6),
      ])
      .optional(),
    language: z.string().trim().max(50).optional(),
    items: z.array(z.string().max(10000)).max(500).optional(),
    marks: z
      .object({
        bold: z.boolean().optional(),
        italic: z.boolean().optional(),
        code: z.boolean().optional(),
      })
      .optional(),
  })
  .strict()
  .nullable();

export const anchorMetadataSchema = z
  .object({
    prefix: z.string().max(300).optional(),
    suffix: z.string().max(300).optional(),
    capturedAt: z.string().datetime({ offset: true }).optional(),
    selectionLength: z.number().int().nonnegative().max(100000).optional(),
  })
  .strict()
  .nullable();

export const noteTitleSchema = z
  .string()
  .trim()
  .min(1, "Note title cannot be empty.")
  .max(240, "Note title must be 240 characters or fewer.");

export const blockContentSchema = z
  .string()
  .max(50000, "Block content exceeds maximum length of 50,000 characters.")
  .refine((val) => val.trim().length > 0, {
    message: "Block content cannot be empty or whitespace only.",
  });

export const createNoteSchema = z.object({
  id: uuidSchema.optional(),
  title: noteTitleSchema,
  collectionId: uuidSchema.nullable().optional(),
  isFavorite: z.boolean().optional(),
});

export const updateNoteSchema = z
  .object({
    title: noteTitleSchema.optional(),
    collectionId: uuidSchema.nullable().optional(),
    isFavorite: z.boolean().optional(),
    expectedRevision: z.number().int().positive().optional(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.collectionId !== undefined ||
      data.isFavorite !== undefined,
    { message: "At least one updatable field must be provided." },
  );

export const createBlockSchema = z.object({
  id: uuidSchema.optional(),
  type: blockTypeSchema,
  content: blockContentSchema,
  formatting: blockFormattingSchema.optional(),
  originalText: z.string().max(50000).nullable().optional(),
  sourceUrl: safeHttpUrlSchema.nullable().optional(),
  sourceTitle: z.string().trim().max(500).nullable().optional(),
  sourceDomain: z.string().trim().max(255).nullable().optional(),
  anchorMetadata: anchorMetadataSchema.optional(),
  position: z.number().int().nonnegative().optional(),
});

export const updateBlockSchema = z
  .object({
    type: blockTypeSchema.optional(),
    content: blockContentSchema.optional(),
    formatting: blockFormattingSchema.optional(),
    position: z.number().int().nonnegative().optional(),
    expectedRevision: z.number().int().positive().optional(),
  })
  .refine(
    (data) =>
      data.type !== undefined ||
      data.content !== undefined ||
      data.formatting !== undefined ||
      data.position !== undefined,
    { message: "At least one updatable block field must be provided." },
  );

export const reorderBlocksSchema = z.object({
  blockIds: z.array(uuidSchema).min(1, "At least one block ID is required.").max(2000),
});

export const collectionNameSchema = z
  .string()
  .trim()
  .min(1, "Collection name cannot be empty.")
  .max(120, "Collection name must be 120 characters or fewer.");

export const createCollectionSchema = z.object({
  id: uuidSchema.optional(),
  name: collectionNameSchema,
});

export const updateCollectionSchema = z.object({
  name: collectionNameSchema,
});

export const createShareSchema = z.object({
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
  regenerate: z.boolean().optional(),
});

export const syncOperationTypeSchema = z.enum([
  "UPSERT_NOTE",
  "DELETE_NOTE",
  "RESTORE_NOTE",
  "UPSERT_BLOCK",
  "DELETE_BLOCK",
  "REORDER_BLOCKS",
]);

export const syncOperationPayloadSchema = z.object({
  note: z
    .object({
      id: uuidSchema,
      title: noteTitleSchema,
      collectionId: uuidSchema.nullable().optional(),
      isFavorite: z.boolean().optional(),
      baseRevision: z.number().int().nonnegative().optional(),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional(),
      deletedAt: z.string().nullable().optional(),
    })
    .optional(),
  block: z
    .object({
      id: uuidSchema,
      noteId: uuidSchema,
      type: blockTypeSchema,
      content: blockContentSchema,
      formatting: blockFormattingSchema.optional(),
      originalText: z.string().max(50000).nullable().optional(),
      sourceUrl: safeHttpUrlSchema.nullable().optional(),
      sourceTitle: z.string().trim().max(500).nullable().optional(),
      sourceDomain: z.string().trim().max(255).nullable().optional(),
      anchorMetadata: anchorMetadataSchema.optional(),
      position: z.number().int().nonnegative(),
      baseRevision: z.number().int().nonnegative().optional(),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional(),
      deletedAt: z.string().nullable().optional(),
    })
    .optional(),
  reorder: z
    .object({
      noteId: uuidSchema,
      blockIds: z.array(uuidSchema).min(1).max(2000),
    })
    .optional(),
});

export const syncPushSchema = z.object({
  operations: z
    .array(
      z.object({
        operationId: uuidSchema,
        operationType: syncOperationTypeSchema,
        payload: syncOperationPayloadSchema,
      }),
    )
    .min(1, "At least one sync operation is required.")
    .max(100, "Maximum 100 operations per sync batch."),
});

export const notesQuerySchema = z.object({
  filter: z.enum(["all", "recent", "favorites", "shared", "trash"]).default("all"),
  collectionId: uuidSchema.optional(),
  sort: z
    .enum(["recently_updated", "recently_created", "title_asc", "oldest_first"])
    .default("recently_updated"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1, "Search query cannot be empty.").max(200),
  collectionId: uuidSchema.optional(),
  favoritesOnly: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export const shareTokenSchema = z
  .string()
  .trim()
  .min(16, "Invalid share token.")
  .max(128, "Invalid share token.")
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid share token format.");
