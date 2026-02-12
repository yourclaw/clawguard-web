import { eq, desc, and, sql } from "drizzle-orm";
import { getDb } from "./db";
import { skills, skillVersions, findings, scanQueue, users, comments, securityReports, skillCves } from "./schema";
import type { ScanReport } from "@yourclaw/clawguard-scanner";
import { decomposeSlug } from "./slug-utils";
import { getLatestCommitSha } from "./github-api";
import { parseGitHubUrl } from "./security";

// ── Skills listing ──

export async function listSkillsWithLatestScan() {
	const db = getDb();

	// Single query with correlated subqueries — avoids N+1 problem.
	// NOTE: We use raw table-qualified SQL ("skills"."id") inside subqueries
	// because Drizzle's ${skills.id} renders unqualified "id", which PostgreSQL
	// resolves to skill_versions.id inside the subquery scope.
	const rows = await db
		.select({
			id: skills.id,
			slug: skills.slug,
			name: skills.name,
			author: skills.author,
			description: skills.description,
			trustLevel: skills.trustLevel,
			latestVersion: skills.latestVersion,
			githubUrl: skills.githubUrl,
			clawhubUrl: skills.clawhubUrl,
			stars: skills.stars,
			lastCommitSha: skills.lastCommitSha,
			createdBy: skills.createdBy,
			createdAt: skills.createdAt,
			updatedAt: skills.updatedAt,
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
			scannedAt: sql<Date | null>`(
				SELECT sv."scanned_at"
				FROM "skill_versions" sv
				WHERE sv."skill_id" = "skills"."id"
				ORDER BY sv."scanned_at" DESC NULLS LAST
				LIMIT 1
			)`,
		})
		.from(skills)
		.orderBy(desc(skills.updatedAt));

	return rows;
}

// ── Landing page queries (targeted, small result sets) ──

type TrustLevel = "verified" | "scanned" | "unscanned" | "blocked";

export async function getRecentSkills(limit = 8) {
	const db = getDb();
	const rows = await db.execute<{
		id: string;
		slug: string;
		name: string;
		author: string | null;
		description: string | null;
		trust_level: string;
		latest_version: string | null;
		github_url: string | null;
		clawhub_url: string | null;
		stars: number;
		last_commit_sha: string | null;
		created_by: string | null;
		created_at: Date;
		updated_at: Date;
		severity_score: number | null;
		scan_status: string | null;
		findings_count: Record<string, number> | null;
		scanned_at: Date | null;
	}>(sql`
		SELECT
			s.*,
			lv.severity_score,
			lv.scan_status,
			lv.findings_count,
			lv.scanned_at
		FROM skills s
		LEFT JOIN LATERAL (
			SELECT severity_score, scan_status, findings_count, scanned_at
			FROM skill_versions
			WHERE skill_id = s.id
			ORDER BY scanned_at DESC NULLS LAST
			LIMIT 1
		) lv ON true
		ORDER BY s.updated_at DESC
		LIMIT ${limit}
	`);
	return rows.map((r) => ({
		id: r.id,
		slug: r.slug,
		name: r.name,
		author: r.author,
		description: r.description,
		trustLevel: r.trust_level as TrustLevel,
		latestVersion: r.latest_version,
		githubUrl: r.github_url,
		clawhubUrl: r.clawhub_url,
		stars: r.stars,
		lastCommitSha: r.last_commit_sha,
		createdBy: r.created_by,
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		severityScore: r.severity_score,
		scanStatus: r.scan_status,
		findingsCount: r.findings_count,
		scannedAt: r.scanned_at,
	}));
}

export async function getVerifiedSkills(limit = 4) {
	const db = getDb();
	const rows = await db.execute<{
		id: string;
		slug: string;
		name: string;
		author: string | null;
		description: string | null;
		trust_level: string;
		latest_version: string | null;
		github_url: string | null;
		clawhub_url: string | null;
		stars: number;
		last_commit_sha: string | null;
		created_by: string | null;
		created_at: Date;
		updated_at: Date;
		severity_score: number | null;
		scan_status: string | null;
		findings_count: Record<string, number> | null;
		scanned_at: Date | null;
	}>(sql`
		SELECT
			s.*,
			lv.severity_score,
			lv.scan_status,
			lv.findings_count,
			lv.scanned_at
		FROM skills s
		LEFT JOIN LATERAL (
			SELECT severity_score, scan_status, findings_count, scanned_at
			FROM skill_versions
			WHERE skill_id = s.id
			ORDER BY scanned_at DESC NULLS LAST
			LIMIT 1
		) lv ON true
		WHERE s.trust_level IN ('scanned', 'verified')
		ORDER BY s.updated_at DESC
		LIMIT ${limit}
	`);
	return rows.map((r) => ({
		id: r.id,
		slug: r.slug,
		name: r.name,
		author: r.author,
		description: r.description,
		trustLevel: r.trust_level as TrustLevel,
		latestVersion: r.latest_version,
		githubUrl: r.github_url,
		clawhubUrl: r.clawhub_url,
		stars: r.stars,
		lastCommitSha: r.last_commit_sha,
		createdBy: r.created_by,
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		severityScore: r.severity_score,
		scanStatus: r.scan_status,
		findingsCount: r.findings_count,
		scannedAt: r.scanned_at,
	}));
}

