import { NextRequest } from "next/server";
import { shareTokenSchema } from "@margin/validation";
import { sha256Hex } from "@/lib/api/crypto";
import {
  mapPublicSharedNote,
  type DbNoteBlockRow,
  type DbNoteRow,
} from "@/lib/api/mappers";
import { checkRateLimit, getClientRateLimitKey } from "@/lib/api/rate-limit";
import { apiError, apiSuccess } from "@/lib/api/response";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  const rl = checkRateLimit(
    getClientRateLimitKey(req, "shared-read"),
    120,
    60_000,
  );
  if (!rl.allowed) {
    return apiError("RATE_LIMITED", "Too many requests.", 429);
  }

  const { token } = await context.params;
  if (!shareTokenSchema.safeParse(token).success) {
    return apiError("INVALID_SHARE_LINK", "This sharing link is invalid.", 404);
  }

  const tokenHash = sha256Hex(token);
  const serviceClient = createServiceRoleSupabaseClient();

  const { data: shareRow, error: shareErr } = await serviceClient
    .from("shares")
    .select("id, note_id, expires_at, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (shareErr || !shareRow || shareRow.revoked_at !== null) {
    return apiError(
      "SHARE_UNAVAILABLE",
      "This sharing link has been revoked or does not exist.",
      404,
    );
  }

  if (shareRow.expires_at && new Date(shareRow.expires_at).getTime() <= Date.now()) {
    return apiError(
      "SHARE_EXPIRED",
      "This sharing link has expired.",
      410,
    );
  }

  const [noteRes, blocksRes] = await Promise.all([
    serviceClient
      .from("notes")
      .select("*")
      .eq("id", shareRow.note_id)
      .is("deleted_at", null)
      .maybeSingle(),
    serviceClient
      .from("note_blocks")
      .select("*")
      .eq("note_id", shareRow.note_id)
      .is("deleted_at", null)
      .order("position", { ascending: true }),
  ]);

  if (noteRes.error || !noteRes.data) {
    return apiError("SHARE_UNAVAILABLE", "This shared note is no longer available.", 404);
  }

  const sharedNote = mapPublicSharedNote(
    noteRes.data as DbNoteRow,
    (blocksRes.data ?? []) as DbNoteBlockRow[],
    shareRow.expires_at,
  );

  const res = apiSuccess({ sharedNote }, 200);
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return res;
}
