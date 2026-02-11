import { NextRequest, NextResponse } from "next/server";
import { authenticateCron } from "@/lib/security";
import { getRepoTree, getLatestCommitSha } from "@/lib/github-api";
import { getDb } from "@/lib/db";
import { skills, scanQueue } from "@/lib/schema";
import { sql } from "drizzle-orm";
import { getQueueStats } from "@/lib/queries";
import { composeSlug } from "@/lib/slug-utils";
import { triggerScanWorker } from "@/lib/worker-dispatch";
import { isSkillBanned } from "@/lib/registry";

/**
 * OpenClaw Skills Discovery Cron — discovers new and updated skills
 * from the openclaw/skills monorepo on GitHub.
 *
 * Architecture:
 *   - Fetches the full git tree in a single API call
 *   - Detects skill directories by looking for SKILL.md files
 *   - Loads ALL existing slugs in one query (avoids N+1)
 *   - Loads ALL pending queue skill IDs in one query
 *   - Bulk-inserts new skills and queue entries
 *   - Triggers the GitHub Actions worker if any work is pending
 *
 * Repo structure: skills/{username}/{skill-name}/SKILL.md
 * Slug format:    {username}/{skill-name}
 *
 * Schedule: Every 2 hours (configured in vercel.json)
 */

export const maxDuration = 60; // Vercel Pro: allow up to 60s

const OPENCLAW_OWNER = "openclaw";
const OPENCLAW_REPO = "skills";
const SKILLS_PREFIX = "skills/";

/** How many skills to INSERT per batch (reduces round trips). */
const INSERT_BATCH_SIZE = 200;

interface DiscoveredSkill {
	author: string;
	name: string;
	subpath: string;
	url: string;
	slug: string;
}

/**
 * Parse the recursive git tree to find skill directories.
 * Skills live at: skills/{username}/{skill-name}/SKILL.md
 * Slug is scoped to the username: "{username}/{skill-name}"
 */
function discoverSkillsFromTree(
	tree: Array<{ path: string; type: string }>,
): DiscoveredSkill[] {
	const discovered: DiscoveredSkill[] = [];

	for (const entry of tree) {
		if (entry.type !== "blob") continue;
		if (!entry.path.endsWith("/SKILL.md")) continue;
		if (!entry.path.startsWith(SKILLS_PREFIX)) continue;

		// Parse: skills/{username}/{skill-name}/SKILL.md
		const relative = entry.path.slice(SKILLS_PREFIX.length);
		const parts = relative.split("/");
		if (parts.length !== 3) continue; // Only top-level skills (skip nested)

		const [author, skillName] = parts;
		const subpath = `skills/${author}/${skillName}`;
		const url = `https://github.com/${OPENCLAW_OWNER}/${OPENCLAW_REPO}/tree/main/${subpath}`;
		const slug = composeSlug(author, skillName);

		discovered.push({ author, name: skillName, subpath, url, slug });
	}

	return discovered;
}

