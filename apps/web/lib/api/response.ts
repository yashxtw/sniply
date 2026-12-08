import { NextRequest, NextResponse } from "next/server";
import type { ApiErrorResponse, ApiSuccessResponse } from "@margin/types";

const MAX_BODY_BYTES = 1_048_576; // 1 MB

export function resolveCorsOrigin(req: NextRequest): string | null {
  const origin = req.headers.get("origin");
  if (!origin) return null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const allowed = new Set<string>([appUrl.replace(/\/+$/, "")]);

  const extra = process.env.ALLOWED_EXTENSION_ORIGINS ?? "";
  for (const item of extra.split(",")) {
    const trimmed = item.trim().replace(/\/+$/, "");
    if (trimmed) allowed.add(trimmed);
  }

  if (allowed.has(origin)) {
    return origin;
  }
  if (origin.startsWith("chrome-extension://") && process.env.NODE_ENV !== "production") {
    return origin;
  }
  if (
    (origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:")) &&
    process.env.NODE_ENV !== "production"
  ) {
    return origin;
  }

  return null;
}

export function withCorsHeaders(req: NextRequest, res: NextResponse): NextResponse {
  const allowedOrigin = resolveCorsOrigin(req);
  if (allowedOrigin) {
    res.headers.set("Access-Control-Allow-Origin", allowedOrigin);
    res.headers.set("Access-Control-Allow-Credentials", "true");
    res.headers.set("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Requested-With",
    );
    res.headers.set("Vary", "Origin");
  }
  return res;
}

export function handleCorsPreflight(req: NextRequest): NextResponse {
  const res = new NextResponse(null, { status: 204 });
  return withCorsHeaders(req, res);
}

export function apiSuccess<T>(
  data: T,
  status = 200,
  meta?: ApiSuccessResponse<T>["meta"],
  req?: NextRequest,
): NextResponse<ApiSuccessResponse<T>> {
  const body: ApiSuccessResponse<T> = meta
    ? { success: true, data, meta }
    : { success: true, data };
  const res = NextResponse.json(body, { status });
  return req ? (withCorsHeaders(req, res) as NextResponse<ApiSuccessResponse<T>>) : res;
}

export function apiError(
  code: string,
  message: string,
  status = 400,
  details?: unknown,
  req?: NextRequest,
): NextResponse<ApiErrorResponse> {
  const body: ApiErrorResponse = {
    success: false,
    error: details !== undefined ? { code, message, details } : { code, message },
  };
  const res = NextResponse.json(body, { status });
  return req ? (withCorsHeaders(req, res) as NextResponse<ApiErrorResponse>) : res;
}

export async function parseJsonBody<T = unknown>(
  req: NextRequest,
  maxBytes = MAX_BODY_BYTES,
): Promise<{ data?: T; error?: NextResponse<ApiErrorResponse> }> {
  const contentLength = req.headers.get("content-length");
  if (contentLength && Number(contentLength) > maxBytes) {
    return {
      error: apiError("PAYLOAD_TOO_LARGE", "Request payload exceeds size limit.", 413, undefined, req),
    };
  }

  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > maxBytes) {
      return {
        error: apiError("PAYLOAD_TOO_LARGE", "Request payload exceeds size limit.", 413, undefined, req),
      };
    }
    if (!raw.trim()) {
      return {
        error: apiError("EMPTY_BODY", "Request body cannot be empty.", 400, undefined, req),
      };
    }
    const parsed = JSON.parse(raw) as T;
    return { data: parsed };
  } catch {
    return {
      error: apiError("INVALID_JSON", "Malformed JSON request body.", 400, undefined, req),
    };
  }
}
