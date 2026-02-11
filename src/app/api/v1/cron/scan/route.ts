import { NextRequest, NextResponse } from "next/server";
import { getRulesInfo } from "@/lib/scanner-client";
import {
	findStaleSkills,
	findSkillsWithChangedCommits,
	enqueueScan,
	getQueueStats,
} from "@/lib/queries";
import { authenticateCron } from "@/lib/security";
import { triggerScanWorker } from "@/lib/worker-dispatch";

export const maxDuration = 60; // Vercel Pro: allow up to 60s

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

	// Also check for commit SHA changes on GitHub-hosted skills
	let commitChangesFound = 0;
	try {
		const changed = await findSkillsWithChangedCommits();
		for (const s of changed) {
			const result = await enqueueScan(s.skillId, s.url, "version_changed");
			if (result.queued) {
				enqueued++;
				commitChangesFound++;
			}
		}
	} catch (err) {
		// Non-fatal — stale-rules detection still succeeded
		console.error("[cron/scan] Commit SHA check failed:", err);
	}

	return {
		currentRules: rulesInfo.total,
		staleFound: stale.length,
		commitChangesFound,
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

		// Trigger the GitHub Actions worker if there's any pending work:
		// - Newly enqueued stale skills, OR
		// - Pre-existing pending jobs from manual submissions
		const pendingCount = (queueStats.pending ?? 0) + (queueStats.processing ?? 0);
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
			...staleResult,
			queue: queueStats,
			workerDispatched,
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

		// Same dispatch logic as GET — trigger worker if anything is pending
		const pendingCount = (queueStats.pending ?? 0) + (queueStats.processing ?? 0);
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
			...staleResult,
			queue: queueStats,
			workerDispatched,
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
