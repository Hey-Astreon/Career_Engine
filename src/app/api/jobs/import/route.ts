import crypto from "crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { PlatformSource } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { verifyAutopilotToken, extractBearerToken } from "@/lib/autopilot/tokenUtils";
import { ingestNormalizedJobs } from "@/lib/providers/registry";
import { NormalizedJob } from "@/lib/providers/types";
import {
  sanitizeRoleTitle,
  cleanCompanySlug,
  parseRemoteScope,
  determineCategory,
  determineJobType,
  determineExperienceLevel,
  isStrictlyRemoteDeveloperRole,
  determineOpportunitySignals,
} from "@/lib/providers/normalize";
import { cache } from "@/lib/cache/redis";

const MAX_IMPORT_BATCH_SIZE = 200;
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
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    Vary: "Origin",
  };
  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function timingSafeSecretMatch(provided: string, expected: string): boolean {
  const a = crypto.createHash("sha256").update(provided).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

async function isAuthorizedImporter(req: Request): Promise<boolean> {
  const bearer = extractBearerToken(req.headers.get("Authorization"));
  if (bearer) {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (cronSecret && timingSafeSecretMatch(bearer, cronSecret)) {
      return true;
    }
    if (verifyAutopilotToken(bearer)) {
      return true;
    }
  }

  try {
    const session = await getServerSession(authOptions);
    if (session?.user?.id || session?.user?.email) {
      return true;
    }
  } catch {}

  return false;
}

function sanitizeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req) });
}

export interface IngestJobPayloadItem {
  title: string;
  company: string;
  location?: string;
  url: string;
  rawDescription?: string;
  salary?: string;
  tags?: string[];
  postedAt?: string | Date;
}

export async function POST(req: Request) {
  const cors = buildCorsHeaders(req);
  try {
    if (!(await isAuthorizedImporter(req))) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401, headers: cors }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || !Array.isArray(body.jobs)) {
      return NextResponse.json(
        { success: false, error: "Invalid payload. 'jobs' array is required." },
        { status: 400, headers: cors }
      );
    }

    if (body.jobs.length > MAX_IMPORT_BATCH_SIZE) {
      return NextResponse.json(
        {
          success: false,
          error: `Batch size exceeds maximum of ${MAX_IMPORT_BATCH_SIZE} jobs.`,
        },
        { status: 400, headers: cors }
      );
    }

    const rawSource = (body.source || "WELLFOUND").toUpperCase();
    const providerKey =
      rawSource === "INTERN_LIST" || rawSource === "INTERNLIST"
        ? PlatformSource.INTERN_LIST
        : rawSource === "JOBRIGHT"
        ? PlatformSource.JOBRIGHT
        : PlatformSource.WELLFOUND;

    const rawJobs: IngestJobPayloadItem[] = body.jobs;
    const normalizedJobs: NormalizedJob[] = [];
    let rejectedCount = 0;

    for (const item of rawJobs) {
      if (!item.title || !item.company || !item.url) {
        rejectedCount++;
        continue;
      }

      const cleanUrl = sanitizeHttpUrl(String(item.url));
      if (!cleanUrl) {
        rejectedCount++;
        continue;
      }

      const title = sanitizeRoleTitle(item.title);
      const { company, companySlug } = cleanCompanySlug(item.company);
      const location = item.location?.trim() || "Remote";
      const rawDesc = item.rawDescription?.trim() || "";

      // Quality gating: Must be developer role and remote
      const isRemoteDev = isStrictlyRemoteDeveloperRole(title, location, rawDesc);
      if (!isRemoteDev) {
        rejectedCount++;
        continue;
      }

      const experienceLevel = determineExperienceLevel(title, rawDesc);
      const earlyCareerLevels = [
        "Internship",
        "Fresher / Entry Level (0-1 Yr)",
        "Junior (1-3 Yrs)",
        "0-3 Years (Entry/Junior)",
      ];
      if (!earlyCareerLevels.includes(experienceLevel)) {
        rejectedCount++;
        continue;
      }

      const postedAt = item.postedAt ? new Date(item.postedAt) : new Date();

      const signals = determineOpportunitySignals({
        postedAt,
        applicationUrlType: "AGGREGATOR_PAGE",
        canonicalAppUrl: cleanUrl,
        providerKey,
      });

      const normalized: NormalizedJob = {
        providerKey,
        company,
        companySlug,
        title,
        category: determineCategory(title),
        jobType: determineJobType(title, rawDesc),
        experienceLevel,
        location,
        isRemote: true,
        remoteScope: parseRemoteScope(location, rawDesc),
        discoveryUrl: cleanUrl,
        canonicalAppUrl: cleanUrl,
        applicationUrlType: "AGGREGATOR_PAGE",
        verificationStatus: "VERIFIED_AGGREGATOR",
        postedAt,
        opportunitySignals: signals,
        rawDescription: rawDesc.length > 50 ? rawDesc : `${title} at ${company}. Harvested from ${rawSource}.`,
        hasFullText: rawDesc.length > 200,
        technologies: Array.isArray(item.tags) ? item.tags : [],
      };

      normalizedJobs.push(normalized);
    }

    if (normalizedJobs.length === 0) {
      return NextResponse.json(
        {
          success: true,
          received: rawJobs.length,
          normalized: 0,
          rejected: rejectedCount,
          inserted: 0,
          updated: 0,
          message: "No roles matched remote 0-3 YOE developer criteria.",
        },
        { headers: cors }
      );
    }

    // Ingest into Opportunity and JobPosting tables
    const { insertedCount, updatedCount } = await ingestNormalizedJobs(normalizedJobs);

    // Invalidate active feed cache
    await cache.delPattern("feed:*");
    await cache.del("health:sources:v1");

    return NextResponse.json(
      {
        success: true,
        source: providerKey,
        received: rawJobs.length,
        normalized: normalizedJobs.length,
        rejected: rejectedCount,
        inserted: insertedCount,
        updated: updatedCount,
      },
      { headers: cors }
    );
  } catch (error) {
    console.error("[api/jobs/import] Error ingesting jobs:", error);
    return NextResponse.json(
      { success: false, error: "Internal Server Error" },
      { status: 500, headers: cors }
    );
  }
}
