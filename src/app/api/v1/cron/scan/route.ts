import { NextRequest, NextResponse } from "next/server";
import { getRulesInfo } from "@/lib/scanner-client";
import {
	findStaleSkills,
	enqueueScan,
	getQueueStats,
} from "@/lib/queries";
import { authenticateCron } from "@/lib/security";
import { triggerScanWorker } from "@/lib/worker-dispatch";

/**
 * Vercel Cron endpoint — detects stale skills and enqueues them.
 *
 * Architecture:
 *   - Vercel Cron (GET /api/v1/cron/scan) → detects stale, enqueues
 *   - GitHub Actions (scan-queue.yml)      → processes queue with all scanner tools
 *   - Local dev (make worker)              → processes queue locally
 *
 * This endpoint does NOT run scans itself — it only manages the queue.
 * Scanner CLI tools (gitleaks, semgrep, etc.) aren't available on Vercel.
 *
 * Security:
 *   Both GET and POST require CRON_SECRET Bearer token in production.
 *   In development (no CRON_SECRET set), requests are allowed without auth.
 */

async function detectAndEnqueueStale() {
	const rulesInfo = getRulesInfo();
	const stale = await findStaleSkills(rulesInfo.total);
	let enqueued = 0;

	for (const s of stale) {
		const result = await enqueueScan(s.skillId, s.url, "stale_rules");
		if (result.queued) enqueued++;
	}

	return {
		currentRules: rulesInfo.total,
		staleFound: stale.length,
		enqueued,
	};
}

/**
 * GET /api/v1/cron/scan — Called by Vercel Cron nightly.
 * Detects stale skills and enqueues them for the worker to process.
 */
export async function GET(request: NextRequest) {
	const authError = authenticateCron(request);
	if (authError) return authError;

	try {
		const staleResult = await detectAndEnqueueStale();
		const queueStats = await getQueueStats();

		// Trigger the GitHub Actions worker if we enqueued anything
		if (staleResult.enqueued > 0) {
			triggerScanWorker().catch(() => {});
		}

		return NextResponse.json({
			...staleResult,
			queue: queueStats,
		});
	} catch (error) {
		console.error("Cron scan error:", error);
		return NextResponse.json(
			{
				error: "Cron scan failed",
				message:
					error instanceof Error ? error.message : "Unknown error",
			},
			{ status: 500 },
		);
	}
}

/**
 * POST /api/v1/cron/scan — Manual trigger (requires same auth as GET).
 */
export async function POST(request: NextRequest) {
	const authError = authenticateCron(request);
	if (authError) return authError;

	try {
		const staleResult = await detectAndEnqueueStale();
		const queueStats = await getQueueStats();

		return NextResponse.json({
			...staleResult,
			queue: queueStats,
		});
	} catch (error) {
		console.error("Manual cron error:", error);
		return NextResponse.json(
			{
				error: "Cron failed",
				message:
					error instanceof Error ? error.message : "Unknown error",
			},
			{ status: 500 },
		);
	}
}
