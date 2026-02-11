import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { scanQueue, skills } from "@/lib/schema";
import { eq, desc, and, like, or, sql } from "drizzle-orm";
import { rateLimit, getClientIp, validateScanUrl } from "@/lib/security";
import { enqueueScan, getQueueStats } from "@/lib/queries";
import { requireAuth, requireAdmin } from "@/lib/auth";

const PAGE_SIZE = 50;

/**
 * GET /api/v1/queue — Get scan queue status with skill info.
 *
 * Admin-only endpoint. Rate limited.
 *
 * Query params:
 *   page    — 1-based page number (default: 1)
 *   status  — filter by queue status (pending|processing|completed|failed)
 *   search  — search by skill name, slug, or URL (case-insensitive)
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

		const { searchParams } = new URL(request.url);
		const page = Math.max(1, Number(searchParams.get("page") ?? 1));
		const statusFilter = searchParams.get("status");
		const search = searchParams.get("search")?.trim().toLowerCase();

		const db = getDb();

		// Build query conditions
		const conditions = [];
		if (statusFilter && ["pending", "processing", "completed", "failed"].includes(statusFilter)) {
			conditions.push(eq(scanQueue.status, statusFilter as "pending" | "processing" | "completed" | "failed"));
		}

		// If searching, we need to join with skills to filter by name/slug
		// For search, we do a subquery approach: find matching skill IDs first
		let matchingSkillIds: string[] | null = null;
		if (search) {
			const pattern = `%${search}%`;
			const matchingSkills = await db
				.select({ id: skills.id })
				.from(skills)
				.where(or(
					sql`lower(${skills.name}) like ${pattern}`,
					sql`lower(${skills.slug}) like ${pattern}`,
					sql`lower(${skills.author}) like ${pattern}`,
				));
			matchingSkillIds = matchingSkills.map((s) => s.id);

			// Also match on URL directly in the scan queue
			// We'll combine skill ID matches with URL matches below
		}

		// Count total matching jobs for pagination
		let totalQuery = db.select({ count: sql<number>`count(*)` }).from(scanQueue);
		if (conditions.length > 0) {
			totalQuery = totalQuery.where(and(...conditions)) as typeof totalQuery;
		}

		// For search, we need to further filter
		let allConditions = conditions.length > 0 ? and(...conditions) : undefined;
		if (search) {
			const pattern = `%${search}%`;
			const searchCondition = matchingSkillIds && matchingSkillIds.length > 0
				? or(
					sql`lower(${scanQueue.url}) like ${pattern}`,
					sql`${scanQueue.skillId} in ${matchingSkillIds.length > 0 ? sql`(${sql.join(matchingSkillIds.map(id => sql`${id}`), sql`,`)})` : sql`(null)`}`,
				)
				: sql`lower(${scanQueue.url}) like ${pattern}`;

			allConditions = allConditions
				? and(allConditions, searchCondition)
				: searchCondition;
		}

		const [{ count: total }] = await db
			.select({ count: sql<number>`cast(count(*) as int)` })
			.from(scanQueue)
			.where(allConditions);

		const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
		const safePage = Math.min(page, totalPages);
		const offset = (safePage - 1) * PAGE_SIZE;

		// Fetch the page of jobs
		let jobsQuery = db
			.select()
			.from(scanQueue)
			.orderBy(desc(scanQueue.createdAt))
			.limit(PAGE_SIZE)
			.offset(offset);

		if (allConditions) {
			jobsQuery = jobsQuery.where(allConditions) as typeof jobsQuery;
		}

		const jobs = await jobsQuery;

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
					priority: job.priority,
					attempts: job.attempts,
					// Show a sanitized error message, not raw internals
					lastError: job.lastError ? "Scan failed — will retry" : null,
					createdAt: job.createdAt.toISOString(),
					startedAt: job.startedAt?.toISOString() ?? null,
					completedAt: job.completedAt?.toISOString() ?? null,
				};
			}),
		);

		// Stats — use real counts from the full table
		const stats = await getQueueStats();

		return NextResponse.json({
			stats,
			jobs: enrichedJobs,
			pagination: {
				page: safePage,
				pageSize: PAGE_SIZE,
				totalPages,
				totalItems: total,
			},
		});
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
