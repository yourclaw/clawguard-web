import { NextRequest, NextResponse } from "next/server";
import { authenticateWorker } from "@/lib/security";
import { getRulesInfo } from "@/lib/scanner-client";
import {
	claimScanBatch,
	completeScanJob,
	failScanJob,
	findStaleSkills,
	findSkillsWithChangedCommits,
	enqueueScan,
	upsertSkillWithScanResults,
	getQueueJob,
} from "@/lib/queries";
import type { ScanReport } from "@yourclaw/clawguard-scanner";

/**
 * Worker API — authenticated endpoints for the scan worker process.
 *
 * The worker runs as a separate process (GitHub Actions, Docker, or local)
 * and communicates with the ClawGuard instance exclusively via these endpoints.
 * No direct database access from the worker.
 *
 * All endpoints require WORKER_API_KEY Bearer token (or no auth in dev mode).
 *
 * POST /api/v1/worker
 *   Actions (via `action` field in body):
 *     - "claim"    — claim a batch of pending scan jobs
 *     - "complete" — report scan results for a job
 *     - "fail"     — report a job failure
 *     - "stale"    — detect stale skills and enqueue them
 *     - "ping"     — health check / connectivity test
 */
export async function POST(request: NextRequest) {
	console.log("[worker API] incoming request");

	const authError = authenticateWorker(request);
	if (authError) return authError;

	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch (parseError) {
		const msg =
			parseError instanceof Error ? parseError.message : String(parseError);
		console.error("[worker API] JSON parse failed:", msg);
		return NextResponse.json(
			{ error: `Invalid JSON body: ${msg}` },
			{ status: 400 },
		);
	}

	try {
		const { action } = body;

		switch (action) {
			case "ping":
				return handlePing();

			case "claim":
				return handleClaim(body);

			case "complete":
				return handleComplete(body);

			case "fail":
				return handleFail(body);

			case "stale":
				return handleStale();

			default:
				return NextResponse.json(
					{ error: `Unknown action: ${action}` },
					{ status: 400 },
				);
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const stack = error instanceof Error ? error.stack : undefined;
		console.error("Worker API error:", message);
		if (stack) console.error(stack);
		return NextResponse.json(
			{ error: message || "Internal error" },
			{ status: 500 },
		);
	}
}

// ── ping ──

function handlePing() {
	const rulesInfo = getRulesInfo();
	return NextResponse.json({
		ok: true,
		rulesCount: rulesInfo.total,
		timestamp: new Date().toISOString(),
	});
}

// ── claim ──

async function handleClaim(body: { batchSize?: number }) {
	const batchSize = Math.min(Math.max(body.batchSize ?? 10, 1), 200);

	const jobs = await claimScanBatch(batchSize);

	return NextResponse.json({
		jobs: jobs.map((j) => ({
			id: j.id,
			skillId: j.skillId,
			url: j.url,
			reason: j.reason,
			attempts: j.attempts,
		})),
	});
}

// ── complete ──

async function handleComplete(body: {
	jobId?: string;
	scanReport?: ScanReport;
	githubUrl?: string;
	clawhubUrl?: string;
	commitSha?: string;
}) {
	const { jobId, scanReport, githubUrl, clawhubUrl, commitSha } = body;

	if (!jobId || typeof jobId !== "string") {
		return NextResponse.json(
			{ error: "Missing jobId" },
			{ status: 400 },
		);
	}

	if (!scanReport || typeof scanReport !== "object") {
		return NextResponse.json(
			{ error: "Missing scanReport" },
			{ status: 400 },
		);
	}

	// Stamp rules count for staleness detection
	const rulesInfo = getRulesInfo();
	(scanReport as unknown as Record<string, unknown>).rulesChecked =
		rulesInfo.total;

	// Look up the queue job to get the skillId — this ensures we update the
	// placeholder skill created by ensureSkillAndEnqueue rather than creating
	// a duplicate if the scanner produces a different slug.
	let queueJob;
	try {
		queueJob = await getQueueJob(jobId);
	} catch (err) {
		console.error(`[worker/complete] getQueueJob(${jobId}) failed:`, err);
		throw err;
	}
	const existingSkillId = queueJob?.skillId;

	// Store scan results in the database
	let skillId: string;
	let versionId: string;
	try {
		const result = await upsertSkillWithScanResults(
			scanReport as ScanReport,
			githubUrl,
			clawhubUrl,
			existingSkillId,
			commitSha,
		);
		skillId = result.skillId;
		versionId = result.versionId;
	} catch (err) {
		console.error(`[worker/complete] upsertSkillWithScanResults failed:`, err);
		throw err;
	}

	// Mark queue job as completed
	try {
		await completeScanJob(jobId);
	} catch (err) {
		console.error(`[worker/complete] completeScanJob(${jobId}) failed:`, err);
		throw err;
	}

	return NextResponse.json({
		ok: true,
		skillId,
		versionId,
	});
}

// ── fail ──

async function handleFail(body: {
	jobId?: string;
	error?: string;
}) {
	const { jobId, error: errorMsg } = body;

	if (!jobId || typeof jobId !== "string") {
		return NextResponse.json(
			{ error: "Missing jobId" },
			{ status: 400 },
		);
	}

	await failScanJob(jobId, errorMsg ?? "Unknown error");

	return NextResponse.json({ ok: true });
}

// ── stale ──

async function handleStale() {
	const rulesInfo = getRulesInfo();
	const stale = await findStaleSkills(rulesInfo.total);
	let enqueued = 0;

	for (const s of stale) {
		const result = await enqueueScan(s.skillId, s.url, "stale_rules");
		if (result.queued) enqueued++;
	}

	// Also check for commit SHA changes on GitHub skills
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
		console.error("[worker/stale] Commit SHA check failed:", err);
	}

	return NextResponse.json({
		currentRules: rulesInfo.total,
		staleFound: stale.length,
		commitChangesFound,
		enqueued,
	});
}