// ── Single skill lookup ──

export async function getSkillBySlug(slug: string) {
	const db = getDb();
	const result = await db
		.select()
		.from(skills)
		.where(eq(skills.slug, slug))
		.limit(1);
	return result[0] ?? null;
}

/**
 * Look up a skill by an unscoped slug (e.g. "search-xepv0").
 * Used for backward compatibility when old-format URLs are accessed.
 * Matches both:
 *   - Scoped records like "author/search-xepv0" (suffix match)
 *   - Unscoped records like "search-xepv0" (exact match, pre-migration)
 * Returns the full skill if exactly one match is found, null otherwise.
 */
export async function getSkillByUnscopedSlug(unscopedSlug: string) {
	const db = getDb();
	const result = await db
		.select()
		.from(skills)
		.where(
			sql`${skills.slug} LIKE '%/' || ${unscopedSlug} OR ${skills.slug} = ${unscopedSlug}`,
		)
		.limit(2);
	// Only return if exactly one match — ambiguous matches return null
	return result.length === 1 ? result[0] : null;
}

// ── Skill with latest scan + findings ──

export async function getSkillWithLatestScan(slug: string) {
	const db = getDb();
	const skill = await getSkillBySlug(slug);
	if (!skill) return null;

	const versions = await db
		.select()
		.from(skillVersions)
		.where(eq(skillVersions.skillId, skill.id))
		.orderBy(sql`${skillVersions.scannedAt} DESC NULLS LAST`)
		.limit(1);

	const latestVersion = versions[0] ?? null;

	let skillFindings: (typeof findings.$inferSelect)[] = [];
	if (latestVersion) {
		skillFindings = await db
			.select()
			.from(findings)
			.where(eq(findings.skillVersionId, latestVersion.id));
	}

	return { skill, latestVersion, findings: skillFindings };
}

// ── Paginated scan history ──

export async function getSkillScanHistory(
	skillId: string,
	page: number = 1,
	pageSize: number = 10,
) {
	const db = getDb();
	const offset = (page - 1) * pageSize;

	const countResult = await db
		.select({ count: sql<number>`count(*)` })
		.from(skillVersions)
		.where(eq(skillVersions.skillId, skillId));

	const totalCount = Number(countResult[0]?.count ?? 0);
	const totalPages = Math.ceil(totalCount / pageSize);

	const versions = await db
		.select({
			id: skillVersions.id,
			version: skillVersions.version,
			commitSha: skillVersions.commitSha,
			scanStatus: skillVersions.scanStatus,
			severityScore: skillVersions.severityScore,
			findingsCount: skillVersions.findingsCount,
			scanReport: skillVersions.scanReport,
			scannedAt: skillVersions.scannedAt,
			createdAt: skillVersions.createdAt,
		})
		.from(skillVersions)
		.where(eq(skillVersions.skillId, skillId))
		.orderBy(sql`${skillVersions.scannedAt} DESC NULLS LAST`)
		.limit(pageSize)
		.offset(offset);

	return {
		versions,
		pagination: {
			page,
			pageSize,
			totalCount,
			totalPages,
			hasNext: page < totalPages,
			hasPrev: page > 1,
		},
	};
}

// ── Dashboard stats ──

export async function getDashboardStats() {
	const db = getDb();

	// Count by trust level (single aggregation query)
	const trustRows = await db
		.select({
			trustLevel: skills.trustLevel,
			count: sql<number>`cast(count(*) as int)`,
		})
		.from(skills)
		.groupBy(skills.trustLevel);

	const byTrustLevel: Record<string, number> = {};
	let total = 0;
	for (const row of trustRows) {
		byTrustLevel[row.trustLevel] = row.count;
		total += row.count;
	}

	// Count by latest scan status using a subquery for latest version per skill
	const scanStatusRows = await db.execute<{ scan_status: string; count: number }>(sql`
		SELECT latest.scan_status, cast(count(*) as int) as count
		FROM (
			SELECT DISTINCT ON (skill_id)
				skill_id, scan_status
			FROM skill_versions
			ORDER BY skill_id, scanned_at DESC NULLS LAST
		) latest
		GROUP BY latest.scan_status
	`);

	const byScanStatus: Record<string, number> = {};
	for (const row of scanStatusRows) {
		byScanStatus[row.scan_status] = row.count;
	}

	return { total, byTrustLevel, byScanStatus };
}

// ── Leaderboard queries ──

export interface LeaderboardSkill {
	slug: string;
	name: string;
	author: string | null;
	stars: number;
	severityScore: number | null;
	scanStatus: string | null;
	totalFindings: number;
	scannedAt: Date | null;
}

/**
 * Top starred skills.
 */
