import { NextRequest } from "next/server";
import { apiSuccess, handleCorsPreflight } from "@/lib/api/response";

export function OPTIONS(req: NextRequest) {
  return handleCorsPreflight(req);
}

export function GET(req: NextRequest) {
  return apiSuccess(
    {
      status: "ok",
      service: "sniply-api",
      timestamp: new Date().toISOString(),
    },
    200,
    undefined,
    req,
  );
}
