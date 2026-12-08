import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import {
  createBearerSupabaseClient,
  createServerSupabaseClient,
} from "../supabase/server";
import { apiError } from "./response";

export interface AuthenticatedContext {
  user: User;
  supabase: SupabaseClient;
  authMethod: "bearer" | "cookie";
}

export async function authenticateRequest(
  req: NextRequest,
): Promise<
  | { ctx: AuthenticatedContext; error?: never }
  | { ctx?: never; error: ReturnType<typeof apiError> }
> {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (!token) {
      return {
        error: apiError("UNAUTHORIZED", "Missing bearer token.", 401, undefined, req),
      };
    }
    const supabase = createBearerSupabaseClient(token);
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      return {
        error: apiError("UNAUTHORIZED", "Invalid or expired access token.", 401, undefined, req),
      };
    }
    return {
      ctx: { user: data.user, supabase, authMethod: "bearer" },
    };
  }

  // Cookie-authenticated browser request: basic CSRF origin check on mutating methods
  const method = req.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    const origin = req.headers.get("origin");
    const host = req.headers.get("host");
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost !== host) {
          return {
            error: apiError("CSRF_FORBIDDEN", "Cross-origin cookie mutation rejected.", 403, undefined, req),
          };
        }
      } catch {
        return {
          error: apiError("CSRF_FORBIDDEN", "Invalid request origin.", 403, undefined, req),
        };
      }
    }
  }

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return {
      error: apiError("UNAUTHORIZED", "Authentication required.", 401, undefined, req),
    };
  }

  return {
    ctx: { user: data.user, supabase, authMethod: "cookie" },
  };
}