export async function getTopStarredSkills(limit = 10): Promise<LeaderboardSkill[]> {
	const db = getDb();
	const rows = await db
		.select({
			slug: skills.slug,
			name: skills.name,
			author: skills.author,
			stars: skills.stars,
			severityScore: sql<number | null>`(
				SELECT sv."severity_score"
				FROM "skill_versions" sv
				WHERE sv."skill_id" = "skills"."id"
				ORDER BY sv."scanned_at" DESC NULLS LAST LIMIT 1
			)`,
			scanStatus: sql<string | null>`(
				SELECT sv."scan_status"
				FROM "skill_versions" sv
				WHERE sv."skill_id" = "skills"."id"
				ORDER BY sv."scanned_at" DESC NULLS LAST LIMIT 1
			)`,
			totalFindings: sql<number>`coalesce((
				SELECT cast(
					coalesce((sv."findings_count"->>'critical')::int, 0) +
					coalesce((sv."findings_count"->>'high')::int, 0) +
					coalesce((sv."findings_count"->>'medium')::int, 0) +
					coalesce((sv."findings_count"->>'low')::int, 0)
				as int)
				FROM "skill_versions" sv
				WHERE sv."skill_id" = "skills"."id"
				ORDER BY sv."scanned_at" DESC NULLS LAST LIMIT 1
			), 0)`,
			scannedAt: sql<Date | null>`(
				SELECT sv."scanned_at"
				FROM "skill_versions" sv
				WHERE sv."skill_id" = "skills"."id"
				ORDER BY sv."scanned_at" DESC NULLS LAST LIMIT 1
			)`,
		})
		.from(skills)
		.orderBy(desc(skills.stars), desc(skills.updatedAt))
		.limit(limit);
	return rows;
}

/**
 * Most secure skills — lowest severity scores and fewest findings across all scanned skills.
 */
export async function getMostSecureSkills(limit = 10): Promise<LeaderboardSkill[]> {
	const db = getDb();
	const rows = await db.execute<{
		slug: string;
		name: string;
		author: string | null;
		stars: number;
		severity_score: number | null;
		scan_status: string | null;
		total_findings: number;
		scanned_at: Date | null;
	}>(sql`
		SELECT
			s.slug, s.name, s.author, s.stars,
			lv.severity_score, lv.scan_status, lv.scanned_at,
			coalesce(
				(lv.findings_count->>'critical')::int, 0) +
				coalesce((lv.findings_count->>'high')::int, 0) +
				coalesce((lv.findings_count->>'medium')::int, 0) +
				coalesce((lv.findings_count->>'low')::int, 0
			) as total_findings
		FROM skills s
		JOIN LATERAL (
			SELECT severity_score, scan_status, scanned_at, findings_count
			FROM skill_versions
			WHERE skill_id = s.id
			ORDER BY scanned_at DESC NULLS LAST
			LIMIT 1
		) lv ON true
		WHERE lv.scan_status IN ('passed', 'warning')
		ORDER BY
			lv.severity_score ASC,
			coalesce((lv.findings_count->>'critical')::int, 0) +
				coalesce((lv.findings_count->>'high')::int, 0) +
				coalesce((lv.findings_count->>'medium')::int, 0) +
				coalesce((lv.findings_count->>'low')::int, 0) ASC,
			lv.scanned_at DESC NULLS LAST,
			s.stars DESC
		LIMIT ${limit}
	`);
	return rows.map((r) => ({
		slug: r.slug,
		name: r.name,
		author: r.author,
		stars: r.stars,
		severityScore: r.severity_score,
		scanStatus: r.scan_status,
		totalFindings: r.total_findings,
		scannedAt: r.scanned_at,
	}));
}

/**
 * Riskiest skills — highest severity scores, most findings.
 */
export async function getRiskiestSkills(limit = 10): Promise<LeaderboardSkill[]> {
	const db = getDb();
	const rows = await db.execute<{
		slug: string;
		name: string;
		author: string | null;
		stars: number;
		severity_score: number | null;
		scan_status: string | null;
		total_findings: number;
		scanned_at: Date | null;
	}>(sql`
		SELECT
			s.slug, s.name, s.author, s.stars,
			lv.severity_score, lv.scan_status, lv.scanned_at,
			coalesce(
				(lv.findings_count->>'critical')::int, 0) +
				coalesce((lv.findings_count->>'high')::int, 0) +
				coalesce((lv.findings_count->>'medium')::int, 0) +
				coalesce((lv.findings_count->>'low')::int, 0
			) as total_findings
		FROM skills s
		JOIN LATERAL (
			SELECT severity_score, scan_status, scanned_at, findings_count
			FROM skill_versions
			WHERE skill_id = s.id
			ORDER BY scanned_at DESC NULLS LAST
			LIMIT 1
		) lv ON true
		WHERE lv.scan_status IN ('warning', 'failed')
		ORDER BY lv.severity_score DESC, total_findings DESC
		LIMIT ${limit}
	`);
	return rows.map((r) => ({
		slug: r.slug,
		name: r.name,
		author: r.author,
		stars: r.stars,
		severityScore: r.severity_score,
		scanStatus: r.scan_status,
		totalFindings: r.total_findings,
		scannedAt: r.scanned_at,
	}));
}

