import { NextRequest, NextResponse } from "next/server";
import { parseClawHubUrl, fetchClawHubSkillMeta } from "@/lib/scanner-client";
import { ensureSkillAndEnqueue } from "@/lib/queries";
import { rateLimit, getClientIp, validateScanUrl, parseGitHubUrl } from "@/lib/security";
import { composeSlug } from "@/lib/slug-utils";
import { requireAuth } from "@/lib/auth";
import { isSkillBanned } from "@/lib/registry";

/**
 * Trigger the GitHub Actions scan worker via workflow_dispatch.
 * Fire-and-forget — if it fails the job stays in the queue and
 * gets picked up by the nightly cron as a fallback.
 */
async function triggerScanWorker(): Promise<void> {
	const token = process.env.GH_PAT;
	const repo = process.env.GITHUB_WORKER_REPO ?? "yourclaw/clawguard-web";
	const workflow = process.env.GITHUB_WORKER_WORKFLOW ?? "scan-queue.yml";

	if (!token) return; // Not configured — rely on nightly cron

	const res = await fetch(
		`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
		{
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: "application/vnd.github+json",
				"X-GitHub-Api-Version": "2022-11-28",
			},
			body: JSON.stringify({ ref: "main" }),
			signal: AbortSignal.timeout(10_000),
		},
	);

	if (!res.ok) {
		const text = await res.text().catch(() => "");
		console.error(`workflow_dispatch failed (${res.status}): ${text}`);
	}
}

/**
 * POST /api/v1/scan/queue — Queue a skill for scanning.
 *
 * Accepts a ClawHub or GitHub URL, creates a placeholder skill if it
 * doesn't exist yet, enqueues a scan job, and returns the slug so the
 * client can redirect to the skill detail page.
 *
 * Body: { url: string }
 * Returns: { slug, queued, queueId }
 *
 * Rate limited: 10 per minute per IP.
 */
export async function POST(request: NextRequest) {
	try {
		// Auth check
		const authResult = await requireAuth();
		if ("error" in authResult) {
			return NextResponse.json({ error: authResult.error }, { status: 401 });
		}
		const { userId } = authResult;

		// Rate limit
		const ip = getClientIp(request);
		const rateLimited = rateLimit(`scan-queue:${ip}`, 10, 60_000);
		if (rateLimited) return rateLimited;

		const body = await request.json();
		const rawUrl: string | undefined = body.url;

		// Validate and sanitize URL
		const url = validateScanUrl(rawUrl);
		if (!url) {
			return NextResponse.json(
				{
					error:
						"Invalid URL. Provide a GitHub URL (https://github.com/owner/repo) or ClawHub URL (https://clawhub.ai/owner/slug).",
				},
				{ status: 400 },
			);
		}

		// ── Determine source and derive metadata ──

		const clawHubParsed = parseClawHubUrl(url);

		let slug: string;
		let name: string;
		let author: string | null = null;
		let source: "github" | "clawhub";

		if (clawHubParsed) {
			source = "clawhub";
			name = clawHubParsed.slug; // Default; try to enrich from API
			author = clawHubParsed.owner;

			try {
				const meta = await fetchClawHubSkillMeta(clawHubParsed.slug);
				name = meta.displayName || clawHubParsed.slug;
				author = meta.owner.handle || clawHubParsed.owner;
			} catch {
				// ClawHub API unavailable — use URL-derived defaults
			}

			slug = composeSlug(author, clawHubParsed.slug);
		} else {
			// GitHub: https://github.com/{owner}/{repo} or .../tree/{branch}/{path}
			source = "github";
			const ghParsed = parseGitHubUrl(url);
			if (!ghParsed) {
				return NextResponse.json(
					{ error: "Could not parse GitHub URL." },
					{ status: 400 },
				);
			}
			author = ghParsed.owner;
			if (ghParsed.subpath) {
				// Subpath: use the last directory as skill name
				const skillDir = ghParsed.subpath.split("/").filter(Boolean).pop() ?? ghParsed.repo;
				name = skillDir;
				slug = composeSlug(author, skillDir);
			} else {
				name = ghParsed.repo;
				slug = composeSlug(author, ghParsed.repo);
			}
		}

		// ── Ban list check ──

		if (isSkillBanned(url, slug, author)) {
			return NextResponse.json(
				{ error: "This skill has been banned from the registry." },
				{ status: 403 },
			);
		}

		// ── Enqueue ──

		const result = await ensureSkillAndEnqueue(url, slug, name, author, source, userId);

		// ── Trigger worker (fire-and-forget) ──
		// Dispatch the GitHub Actions scan worker so the job gets picked up
		// in ~30s instead of waiting for the nightly cron.
		if (result.queued) {
			triggerScanWorker().catch(() => {});
		}

		return NextResponse.json({
			slug: result.slug,
			queued: result.queued,
			queueId: result.queueId,
		});
	} catch (error) {
		console.error("Scan queue endpoint error:", error);

		const message =
			error instanceof Error ? error.message : "Unknown error";

		return NextResponse.json(
			{
				error: "Failed to queue scan",
				message,
			},
			{ status: 500 },
		);
	}
}