async function discoverAndEnqueue() {
	const db = getDb();

	// 1. Fetch the full tree in a single API call
	const tree = await getRepoTree(OPENCLAW_OWNER, OPENCLAW_REPO, "main");
	const discovered = discoverSkillsFromTree(tree);

	// 2. Load ALL existing skill slugs in one query (avoids N+1 problem)
	const existingSkills = await db
		.select({
			id: skills.id,
			slug: skills.slug,
			lastCommitSha: skills.lastCommitSha,
			githubUrl: skills.githubUrl,
		})
		.from(skills);
	const existingBySlug = new Map(existingSkills.map((s) => [s.slug, s]));

	// 3. Load ALL pending/processing queue skill IDs to skip duplicates
	const pendingJobs = await db
		.select({ skillId: scanQueue.skillId })
		.from(scanQueue)
		.where(sql`${scanQueue.status} IN ('pending', 'processing')`);
	const pendingSkillIds = new Set(pendingJobs.map((j) => j.skillId));

	let newSkills = 0;
	let commitChanges = 0;
	let enqueued = 0;
	let skipped = 0;
	let alreadyTracked = 0;

	// Collect new skills and queue entries for batch insert
	const newSkillRows: Array<{
		slug: string;
		name: string;
		author: string;
		trustLevel: "unscanned";
		githubUrl: string;
	}> = [];

	// Skills that need queuing (after insert, we'll need their IDs)
	const slugsNeedingQueue: Set<string> = new Set();

	// Existing skills that need re-queuing due to commit change
	const existingNeedingRequeue: Array<{ skillId: string; url: string }> = [];

	for (const skill of discovered) {
		// Ban list check
		if (isSkillBanned(skill.url, skill.slug, skill.author)) {
			skipped++;
			continue;
		}

		const existing = existingBySlug.get(skill.slug);

		if (!existing) {
			// New skill — collect for batch insert
			newSkillRows.push({
				slug: skill.slug,
				name: skill.name,
				author: skill.author,
				trustLevel: "unscanned" as const,
				githubUrl: skill.url,
			});
			slugsNeedingQueue.add(skill.slug);
			newSkills++;
		} else if (existing.lastCommitSha && existing.githubUrl) {
			// Existing with SHA — will check for changes below
			alreadyTracked++;
			// Skip SHA check during discovery — it would add 7000+ API calls.
			// The nightly cron + worker stale check handles commit detection.
		} else {
			alreadyTracked++;
		}
	}

	// 4. Batch-insert new skills (in chunks to avoid payload limits)
	for (let i = 0; i < newSkillRows.length; i += INSERT_BATCH_SIZE) {
		const batch = newSkillRows.slice(i, i + INSERT_BATCH_SIZE);
		await db
			.insert(skills)
			.values(batch)
			.onConflictDoNothing({ target: skills.slug });
	}

	// 5. Fetch IDs for newly inserted skills (one query)
	if (slugsNeedingQueue.size > 0) {
		const newlyInserted = await db
			.select({ id: skills.id, slug: skills.slug })
			.from(skills)
			.where(
				sql`${skills.slug} IN (${sql.join(
					[...slugsNeedingQueue].map((s) => sql`${s}`),
					sql`,`,
				)})`,
			);

		// Batch-insert queue entries
		const queueRows = newlyInserted
			.filter((s) => !pendingSkillIds.has(s.id))
			.map((s) => {
				const skill = discovered.find((d) => d.slug === s.slug)!;
				return {
					skillId: s.id,
					url: skill.url,
					reason: "scheduled" as const,
				};
			});

		for (let i = 0; i < queueRows.length; i += INSERT_BATCH_SIZE) {
			const batch = queueRows.slice(i, i + INSERT_BATCH_SIZE);
			await db.insert(scanQueue).values(batch);
		}

		enqueued = queueRows.length;
	}

	// 6. Queue existing skills that need re-scanning (commit changes)
	for (const item of existingNeedingRequeue) {
		if (pendingSkillIds.has(item.skillId)) continue;
		await db.insert(scanQueue).values({
			skillId: item.skillId,
			url: item.url,
			reason: "version_changed",
		});
		commitChanges++;
		enqueued++;
	}

	return {
		discovered: discovered.length,
		newSkills,
		commitChanges,
		alreadyTracked,
		enqueued,
		skipped,
	};
}

/**
 * GET /api/v1/cron/discover — Called by Vercel Cron every 2 hours.
 * Discovers OpenClaw skills and enqueues new/changed ones for scanning.
 */
export async function GET(request: NextRequest) {
	const authError = authenticateCron(request);
	if (authError) return authError;

	try {
		const result = await discoverAndEnqueue();
		const queueStats = await getQueueStats();

		// Trigger worker if there's pending work
		const pendingCount =
			(queueStats.pending ?? 0) + (queueStats.processing ?? 0);
		let workerDispatched = false;
		let workerError: string | undefined;
		if (pendingCount > 0) {
			try {
				await triggerScanWorker();
				workerDispatched = true;
			} catch (err) {
				workerDispatched = false;
				workerError =
					err instanceof Error ? err.message : String(err);
				console.error("[discover] Worker dispatch failed:", workerError);
			}
		}

		return NextResponse.json({
			...result,
			queue: queueStats,
			workerDispatched,
			...(workerError ? { workerError } : {}),
		});
	} catch (error) {
		console.error("Discover cron error:", error);
		return NextResponse.json(
			{
				error: "Discovery failed",
				message:
					error instanceof Error ? error.message : "Unknown error",
			},
			{ status: 500 },
		);
	}
}

/**
 * POST /api/v1/cron/discover — Manual trigger (same auth).
 */
export async function POST(request: NextRequest) {
	return GET(request);
}