// ── Alias for check endpoint ──

export async function getSkillCheckData(name: string) {
	return getSkillWithLatestScan(name);
}

// ── Insert/update after scan ──

export async function upsertSkillWithScanResults(
	scanReport: ScanReport,
	githubUrl?: string,
	clawhubUrl?: string,
	existingSkillId?: string,
	commitSha?: string,
) {
	const db = getDb();
	const {
		skill: skillMeta,
		findings: scanFindings,
		score,
		status,
	} = scanReport;

	// Determine trust level from scan status
	const trustLevel =
		status === "failed" || status === "blocked"
			? ("blocked" as const)
			: status === "passed"
				? ("scanned" as const)
				: ("scanned" as const);

	// Upsert skill — prefer existingSkillId (from queue job) over slug lookup
	let existingSkill: Awaited<ReturnType<typeof getSkillBySlug>> | null = null;
	if (existingSkillId) {
		const rows = await db
			.select()
			.from(skills)
			.where(eq(skills.id, existingSkillId))
			.limit(1);
		existingSkill = rows[0] ?? null;
	}
	if (!existingSkill) {
		existingSkill = await getSkillBySlug(skillMeta.slug);
	}
	let skillId: string;

	if (existingSkill) {
		skillId = existingSkill.id;
		await db
			.update(skills)
			.set({
				name: skillMeta.name ?? existingSkill.name,
				// Keep existing slug — the scanner may return a generic/conflicting slug
				// (e.g. "search-x" when the URL-derived slug is "search-xepv0")
				trustLevel,
				latestVersion: skillMeta.version ?? "unknown",
				description: skillMeta.description ?? existingSkill.description,
				author: skillMeta.author ?? existingSkill.author,
				githubUrl: githubUrl ?? existingSkill.githubUrl,
				clawhubUrl: clawhubUrl ?? existingSkill.clawhubUrl,
				...(commitSha ? { lastCommitSha: commitSha } : {}),
				updatedAt: new Date(),
			})
			.where(eq(skills.id, skillId));
	} else {
		const inserted = await db
			.insert(skills)
			.values({
				slug: skillMeta.slug,
				name: skillMeta.name,
				description: skillMeta.description,
				author: skillMeta.author,
				githubUrl,
				clawhubUrl,
				trustLevel,
				latestVersion: skillMeta.version ?? "unknown",
				lastCommitSha: commitSha,
			})
			.returning({ id: skills.id });
		skillId = inserted[0].id;
	}

	// Map scanner status to DB enum — scanner has "blocked" which DB doesn't
	const dbScanStatus: "passed" | "warning" | "failed" | "error" =
		status === "blocked" ? "failed" : (status as "passed" | "warning" | "failed" | "error");

	// Insert skill version
	const versionInsert = await db
		.insert(skillVersions)
		.values({
			skillId,
			version: skillMeta.version ?? "unknown",
			commitSha,
			scanStatus: dbScanStatus,
			severityScore: score.total,
			findingsCount: {
				critical: score.critical,
				high: score.high,
				medium: score.medium,
				low: score.low,
				info: score.info,
			},
			scanReport: scanReport as unknown as Record<string, unknown>,
			scannedAt: new Date(),
		})
		.returning({ id: skillVersions.id });

	const versionId = versionInsert[0].id;

	// Insert findings
	if (scanFindings.length > 0) {
		await db.insert(findings).values(
			scanFindings.map((f) => ({
				skillVersionId: versionId,
				ruleId: f.id,
				severity: f.severity as "critical" | "high" | "medium" | "low" | "info",
				category: f.category,
				message: f.message,
				scanner: f.scanner,
				evidence: f.evidence,
				lineNumber: f.lineNumber,
				filePath: f.filePath,
			})),
		);
	}

	return { skillId, versionId };
}

// ── Scan Queue ──

/**
 * Check if a skill has a pending or in-progress scan in the queue.
 * Returns the queue status ("pending" | "processing") or null if not queued.
 */
export async function getSkillQueueStatus(
	skillId: string,
): Promise<{ status: "pending" | "processing"; reason: string; createdAt: Date } | null> {
	const db = getDb();

	const rows = await db
		.select({
			status: scanQueue.status,
			reason: scanQueue.reason,
			createdAt: scanQueue.createdAt,
		})
		.from(scanQueue)
		.where(
			and(
				eq(scanQueue.skillId, skillId),
				sql`${scanQueue.status} IN ('pending', 'processing')`,
			),
		)
		.limit(1);

	if (rows.length === 0) return null;

	return {
		status: rows[0].status as "pending" | "processing",
		reason: rows[0].reason,
		createdAt: rows[0].createdAt,
	};
}

