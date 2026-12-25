import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyAutopilotToken, extractBearerToken } from "@/lib/autopilot/tokenUtils";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";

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
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

async function resolveAuthenticatedUserId(req: Request): Promise<string | null> {
  try {
    const sessionAuth = await getServerSession(authOptions);
    if (sessionAuth?.user?.id) {
      return sessionAuth.user.id;
    }
  } catch {}

  return verifyAutopilotToken(
    extractBearerToken(req.headers.get("authorization")) ?? ""
  );
}

export async function GET(req: Request) {
  const cors = buildCorsHeaders(req);
  try {
    const userId = await resolveAuthenticatedUserId(req);

    if (!userId) {
      return NextResponse.json({ error: "Invalid or expired token" }, { status: 401, headers: cors });
    }

    // Find profile for this user
    const profile = await db.profile.findFirst({
      where: { userId },
      select: { id: true },
    });

    if (!profile) {
      return NextResponse.json({ session: null }, { headers: cors });
    }

    // Get the most recent session within the last 24 hours
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    
    const session = await db.autopilotSession.findFirst({
      where: {
        profileId: profile.id,
        createdAt: { gte: yesterday }
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        company: true,
        jobTitle: true,
        tailoredSummary: true,
        keySkills: true,
        jdText: true,
        salaryRange: true,
        workType: true,
        createdAt: true,
      }
    });

    return NextResponse.json({ session }, { headers: cors });
  } catch (error) {
    console.error("Autopilot session GET error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500, headers: cors });
  }
}

export async function POST(req: Request) {
  const cors = buildCorsHeaders(req);
  try {
    const userId = await resolveAuthenticatedUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: cors });
    }

    const profile = await db.profile.findFirst({
      where: { userId },
      select: { id: true },
    });

    if (!profile) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404, headers: cors });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400, headers: cors });
    }

    const { profileId, company, jobTitle, jdText, tailoredSummary, keySkills, workType, salaryRange } = body as {
      profileId?: string;
      company?: string;
      jobTitle?: string;
      jdText?: string;
      tailoredSummary?: string;
      keySkills?: unknown;
      workType?: string;
      salaryRange?: string;
    };

    // Enforce 1-Account = 1-Profile: never allow writing to another user's profile
    if (profileId && profileId !== profile.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: cors });
    }

    if (typeof jdText !== "string" || !jdText.trim() || typeof tailoredSummary !== "string" || !tailoredSummary.trim()) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400, headers: cors });
    }

    if (jdText.length > 50000 || tailoredSummary.length > 10000) {
      return NextResponse.json({ error: "Payload exceeds maximum allowed length" }, { status: 413, headers: cors });
    }

    const normalizedSkills = Array.isArray(keySkills)
      ? keySkills.slice(0, 100).map((s) => String(s).slice(0, 100))
      : [];

    const session = await db.autopilotSession.create({
      data: {
        profileId: profile.id,
        company: typeof company === "string" ? company.slice(0, 300) : undefined,
        jobTitle: typeof jobTitle === "string" ? jobTitle.slice(0, 300) : undefined,
        jdText,
        tailoredSummary,
        keySkills: JSON.stringify(normalizedSkills),
        workType: typeof workType === "string" ? workType.slice(0, 100) : undefined,
        salaryRange: typeof salaryRange === "string" ? salaryRange.slice(0, 100) : undefined,
      }
    });

    return NextResponse.json({ session }, { headers: cors });
  } catch (error) {
    console.error("Autopilot session POST error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500, headers: cors });
  }
}

export async function OPTIONS(req: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req),
  });
}
