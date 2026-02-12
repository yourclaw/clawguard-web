import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { skills } from "@/lib/schema";
import { desc, sql, eq, and } from "drizzle-orm";

const PAGE_SIZE = 50;

/**
 * GET /api/v1/skills — Paginated skills listing with search, filter, sort.
 *
 * Query params:
 *   page   — 1-based page number (default: 1)
 *   search — search by name, description, author, slug (case-insensitive)
 *   trust  — filter by trust level (verified|scanned|unscanned|blocked)
 *   status — filter by scan status (passed|warning|failed)
 *   sort   — sort order (highlighted|stars|newest|severity|latest-scanned)
 */
export async function GET(request: NextRequest) {
	try {
		const { searchParams } = new URL(request.url);
		const page = Math.max(1, Number(searchParams.get("page") ?? 1));
		const search = searchParams.get("search")?.trim().toLowerCase();
		const trustFilter = searchParams.get("trust");
		const statusFilter = searchParams.get("status");
		const sortParam = searchParams.get("sort") ?? "highlighted";

		const db = getDb();

		// Build WHERE conditions
		const conditions = [];

		if (trustFilter && ["verified", "scanned", "unscanned", "blocked"].includes(trustFilter)) {
			conditions.push(eq(skills.trustLevel, trustFilter as "verified" | "scanned" | "unscanned" | "blocked"));
		}

		if (statusFilter && ["passed", "warning", "failed"].includes(statusFilter)) {
			// Filter by the latest scan version's scan_status using a correlated subquery
			// "failed" matches both "failed" and "error" statuses
			if (statusFilter === "failed") {
				conditions.push(sql`(
					SELECT sv."scan_status"
					FROM "skill_versions" sv
					WHERE sv."skill_id" = "skills"."id"
					ORDER BY sv."scanned_at" DESC NULLS LAST
					LIMIT 1
				) IN ('failed', 'error')`);
			} else {
				conditions.push(sql`(
					SELECT sv."scan_status"
					FROM "skill_versions" sv
					WHERE sv."skill_id" = "skills"."id"
					ORDER BY sv."scanned_at" DESC NULLS LAST
					LIMIT 1
				) = ${statusFilter}`);
			}
		}

		if (search) {
			const pattern = `%${search}%`;
			conditions.push(sql`(
				lower(${skills.name}) like ${pattern} OR
				lower(${skills.slug}) like ${pattern} OR
				lower(${skills.author}) like ${pattern} OR
				lower(${skills.description}) like ${pattern}
			)`);
		}

		const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

		// Count total matching skills
		const [{ count: total }] = await db
			.select({ count: sql<number>`cast(count(*) as int)` })
			.from(skills)
			.where(whereClause);

		// Count by trust level for filter badges (search-filtered but NOT trust-filtered)
		const searchOnlyConditions = [];
		if (search) {
			const pattern = `%${search}%`;
			searchOnlyConditions.push(sql`(
				lower(${skills.name}) like ${pattern} OR
				lower(${skills.slug}) like ${pattern} OR
				lower(${skills.author}) like ${pattern} OR
				lower(${skills.description}) like ${pattern}
			)`);
		}
		const searchWhereClause = searchOnlyConditions.length > 0 ? and(...searchOnlyConditions) : undefined;

		const trustCountRows = await db
			.select({
				trustLevel: skills.trustLevel,
				count: sql<number>`cast(count(*) as int)`,
			})
			.from(skills)
			.where(searchWhereClause)
			.groupBy(skills.trustLevel);

		const trustCountMap: Record<string, number> = {};
		for (const row of trustCountRows) {
			trustCountMap[row.trustLevel] = row.count;
		}

		// Count by scan status for filter badges (search-filtered but NOT status-filtered)
		const statusCountRows = await db
			.select({
				scanStatus: sql<string>`(
					SELECT sv."scan_status"
					FROM "skill_versions" sv
					WHERE sv."skill_id" = "skills"."id"
					ORDER BY sv."scanned_at" DESC NULLS LAST
					LIMIT 1
				)`,
				count: sql<number>`cast(count(*) as int)`,
			})
			.from(skills)
			.where(searchWhereClause)
			.groupBy(sql`(
				SELECT sv."scan_status"
				FROM "skill_versions" sv
				WHERE sv."skill_id" = "skills"."id"
				ORDER BY sv."scanned_at" DESC NULLS LAST
				LIMIT 1
			)`);

		const statusCountMap: Record<string, number> = {};
		for (const row of statusCountRows) {
			if (row.scanStatus) {
				statusCountMap[row.scanStatus] = row.count;
			}
		}

		// Build ORDER BY
		let orderBy;
		switch (sortParam) {
			case "stars":
				orderBy = desc(skills.stars);
				break;
			case "newest":
				orderBy = desc(skills.createdAt);
				break;
			case "severity":
				// Need subquery for severity — use raw SQL
				orderBy = sql`(
					SELECT sv."severity_score"
					FROM "skill_versions" sv
					WHERE sv."skill_id" = "skills"."id"
					ORDER BY sv."scanned_at" DESC NULLS LAST
					LIMIT 1
				) DESC NULLS LAST`;
				break;
			case "latest-scanned":
				orderBy = sql`(
					SELECT sv."scanned_at"
					FROM "skill_versions" sv
					WHERE sv."skill_id" = "skills"."id"
					ORDER BY sv."scanned_at" DESC NULLS LAST
					LIMIT 1
				) DESC NULLS LAST`;
				break;
			case "highlighted":
			default:
				// Trust order: verified=0, scanned=1, unscanned=2, blocked=3
				// Then by severity ascending (lower = better)
				orderBy = sql`
					CASE ${skills.trustLevel}
						WHEN 'verified' THEN 0
						WHEN 'scanned' THEN 1
						WHEN 'unscanned' THEN 2
						WHEN 'blocked' THEN 3
						ELSE 4
					END ASC,
					COALESCE((
						SELECT sv."severity_score"
						FROM "skill_versions" sv
						WHERE sv."skill_id" = "skills"."id"
						ORDER BY sv."scanned_at" DESC NULLS LAST
						LIMIT 1
					), 999) ASC`;
				break;
		}

		const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
		const safePage = Math.min(page, totalPages);
		const offset = (safePage - 1) * PAGE_SIZE;

		// Fetch page of skills with latest scan data via correlated subqueries
		// NOTE: We use raw table-qualified SQL strings ("skills"."id") instead of
		// Drizzle column refs (${skills.id}) inside subqueries because Drizzle
		// renders unqualified names — e.g. "skill_id" = "id" — and PostgreSQL
		// resolves "id" to the subquery's own table (skill_versions.id), not the
		// outer skills.id.
		const rows = await db
			.select({
				id: skills.id,
				slug: skills.slug,
				name: skills.name,
				description: skills.description,
				author: skills.author,
				trustLevel: skills.trustLevel,
				latestVersion: skills.latestVersion,
				githubUrl: skills.githubUrl,
				stars: skills.stars,
				createdAt: skills.createdAt,
				severityScore: sql<number | null>`(
					SELECT sv."severity_score"
					FROM "skill_versions" sv
					WHERE sv."skill_id" = "skills"."id"
					ORDER BY sv."scanned_at" DESC NULLS LAST
					LIMIT 1
				)`,
				scanStatus: sql<string | null>`(
					SELECT sv."scan_status"
					FROM "skill_versions" sv
					WHERE sv."skill_id" = "skills"."id"
					ORDER BY sv."scanned_at" DESC NULLS LAST
					LIMIT 1
				)`,
				findingsCount: sql<Record<string, number> | null>`(
					SELECT sv."findings_count"
					FROM "skill_versions" sv
					WHERE sv."skill_id" = "skills"."id"
					ORDER BY sv."scanned_at" DESC NULLS LAST
					LIMIT 1
				)`,
				scannedAt: sql<string | null>`(
					SELECT sv."scanned_at"::text
					FROM "skill_versions" sv
					WHERE sv."skill_id" = "skills"."id"
					ORDER BY sv."scanned_at" DESC NULLS LAST
					LIMIT 1
				)`,
			})
			.from(skills)
			.where(whereClause)
			.orderBy(orderBy)
			.limit(PAGE_SIZE)
			.offset(offset);

		return NextResponse.json({
			skills: rows,
			pagination: {
				page: safePage,
				pageSize: PAGE_SIZE,
				totalPages,
				totalItems: total,
			},
			trustCounts: trustCountMap,
			statusCounts: statusCountMap,
		});
	} catch (error) {
		console.error("Skills list endpoint error:", error);
		return NextResponse.json(
			{ error: "Internal server error" },
			{ status: 500 },
		);
	}
}