/**
 * Enqueue a skill for re-scanning. Skips if already pending for same skill.
 */
export async function enqueueScan(
	skillId: string,
	url: string,
	reason: "stale_rules" | "version_changed" | "manual" | "scheduled",
) {
	const db = getDb();

	// Check if there's already a pending/processing job for this skill
	const existing = await db
		.select()
		.from(scanQueue)
		.where(
			and(
				eq(scanQueue.skillId, skillId),
				sql`${scanQueue.status} IN ('pending', 'processing')`,
			),
		)
		.limit(1);

	if (existing.length > 0) {
		return { queued: false, reason: "already_queued", id: existing[0].id };
	}

	const inserted = await db
		.insert(scanQueue)
		.values({ skillId, url, reason })
		.returning({ id: scanQueue.id });

	return { queued: true, id: inserted[0].id };
}

/**
 * Bulk-enqueue multiple skills for scanning. Much faster than calling
 * `enqueueScan()` in a loop — does everything in 2 DB queries:
 *   1. SELECT to find skills already pending/processing (skip them)
 *   2. Batch INSERT for the rest
 *
 * Returns the number of newly enqueued skills.
 */
export async function bulkEnqueueScans(
	items: Array<{ skillId: string; url: string; reason: "stale_rules" | "version_changed" | "manual" | "scheduled" }>,
): Promise<number> {
	if (items.length === 0) return 0;

	const db = getDb();

	// 1. Find all skills that already have a pending/processing job
	const pendingJobs = await db
		.select({ skillId: scanQueue.skillId })
		.from(scanQueue)
		.where(sql`${scanQueue.status} IN ('pending', 'processing')`);
	const pendingSkillIds = new Set(pendingJobs.map((j) => j.skillId));

	// 2. Filter out already-queued skills
	const toEnqueue = items.filter((item) => !pendingSkillIds.has(item.skillId));
	if (toEnqueue.length === 0) return 0;

	// 3. Batch insert in chunks of 200
	const BATCH_SIZE = 200;
	for (let i = 0; i < toEnqueue.length; i += BATCH_SIZE) {
		const batch = toEnqueue.slice(i, i + BATCH_SIZE);
		await db.insert(scanQueue).values(
			batch.map((item) => ({
				skillId: item.skillId,
				url: item.url,
				reason: item.reason,
			})),
		);
	}

	return toEnqueue.length;
}

/**
 * Create a placeholder skill from a URL if it doesn't exist, then enqueue it.
 * Used by the scan page to queue new skills without running a synchronous scan.
 *
 * Returns { skillId, slug, queued, queueId }.
 */
export async function ensureSkillAndEnqueue(
	url: string,
	slug: string,
	name: string,
	author: string | null,
	source: "github" | "clawhub",
	createdBy?: string,
	reason: "stale_rules" | "version_changed" | "manual" | "scheduled" = "manual",
) {
	const db = getDb();

	// Check if the skill already exists (scoped slug)
	let existing = await getSkillBySlug(slug);

	// If not found by scoped slug, check for old unscoped record
	if (!existing) {
		const { skillName } = decomposeSlug(slug);
		const legacy = await getSkillByUnscopedSlug(skillName);
		if (legacy) {
			// Upgrade old slug → scoped format
			await db
				.update(skills)
				.set({ slug, author: author ?? legacy.author })
				.where(eq(skills.id, legacy.id));
			existing = { ...legacy, slug } as typeof existing;
		}
	}

	if (!existing) {
		const inserted = await db
			.insert(skills)
			.values({
				slug,
				name,
				author,
				trustLevel: "unscanned",
				githubUrl: source === "github" ? url : undefined,
				clawhubUrl: source === "clawhub" ? url : undefined,
				createdBy,
			})
			.returning({ id: skills.id });
		existing = { id: inserted[0].id, slug } as typeof existing;
	}

	const result = await enqueueScan(existing!.id, url, reason);

	return {
		skillId: existing!.id,
		slug,
		queued: result.queued,
		queueId: result.id,
	};
}

/**
 * Recover jobs stuck in "processing" for longer than `staleMinutes`.
 *
 * If a worker crashes or times out, claimed jobs stay "processing" forever.
 * This resets them to "pending" (if attempts < 3) or "failed" so they can
 * be retried or cleaned up.
 *
 * Returns the number of jobs recovered.
 */
export async function recoverStuckJobs(staleMinutes: number = 10): Promise<number> {
	const db = getDb();
	const cutoffISO = new Date(Date.now() - staleMinutes * 60 * 1000).toISOString();

	// Reset stuck jobs with remaining attempts back to pending
	const recovered = await db
		.update(scanQueue)
		.set({
			status: "pending",
			startedAt: sql`null`,
		})
		.where(
			and(
				eq(scanQueue.status, "processing"),
				sql`${scanQueue.startedAt} < ${cutoffISO}::timestamptz`,
				sql`${scanQueue.attempts} < 3`,
			),
		)
		.returning({ id: scanQueue.id });

	// Mark stuck jobs with no remaining attempts as failed
	const abandoned = await db
		.update(scanQueue)
		.set({
			status: "failed",
			lastError: "Abandoned: stuck in processing for too long",
		})
		.where(
			and(
				eq(scanQueue.status, "processing"),
				sql`${scanQueue.startedAt} < ${cutoffISO}::timestamptz`,
				sql`${scanQueue.attempts} >= 3`,
			),
		)
		.returning({ id: scanQueue.id });

	return recovered.length + abandoned.length;
}

