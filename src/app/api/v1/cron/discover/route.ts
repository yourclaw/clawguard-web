import { NextRequest, NextResponse } from "next/server";
import { authenticateCron } from "@/lib/security";
import { getRepoTree, getLatestCommitSha } from "@/lib/github-api";
import {
	getSkillBySlug,
	ensureSkillAndEnqueue,
	enqueueScan,
	getQueueStats,
} from "@/lib/queries";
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
 *   - New skills → creates placeholder + enqueues for scanning
 *   - Existing skills with changed commits → enqueues for re-scanning
 *   - Triggers the GitHub Actions worker if any work is pending
 *
 * Repo structure: skills/{username}/{skill-name}/SKILL.md
 * Slug format:    {username}/{skill-name}
 *
 * Schedule: Every 2 hours (configured in vercel.json)
 */

const OPENCLAW_OWNER = "openclaw";
const OPENCLAW_REPO = "skills";
const SKILLS_PREFIX = "skills/";

/** Max new skills to enqueue per cycle (0 = unlimited). */
const MAX_NEW_PER_CYCLE = 0;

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
	// 1. Fetch the full tree in a single API call
	const tree = await getRepoTree(OPENCLAW_OWNER, OPENCLAW_REPO, "main");
	const discovered = discoverSkillsFromTree(tree);

	let newSkills = 0;
	let commitChanges = 0;
	let enqueued = 0;
	let skipped = 0;
	let alreadyTracked = 0;

	for (const skill of discovered) {
		// Ban list check
		if (isSkillBanned(skill.url, skill.slug, skill.author)) {
			skipped++;
			continue;
		}

		// Check if skill already exists in DB
		const existing = await getSkillBySlug(skill.slug);

		if (!existing) {
			// Throttle new skill imports if limit is set
			if (MAX_NEW_PER_CYCLE > 0 && newSkills >= MAX_NEW_PER_CYCLE) {
				skipped++;
				continue;
			}

			// New skill — create placeholder and enqueue
			const result = await ensureSkillAndEnqueue(
				skill.url,
				skill.slug,
				skill.name,
				skill.author,
				"github",
				undefined, // createdBy — automated discovery
				"scheduled",
			);
			if (result.queued) {
				newSkills++;
				enqueued++;
			}
		} else if (existing.lastCommitSha && existing.githubUrl) {
			// Existing skill with stored SHA — check for source changes
			alreadyTracked++;
			try {
				const latestSha = await getLatestCommitSha(
					OPENCLAW_OWNER,
					OPENCLAW_REPO,
					skill.subpath,
				);

				if (latestSha && latestSha !== existing.lastCommitSha) {
					const result = await enqueueScan(
						existing.id,
						skill.url,
						"version_changed",
					);
					if (result.queued) {
						commitChanges++;
						enqueued++;
					}
				}
			} catch (err) {
				console.error(
					`[discover] SHA check failed for ${skill.slug}:`,
					err instanceof Error ? err.message : err,
				);
			}
		} else {
			alreadyTracked++;
			// Skills without lastCommitSha haven't been scanned yet —
			// they'll be picked up by findStaleSkills() in the nightly cron.
		}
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
		if (pendingCount > 0) {
			try {
				await triggerScanWorker();
				workerDispatched = true;
			} catch {
				workerDispatched = false;
			}
		}

		return NextResponse.json({
			...result,
			queue: queueStats,
			workerDispatched,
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
