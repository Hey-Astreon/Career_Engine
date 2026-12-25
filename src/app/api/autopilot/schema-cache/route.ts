/**
 * schema-cache/route.ts
 * ---------------------
 * AstrePilot V3: Cross-User Form Schema Cache & Feedback Telemetry Endpoint.
 *
 * GET: Retrieves cached form mapping by structural fingerprint (0ms, $0 cost).
 * POST: Contributes new anonymized form schema or submits execution telemetry.
 */

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { verifyAutopilotToken, extractBearerToken } from "@/lib/autopilot/tokenUtils";
import {
  getCachedFormSchema,
  saveFormSchema,
  recordSchemaFeedback,
  FieldMappingItem,
} from "@/lib/autopilot/formSchemaCache";

const MAX_PAYLOAD_BYTES = 32 * 1024;
const MAX_MAPPINGS = 150;
const ALLOWED_ORIGIN_EXACT = new Set([
  "https://astrework.app",
  "https://www.astrework.app",
]);

function isAllowedOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  return (
    ALLOWED_ORIGIN_EXACT.has(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
    /^chrome-extension:\/\/[a-p]{32}$/.test(origin)
  );
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    Vary: "Origin",
  };
  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

async function resolveCallerId(req: Request): Promise<string | null> {
  const bearerUserId = verifyAutopilotToken(
    extractBearerToken(req.headers.get("Authorization")) ?? ""
  );
  if (bearerUserId) return bearerUserId;

  try {
    const session = await getServerSession(authOptions);
    if (session?.user?.id || session?.user?.email) {
      return session.user.id || session.user.email || null;
    }
  } catch {}

  return null;
}

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export async function GET(req: Request) {
  const cors = buildCorsHeaders(req);
  try {
    const { searchParams } = new URL(req.url);
    const fingerprint = searchParams.get("fingerprint")?.trim();

    if (!fingerprint || fingerprint.length > 256) {
      return NextResponse.json(
        { error: "fingerprint query parameter is required" },
        { status: 400, headers: cors }
      );
    }

    const schema = await getCachedFormSchema(fingerprint);

    if (!schema) {
      return NextResponse.json(
        { success: true, cached: false, fingerprint },
        { headers: cors }
      );
    }

    return NextResponse.json(
      {
        success: true,
        cached: true,
        fingerprint: schema.fingerprint,
        domainPattern: schema.domainPattern,
        mappings: schema.mappings,
        verified: schema.verified,
        successCount: schema.successCount,
      },
      { headers: cors }
    );
  } catch (err: any) {
    console.error("[SchemaCache API] GET error:", err);
    return NextResponse.json(
      { error: err?.message || "Internal schema cache error" },
      { status: 500, headers: cors }
    );
  }
}

export async function POST(req: Request) {
  const cors = buildCorsHeaders(req);
  try {
    const callerId = await resolveCallerId(req);
    if (!callerId) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: cors }
      );
    }

    const declaredLen = Number(req.headers.get("content-length") || 0);
    if (declaredLen > MAX_PAYLOAD_BYTES) {
      return NextResponse.json(
        { error: `Payload exceeds maximum size of ${MAX_PAYLOAD_BYTES} bytes.` },
        { status: 413, headers: cors }
      );
    }

    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_PAYLOAD_BYTES) {
      return NextResponse.json(
        { error: `Payload exceeds maximum size of ${MAX_PAYLOAD_BYTES} bytes.` },
        { status: 413, headers: cors }
      );
    }

    let body: {
      fingerprint?: string;
      domain?: string;
      mappings?: FieldMappingItem[];
      feedback?: { success: boolean };
    };
    try {
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload" },
        { status: 400, headers: cors }
      );
    }

    const { fingerprint, domain = "", mappings, feedback } = body;

    if (!fingerprint || typeof fingerprint !== "string" || fingerprint.trim().length > 256) {
      return NextResponse.json(
        { error: "fingerprint is required" },
        { status: 400, headers: cors }
      );
    }

    // 1. Feedback telemetry update
    if (feedback && typeof feedback.success === "boolean") {
      const res = await recordSchemaFeedback(fingerprint, feedback.success);
      return NextResponse.json(
        { success: true, feedbackRecorded: true, verified: res.verified },
        { headers: cors }
      );
    }

    // 2. Schema save / contribution
    if (Array.isArray(mappings) && mappings.length > 0) {
      if (mappings.length > MAX_MAPPINGS) {
        return NextResponse.json(
          { error: `Too many mappings. Maximum is ${MAX_MAPPINGS}.` },
          { status: 400, headers: cors }
        );
      }

      const saved = await saveFormSchema(domain, fingerprint, mappings);
      if (!saved) {
        return NextResponse.json(
          { error: "Failed to persist schema mappings" },
          { status: 400, headers: cors }
        );
      }

      return NextResponse.json(
        {
          success: true,
          cached: true,
          fingerprint: saved.fingerprint,
          mappingsCount: saved.mappings.length,
          verified: saved.verified,
        },
        { headers: cors }
      );
    }

    return NextResponse.json(
      { error: "Either mappings array or feedback object is required" },
      { status: 400, headers: cors }
    );
  } catch (err: any) {
    console.error("[SchemaCache API] POST error:", err);
    return NextResponse.json(
      { error: err?.message || "Internal schema cache update error" },
      { status: 500, headers: cors }
    );
  }
}