/**
 * Claim up to `batchSize` pending scan jobs at once for parallel processing.
 */
export async function claimScanBatch(batchSize: number) {
	const db = getDb();

	const pending = await db
		.select()
		.from(scanQueue)
		.where(
			and(
				eq(scanQueue.status, "pending"),
				sql`${scanQueue.attempts} < 3`,
			),
		)
		.orderBy(desc(scanQueue.priority), scanQueue.createdAt)
		.limit(batchSize);

	if (pending.length === 0) return [];

	// Claim all of them
	for (const job of pending) {
		await db
			.update(scanQueue)
			.set({
				status: "processing",
				startedAt: new Date(),
				attempts: job.attempts + 1,
			})
			.where(
				and(
					eq(scanQueue.id, job.id),
					eq(scanQueue.status, "pending"),
				),
			);
	}

	return pending;
}

/**
 * Look up a queue job by ID. Returns the job or null.
 */
export async function getQueueJob(jobId: string) {
	const db = getDb();
	const rows = await db
		.select()
		.from(scanQueue)
		.where(eq(scanQueue.id, jobId))
		.limit(1);
	return rows[0] ?? null;
}

/**
 * Mark a scan job as completed.
 */
export async function completeScanJob(jobId: string) {
	const db = getDb();
	await db
		.update(scanQueue)
		.set({ status: "completed", completedAt: new Date() })
		.where(eq(scanQueue.id, jobId));
}

/**
 * Mark a scan job as failed (will retry if attempts < 3).
 */
export async function failScanJob(jobId: string, error: string) {
	const db = getDb();
	const jobs = await db
		.select()
		.from(scanQueue)
		.where(eq(scanQueue.id, jobId))
		.limit(1);

	const job = jobs[0];
	const newStatus = job && job.attempts >= 3 ? "failed" : "pending";

	await db
		.update(scanQueue)
		.set({
			status: newStatus as "pending" | "failed",
			lastError: error,
		})
		.where(eq(scanQueue.id, jobId));
}

/**
 * Find all skills that need (re-)scanning.
 *
 * A skill is considered stale when ANY of these are true:
 *   1. It has never been scanned (no scan report at all — "unscanned").
 *   2. Its latest scan used a different rule count than the current one.
 *
 * Excluded:
 *   - Skills with trustLevel "blocked" (admin-blocked, skip until unblocked).
 *   - Skills with no URL (can't scan without a source).
 */
export async function findStaleSkills(currentRulesCount: number) {
	const db = getDb();

	// Single query: LEFT JOIN to get each skill's latest scan version.
	// A skill is stale if:
	//   - It has never been scanned (no version row)
	//   - Its latest scan used a different rules count
	// Skip blocked skills and skills without a scannable URL.
	const rows = await db
		.select({
			skillId: skills.id,
			slug: skills.slug,
			githubUrl: skills.githubUrl,
			clawhubUrl: skills.clawhubUrl,
			trustLevel: skills.trustLevel,
			// Subquery for the latest version's scan report
			latestReport: sql<unknown>`(
				SELECT sv."scan_report"
				FROM "skill_versions" sv
				WHERE sv."skill_id" = "skills"."id"
				ORDER BY sv."scanned_at" DESC NULLS LAST
				LIMIT 1
			)`,
		})
		.from(skills)
		.where(sql`${skills.trustLevel} != 'blocked'`);

	const stale: Array<{
		skillId: string;
		slug: string;
		url: string;
		storedRulesCount: number | null;
	}> = [];

	for (const row of rows) {
		const url = row.clawhubUrl ?? row.githubUrl;
		if (!url) continue;

		// Never scanned → stale
		if (!row.latestReport) {
			stale.push({ skillId: row.skillId, slug: row.slug, url, storedRulesCount: null });
			continue;
		}

		const report = row.latestReport as Record<string, unknown>;
		const storedRulesCount = report.rulesChecked as number | undefined;

		if (storedRulesCount == null || storedRulesCount !== currentRulesCount) {
			stale.push({ skillId: row.skillId, slug: row.slug, url, storedRulesCount: storedRulesCount ?? null });
		}
	}

	return stale;
}

/**
 * Find skills whose latest commit SHA has changed on GitHub since last scan.
 *
 * Only checks skills that:
 *   - Have a GitHub URL
 *   - Have a stored lastCommitSha (i.e., have been scanned at least once)
 *   - Are not blocked
 *
 * Makes one GitHub API call per skill (GET /repos/.../commits?per_page=1).
 * Errors for individual skills are logged but non-fatal.
 */
