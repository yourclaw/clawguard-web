import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { scanQueue, skills } from "@/lib/schema";
import { eq, desc } from "drizzle-orm";
import { rateLimit, getClientIp, validateScanUrl } from "@/lib/security";
import { enqueueScan } from "@/lib/queries";
import { requireAuth, requireAdmin } from "@/lib/auth";

/**
 * GET /api/v1/queue — Get scan queue status with skill info.
 *
 * Admin-only endpoint. Rate limited.
 */
export async function GET(request: NextRequest) {
	try {
		// Admin check
		const adminResult = await requireAdmin();
		if ("error" in adminResult) {
			return NextResponse.json({ error: adminResult.error }, { status: adminResult.status });
		}

		// Rate limit: 60 requests per minute per IP
		const ip = getClientIp(request);
		const rateLimited = rateLimit(`queue:${ip}`, 60, 60_000);
		if (rateLimited) return rateLimited;

		const db = getDb();

		// Get all queue jobs ordered by creation date
		const jobs = await db
			.select()
			.from(scanQueue)
			.orderBy(desc(scanQueue.createdAt))
			.limit(100);

		// Enrich with skill info — strip internal error details
		const enrichedJobs = await Promise.all(
			jobs.map(async (job) => {
				const skillRows = await db
					.select({ slug: skills.slug, name: skills.name })
					.from(skills)
					.where(eq(skills.id, job.skillId))
					.limit(1);

				const skill = skillRows[0];
				return {
					id: job.id,
					skill: skill
						? { slug: skill.slug, name: skill.name }
						: { slug: "unknown", name: "Unknown" },
					url: job.url,
					reason: job.reason,
					status: job.status,
					attempts: job.attempts,
					// Show a sanitized error message, not raw internals
					lastError: job.lastError ? "Scan failed — will retry" : null,
					createdAt: job.createdAt.toISOString(),
					startedAt: job.startedAt?.toISOString() ?? null,
					completedAt: job.completedAt?.toISOString() ?? null,
				};
			}),
		);

		// Stats
		const stats = {
			pending: jobs.filter((j) => j.status === "pending").length,
			processing: jobs.filter((j) => j.status === "processing").length,
			completed: jobs.filter((j) => j.status === "completed").length,
			failed: jobs.filter((j) => j.status === "failed").length,
		};

		return NextResponse.json({ stats, jobs: enrichedJobs });
	} catch (error) {
		console.error("Queue endpoint error:", error);
		return NextResponse.json(
			{ error: "Failed to fetch queue" },
			{ status: 500 },
		);
	}
}

/**
 * POST /api/v1/queue — Enqueue a manual rescan for a skill.
 *
 * Body: { skillId: string, url: string, reason?: string }
 */
export async function POST(request: NextRequest) {
	try {
		// Auth check
		const authResult = await requireAuth();
		if ("error" in authResult) {
			return NextResponse.json({ error: authResult.error }, { status: 401 });
		}

		const ip = getClientIp(request);
		const rateLimited = rateLimit(`queue-post:${ip}`, 10, 60_000);
		if (rateLimited) return rateLimited;

		const body = await request.json();
		const { skillId, url: rawUrl, reason } = body;

		if (!skillId || typeof skillId !== "string") {
			return NextResponse.json(
				{ error: "Missing skillId" },
				{ status: 400 },
			);
		}

		const url = validateScanUrl(rawUrl);
		if (!url) {
			return NextResponse.json(
				{ error: "Invalid URL" },
				{ status: 400 },
			);
		}

		// Verify the skill exists
		const db = getDb();
		const skillRows = await db
			.select({ id: skills.id })
			.from(skills)
			.where(eq(skills.id, skillId))
			.limit(1);

		if (skillRows.length === 0) {
			return NextResponse.json(
				{ error: "Skill not found" },
				{ status: 404 },
			);
		}

		const validReasons = ["manual", "stale_rules", "version_changed", "scheduled"] as const;
		const scanReason = validReasons.includes(reason) ? reason : "manual";

		const result = await enqueueScan(skillId, url, scanReason);

		if (!result.queued) {
			return NextResponse.json({
				queued: false,
				message: "Already queued",
				id: result.id,
			});
		}

		return NextResponse.json({
			queued: true,
			id: result.id,
		});
	} catch (error) {
		console.error("Queue POST error:", error);
		return NextResponse.json(
			{ error: "Failed to enqueue scan" },
			{ status: 500 },
		);
	}
}
