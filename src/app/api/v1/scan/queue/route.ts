import { NextRequest, NextResponse } from "next/server";
import { parseClawHubUrl, fetchClawHubSkillMeta } from "@/lib/scanner-client";
import { ensureSkillAndEnqueue } from "@/lib/queries";
import { rateLimit, getClientIp, validateScanUrl } from "@/lib/security";
import { composeSlug } from "@/lib/slug-utils";
import { requireAuth } from "@/lib/auth";
import { isSkillBanned } from "@/lib/registry";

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
			// GitHub: https://github.com/{owner}/{repo}
			source = "github";
			const parts = new URL(url).pathname.split("/").filter(Boolean);
			const owner = parts[0];
			const repo = parts[1];
			slug = composeSlug(owner, repo);
			name = repo;
			author = owner;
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