export async function findSkillsWithChangedCommits(): Promise<
	Array<{
		skillId: string;
		slug: string;
		url: string;
		oldSha: string;
		newSha: string;
	}>
> {
	const db = getDb();
	const allSkills = await db.select().from(skills);

	const changed: Array<{
		skillId: string;
		slug: string;
		url: string;
		oldSha: string;
		newSha: string;
	}> = [];

	for (const skill of allSkills) {
		if (skill.trustLevel === "blocked") continue;
		if (!skill.githubUrl) continue;
		if (!skill.lastCommitSha) continue;

		const parsed = parseGitHubUrl(skill.githubUrl);
		if (!parsed) continue;

		try {
			const latestSha = await getLatestCommitSha(
				parsed.owner,
				parsed.repo,
				parsed.subpath,
			);

			if (latestSha && latestSha !== skill.lastCommitSha) {
				changed.push({
					skillId: skill.id,
					slug: skill.slug,
					url: skill.githubUrl,
					oldSha: skill.lastCommitSha,
					newSha: latestSha,
				});
			}
		} catch (err) {
			console.error(
				`[commit-check] Failed to check ${skill.slug}:`,
				err instanceof Error ? err.message : err,
			);
		}
	}

	return changed;
}

/**
 * Upvote a queued scan job to increase its priority.
 */
export async function upvoteScanJob(jobId: string) {
	const db = getDb();
	await db
		.update(scanQueue)
		.set({
			priority: sql`${scanQueue.priority} + 1`,
		})
		.where(
			and(
				eq(scanQueue.id, jobId),
				eq(scanQueue.status, "pending"),
			),
		);

	// Return updated job
	const updated = await db
		.select()
		.from(scanQueue)
		.where(eq(scanQueue.id, jobId))
		.limit(1);

	return updated[0] ?? null;
}

/**
 * Get queue stats for dashboard.
 */
export async function getQueueStats() {
	const db = getDb();

	// Single aggregation query instead of loading all rows into memory
	const rows = await db
		.select({
			status: scanQueue.status,
			count: sql<number>`cast(count(*) as int)`,
		})
		.from(scanQueue)
		.groupBy(scanQueue.status);

	const byStatus: Record<string, number> = {};
	let total = 0;
	for (const row of rows) {
		byStatus[row.status] = row.count;
		total += row.count;
	}

	return {
		total,
		pending: byStatus.pending ?? 0,
		processing: byStatus.processing ?? 0,
		completed: byStatus.completed ?? 0,
		failed: byStatus.failed ?? 0,
	};
}

// ── Star a skill ──

/**
 * Increment a skill's star count by 1. Returns updated skill.
 */
export async function starSkill(skillId: string) {
	const db = getDb();
	await db
		.update(skills)
		.set({
			stars: sql`${skills.stars} + 1`,
		})
		.where(eq(skills.id, skillId));

	// Return updated skill
	const updated = await db
		.select()
		.from(skills)
		.where(eq(skills.id, skillId))
		.limit(1);

	return updated[0] ?? null;
}

// ── Users ──

/**
 * Look up a user by their Clerk ID. Returns the user or null.
 */
export async function getUserByClerkId(clerkId: string) {
	const db = getDb();
	const result = await db
		.select()
		.from(users)
		.where(eq(users.clerkId, clerkId))
		.limit(1);
	return result[0] ?? null;
}

/**
 * Create or update a user record.
 * On conflict (same clerkId), updates name/email but NOT role
 * (unless explicitly provided).
 */
export async function upsertUser(
	clerkId: string,
	email?: string,
	name?: string,
	role?: "admin" | "user",
) {
	const db = getDb();

	const existing = await getUserByClerkId(clerkId);

	if (existing) {
		// Update mutable fields — don't overwrite role unless explicitly provided
		await db
			.update(users)
			.set({
				...(email !== undefined ? { email } : {}),
				...(name !== undefined ? { name } : {}),
				...(role !== undefined ? { role } : {}),
				updatedAt: new Date(),
			})
			.where(eq(users.id, existing.id));
		return { ...existing, email: email ?? existing.email, name: name ?? existing.name };
	}

	const inserted = await db
		.insert(users)
		.values({
			clerkId,
			email,
			name,
			role: role ?? "user",
		})
		.returning();

	return inserted[0];
}

// ── Admin actions ──

/**
 * Update a skill's trust level (admin action).
 */
export async function updateSkillTrustLevel(
	skillId: string,
	newTrustLevel: "verified" | "scanned" | "unscanned" | "blocked",
) {
	const db = getDb();
	await db
		.update(skills)
		.set({ trustLevel: newTrustLevel, updatedAt: new Date() })
		.where(eq(skills.id, skillId));

	const updated = await db
		.select()
		.from(skills)
		.where(eq(skills.id, skillId))
		.limit(1);

	return updated[0] ?? null;
}

/**
 * Delete a skill and ALL related data (admin action).
 * Deletes in FK order: findings → skillCves → skillVersions → comments → securityReports → scanQueue → skill.
 */
export async function deleteSkill(skillId: string) {
	const db = getDb();

	// Get the skill first to confirm it exists and return its info
	const skill = await db.select().from(skills).where(eq(skills.id, skillId)).limit(1);
	if (!skill[0]) return null;

	// Get all version IDs for this skill (needed for findings + CVEs)
	const versions = await db
		.select({ id: skillVersions.id })
		.from(skillVersions)
		.where(eq(skillVersions.skillId, skillId));
	const versionIds = versions.map((v) => v.id);

	// Delete in FK dependency order
	if (versionIds.length > 0) {
		await db.delete(findings).where(sql`${findings.skillVersionId} IN (${sql.join(versionIds.map(id => sql`${id}`), sql`, `)})`);
		await db.delete(skillCves).where(sql`${skillCves.versionId} IN (${sql.join(versionIds.map(id => sql`${id}`), sql`, `)})`);
	}
	await db.delete(skillVersions).where(eq(skillVersions.skillId, skillId));
	await db.delete(comments).where(eq(comments.skillId, skillId));
	await db.delete(securityReports).where(eq(securityReports.skillId, skillId));
	await db.delete(scanQueue).where(eq(scanQueue.skillId, skillId));
	await db.delete(skills).where(eq(skills.id, skillId));

	return skill[0];
}

// ── Comments ──

export async function getSkillComments(
	skillId: string,
	page: number = 1,
	pageSize: number = 10,
) {
	const db = getDb();
	const offset = (page - 1) * pageSize;

	// Only count and fetch top-level comments (parentId IS NULL)
	const countResult = await db
		.select({ count: sql<number>`count(*)` })
		.from(comments)
		.where(and(eq(comments.skillId, skillId), sql`${comments.parentId} IS NULL`));

	const totalCount = Number(countResult[0]?.count ?? 0);
	const totalPages = Math.ceil(totalCount / pageSize);

	const rows = await db
		.select()
		.from(comments)
		.where(and(eq(comments.skillId, skillId), sql`${comments.parentId} IS NULL`))
		.orderBy(desc(comments.createdAt))
		.limit(pageSize)
		.offset(offset);

	return {
		comments: rows,
		pagination: {
			page,
			pageSize,
			totalCount,
			totalPages,
			hasNext: page < totalPages,
			hasPrev: page > 1,
		},
	};
}

/**
 * Get all replies for a given parent comment, ordered oldest-first.
 */
export async function getCommentReplies(parentId: string) {
	const db = getDb();
	return db
		.select()
		.from(comments)
		.where(eq(comments.parentId, parentId))
		.orderBy(comments.createdAt);
}

export async function createComment(
	skillId: string,
	userId: string,
	userName: string | null,
	body: string,
	parentId?: string,
) {
	const db = getDb();

	// If this is a reply, validate the parent
	if (parentId) {
		const parentRows = await db
			.select()
			.from(comments)
			.where(eq(comments.id, parentId))
			.limit(1);
		const parent = parentRows[0];
		if (!parent) throw new Error("Parent comment not found");
		if (parent.skillId !== skillId) throw new Error("Parent comment belongs to a different skill");
		if (parent.parentId) throw new Error("Cannot reply to a reply (only 1 level of nesting)");

		// Increment parent's reply count
		await db
			.update(comments)
			.set({ replyCount: sql`${comments.replyCount} + 1` })
			.where(eq(comments.id, parentId));
	}

	const inserted = await db
		.insert(comments)
		.values({ skillId, userId, userName, body, parentId: parentId ?? null })
		.returning();
	return inserted[0];
}

export async function deleteComment(
	commentId: string,
	userId: string,
	isAdmin: boolean,
) {
	const db = getDb();

	const rows = await db
		.select()
		.from(comments)
		.where(eq(comments.id, commentId))
		.limit(1);

	const comment = rows[0];
	if (!comment) return null;

	if (comment.userId !== userId && !isAdmin) {
		return { error: "Not authorized to delete this comment" };
	}

	// If deleting a reply, decrement parent's replyCount
	if (comment.parentId) {
		await db
			.update(comments)
			.set({ replyCount: sql`GREATEST(${comments.replyCount} - 1, 0)` })
			.where(eq(comments.id, comment.parentId));
	}

	// If deleting a top-level comment, also delete all its replies
	if (!comment.parentId) {
		await db.delete(comments).where(eq(comments.parentId, commentId));
	}

	await db.delete(comments).where(eq(comments.id, commentId));
	return { deleted: true };
}

// ── User search (for @mentions) ──

/**
 * Search users by name (case-insensitive). Returns up to `limit` matches.
 */
export async function searchUsers(query: string, limit: number = 5) {
	const db = getDb();
	return db
		.select({ clerkId: users.clerkId, name: users.name })
		.from(users)
		.where(sql`${users.name} ILIKE ${'%' + query + '%'}`)
		.limit(limit);
}
