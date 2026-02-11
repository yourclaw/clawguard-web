/**
 * ClawGuard Scan Worker — pure API client that processes the scan queue.
 *
 * The worker connects to a ClawGuard instance via HTTP API, claims pending
 * scan jobs, runs the scans locally (with all scanner CLI tools), and POSTs
 * results back. No direct database access — all state goes through the API.
 *
 * Point it at any ClawGuard instance: localhost for dev, clawguard.sh for prod.
 *
 * Usage:
 *   npx tsx src/scripts/scan-worker.ts
 *
 * Environment:
 *   CLAWGUARD_URL      — ClawGuard instance URL (default: http://localhost:3000)
 *   WORKER_API_KEY     — API key for authenticating with the instance
 *   SCAN_INTERVAL_MS   — polling interval in ms (default: 30000 = 30s)
 *   SCAN_BATCH_SIZE    — how many scans to run in parallel (default: 10)
 *   SCAN_SINGLE_CYCLE  — run one cycle and exit (default: false, set "true" for CI)
 *
 * Examples:
 *   # Local dev — worker talks to localhost:3000
 *   make worker
 *
 *   # Production — worker talks to clawguard.sh
 *   CLAWGUARD_URL=https://clawguard.sh \
 *   WORKER_API_KEY=xxx \
 *   SCAN_SINGLE_CYCLE=true \
 *   npx tsx src/scripts/scan-worker.ts
 *
 *   # Docker — same env vars, any target
 *   docker run -e CLAWGUARD_URL=https://clawguard.sh \
 *              -e WORKER_API_KEY=xxx \
 *              clawguard-worker
 */

import { resolve, join } from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// Load .env.local for local development
const envPath = resolve(__dirname, "../../.env.local");
if (existsSync(envPath)) {
	const envContent = readFileSync(envPath, "utf-8");
	for (const line of envContent.split("\n")) {
		const trimmed = line.trim();
		if (trimmed && !trimmed.startsWith("#")) {
			const eqIndex = trimmed.indexOf("=");
			if (eqIndex > 0) {
				const key = trimmed.slice(0, eqIndex).trim();
				const value = trimmed.slice(eqIndex + 1).trim();
				if (!process.env[key]) {
					process.env[key] = value;
				}
			}
		}
	}
}

// Scanner libs — these run locally on the worker
import {
	scanGitHubRepo,
	scanClawHubSkill,
	parseClawHubUrl,
	getRulesInfo,
} from "../lib/scanner-client";
import { composeSlug } from "../lib/slug-utils";
import { getLatestCommitSha } from "../lib/github-api";

// ── Config ──

const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const CYAN = "\x1b[36m";
const YELLOW = "\x1b[33m";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";
const RESET = "\x1b[0m";

const CLAWGUARD_URL = (
	process.env.CLAWGUARD_URL ?? "http://localhost:3000"
).replace(/\/$/, "");
const WORKER_API_KEY = process.env.WORKER_API_KEY;
const SCAN_INTERVAL_MS = Number(
	process.env.SCAN_INTERVAL_MS ?? 30_000,
);
const BATCH_SIZE = Number(process.env.SCAN_BATCH_SIZE ?? 25);
const SINGLE_CYCLE = process.env.SCAN_SINGLE_CYCLE === "true";

// ── API Client ──

function apiHeaders(): Record<string, string> {
	const headers: Record<string, string> = {
		"Content-Type": "application/json",
	};
	if (WORKER_API_KEY) {
		headers["Authorization"] = `Bearer ${WORKER_API_KEY}`;
	}
	return headers;
}

/**
 * Call the ClawGuard worker API. All worker actions go through
 * POST /api/v1/worker with an `action` field.
 */
async function workerApi<T = unknown>(
	body: Record<string, unknown>,
): Promise<T> {
	const jsonBody = JSON.stringify(body);
	const bodySize = Buffer.byteLength(jsonBody);
	const action = body.action ?? "unknown";

	if (bodySize > 100_000) {
		console.log(
			`  ${DIM}[api] ${action}: sending ${(bodySize / 1024).toFixed(0)} KB${RESET}`,
		);
	}

	const res = await fetch(`${CLAWGUARD_URL}/api/v1/worker`, {
		method: "POST",
		headers: apiHeaders(),
		body: jsonBody,
		signal: AbortSignal.timeout(60_000),
	});

	if (!res.ok) {
		const text = await res.text().catch(() => "");
		const contentType = res.headers.get("content-type") ?? "unknown";
		throw new Error(
			`API ${res.status} [${contentType}]: ${text.slice(0, 500) || "(empty body)"}`,
		);
	}

	return res.json() as Promise<T>;
}

// ── API Actions ──

interface PingResponse {
	ok: boolean;
	rulesCount: number;
	timestamp: string;
}

interface ClaimResponse {
	jobs: Array<{
		id: string;
		skillId: string;
		url: string;
		reason: string;
		attempts: number;
	}>;
}

interface CompleteResponse {
	ok: boolean;
	skillId: string;
	versionId: string;
}

interface StaleResponse {
	currentRules: number;
	staleFound: number;
	enqueued: number;
}

async function ping(): Promise<PingResponse> {
	return workerApi<PingResponse>({ action: "ping" });
}

async function claimJobs(batchSize: number): Promise<ClaimResponse["jobs"]> {
	const res = await workerApi<ClaimResponse>({
		action: "claim",
		batchSize,
	});
	return res.jobs;
}

async function reportComplete(
	jobId: string,
	scanReport: unknown,
	githubUrl?: string,
	clawhubUrl?: string,
	commitSha?: string,
): Promise<CompleteResponse> {
	return workerApi<CompleteResponse>({
		action: "complete",
		jobId,
		scanReport,
		githubUrl,
		clawhubUrl,
		commitSha,
	});
}

async function reportFail(
	jobId: string,
	error: string,
): Promise<void> {
	await workerApi({ action: "fail", jobId, error });
}

async function detectStale(): Promise<StaleResponse> {
	return workerApi<StaleResponse>({ action: "stale" });
}

interface RecoverResponse {
	recovered: number;
}

async function recoverStuck(): Promise<number> {
	const res = await workerApi<RecoverResponse>({ action: "recover" });
	return res.recovered;
}

// ── Scan Processing ──

async function detectAndEnqueueStale(): Promise<number> {
	const result = await detectStale();

	if (result.staleFound === 0) {
		console.log(
			`  ${DIM}No stale skills found (${result.currentRules} rules current)${RESET}`,
		);
		return 0;
	}

	console.log(
		`  ${YELLOW}Found ${result.staleFound} stale skill(s)${RESET} → ${result.enqueued} enqueued`,
	);

	return result.enqueued;
}

/**
 * Derive a short human-readable label from a scan URL.
 * e.g. "github.com/owner/repo" or "clawhub:owner/skill"
 */
function jobLabel(url: string): string {
	const clawhub = parseClawHubUrl(url);
	if (clawhub) return `clawhub:${clawhub.owner}/${clawhub.slug}`;
	return url.replace("https://", "").replace(/\/$/, "");
}

async function processJob(job: {
	id: string;
	skillId: string;
	url: string;
	reason: string;
}): Promise<{ success: boolean; slug?: string; error?: string }> {
	const label = jobLabel(job.url);
	const t0 = Date.now();

	try {
		const clawHubParsed = parseClawHubUrl(job.url);
		const isGitHub = job.url.startsWith("https://github.com/");

		let scanReport;
		let clawHubUrl: string | undefined;
		let commitSha: string | undefined;

		if (clawHubParsed) {
			console.log(`    ${DIM}⟳ [${label}] scanning clawhub skill...${RESET}`);
			const { report, meta } = await scanClawHubSkill(
				clawHubParsed.slug,
			);
			scanReport = report;
			clawHubUrl = job.url;

			const author =
				meta.owner.handle || scanReport.skill.author || clawHubParsed.owner;
			scanReport.skill.name =
				meta.displayName || scanReport.skill.name;
			scanReport.skill.slug = composeSlug(author, clawHubParsed.slug);
			scanReport.skill.description =
				meta.summary || scanReport.skill.description;
			scanReport.skill.author = author;
		} else if (isGitHub) {
			console.log(`    ${DIM}⟳ [${label}] cloning & scanning...${RESET}`);
			scanReport = await scanGitHubRepo(job.url);

			// Compose author-scoped slug from GitHub URL (supports subpaths)
			const ghMatch = job.url.match(
				/^https:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)(?:\/tree\/[a-zA-Z0-9_.-]+\/(.+?))?$/,
			);
			const owner = ghMatch?.[1] ?? "unknown";
			const repo = ghMatch?.[2] ?? "unknown";
			const subpath = ghMatch?.[3];

			if (subpath) {
				const skillDir = subpath.split("/").filter(Boolean).pop() ?? repo;
				scanReport.skill.slug = composeSlug(owner, skillDir);
				scanReport.skill.name = scanReport.skill.name || skillDir;
			} else {
				scanReport.skill.slug = composeSlug(owner, repo);
			}
			if (!scanReport.skill.author) {
				scanReport.skill.author = owner;
			}

			// Extract commit SHA for change detection tracking
			try {
				const sha = await getLatestCommitSha(owner, repo, subpath);
				if (sha) commitSha = sha;
			} catch {
				// Non-fatal — continue without SHA
			}
		} else {
			throw new Error(`Unsupported URL: ${job.url}`);
		}

		const findings = scanReport.findings?.length ?? 0;
		const status = scanReport.status;
		console.log(`    ${DIM}⟳ [${label}] reporting results (${status}, ${findings} findings)...${RESET}`);

		// POST results back to the ClawGuard instance
		await reportComplete(
			job.id,
			scanReport,
			isGitHub ? job.url : undefined,
			clawHubUrl,
			commitSha,
		);

		const totalElapsed = ((Date.now() - t0) / 1000).toFixed(1);
		console.log(`    ${GREEN}✓${RESET} [${label}] ${status} — ${findings} findings — ${totalElapsed}s`);
		return { success: true, slug: scanReport.skill.slug };
	} catch (error) {
		const msg = error instanceof Error ? error.message : String(error);
		const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
		console.log(`    ${RED}✗${RESET} [${label}] failed after ${elapsed}s — ${msg}`);
		await reportFail(job.id, msg).catch(() => {});
		return { success: false, error: msg };
	}
}

/**
 * Process a single batch of jobs. Returns counts.
 */
async function processBatch(
	jobs: Array<{ id: string; skillId: string; url: string; reason: string }>,
): Promise<{ succeeded: number; failed: number }> {
	const results = await Promise.allSettled(
		jobs.map((job) => processJob(job)),
	);

	let succeeded = 0;
	let failed = 0;

	for (const r of results) {
		if (r.status === "fulfilled" && r.value.success) {
			succeeded++;
		} else {
			failed++;
		}
	}

	return { succeeded, failed };
}

/**
 * Run a full scan cycle — drains the queue by claiming batches
 * until no more pending jobs remain.
 */
async function runCycle() {
	const now = new Date().toLocaleTimeString();
	console.log(`\n${BOLD}${CYAN}── Scan cycle @ ${now} ──${RESET}`);

	// 1. Recover any jobs stuck in "processing" from a previous crashed cycle
	try {
		const recovered = await recoverStuck();
		if (recovered > 0) {
			console.log(`  ${YELLOW}Recovered ${recovered} stuck job(s)${RESET} (reset to pending)`);
		}
	} catch (err) {
		console.error(`  ${DIM}Recovery check failed (non-fatal):${RESET}`, err instanceof Error ? err.message : err);
	}

	// 2. Detect stale skills and enqueue them (via API)
	await detectAndEnqueueStale();

	// 3. Drain the queue — keep claiming batches until empty
	let totalSucceeded = 0;
	let totalFailed = 0;
	let batchNum = 0;

	while (true) {
		const jobs = await claimJobs(BATCH_SIZE);

		if (jobs.length === 0) {
			if (batchNum === 0) {
				console.log(`  ${DIM}Queue empty — nothing to process${RESET}`);
			}
			break;
		}

		batchNum++;
		console.log(
			`  ${BOLD}Batch ${batchNum}: processing ${jobs.length} job(s) in parallel...${RESET}`,
		);

		const { succeeded, failed } = await processBatch(jobs);
		totalSucceeded += succeeded;
		totalFailed += failed;

		console.log(
			`  ${DIM}Batch ${batchNum} done: ${succeeded} completed${failed > 0 ? `, ${failed} failed` : ""}${RESET}`,
		);

		// If we got fewer jobs than requested, the queue is drained
		if (jobs.length < BATCH_SIZE) break;
	}

	if (batchNum > 0) {
		console.log(
			`  ${BOLD}Cycle complete:${RESET} ${GREEN}${totalSucceeded} completed${RESET}${totalFailed > 0 ? `, ${RED}${totalFailed} failed${RESET}` : ""} across ${batchNum} batch(es)`,
		);
	}
}

// ── Version detection ──

function cliVersion(cmd: string, args: string[]): string {
	try {
		return execFileSync(cmd, args, { timeout: 5_000, stdio: ["pipe", "pipe", "pipe"] })
			.toString()
			.trim()
			.split("\n")[0];
	} catch {
		return "not installed";
	}
}

function pkgVersion(pkgName: string): string {
	try {
		const pkgPath = join(__dirname, "../../node_modules", pkgName, "package.json");
		const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
		return pkg.version ?? "unknown";
	} catch {
		return "not found";
	}
}

function getToolVersions(): Array<{ name: string; version: string }> {
	return [
		{ name: "@yourclaw/clawguard-scanner", version: pkgVersion("@yourclaw/clawguard-scanner") },
		{ name: "@yourclaw/clawguard-rules", version: pkgVersion("@yourclaw/clawguard-rules") },
		{ name: "semgrep", version: cliVersion("semgrep", ["--version"]) },
		{ name: "gitleaks", version: cliVersion("gitleaks", ["version"]) },
		{ name: "mcp-scan", version: cliVersion("mcp-scan", ["--version"]) },
		{ name: "npm", version: cliVersion("npm", ["--version"]) },
		{ name: "node", version: process.version },
	];
}

// ── Main ──

async function main() {
	console.log("");
	console.log(`${BOLD}${CYAN}═══ ClawGuard Scan Worker ═══${RESET}`);
	console.log(`  Instance:   ${CLAWGUARD_URL}`);
	console.log(`  Auth:       ${WORKER_API_KEY ? "Bearer ***" + WORKER_API_KEY.slice(-4) : "none (dev mode)"}`);
	console.log(`  Interval:   ${SCAN_INTERVAL_MS / 1000}s`);
	console.log(`  Batch size: ${BATCH_SIZE} parallel scans`);
	console.log(`  Mode:       ${SINGLE_CYCLE ? "single cycle (CI)" : "continuous"}`);
	console.log(`  Rules:      ${getRulesInfo().total} patterns loaded`);
	console.log("");

	// Tool versions
	console.log(`${BOLD}  Tool versions:${RESET}`);
	for (const tool of getToolVersions()) {
		const ok = tool.version !== "not installed" && tool.version !== "not found";
		const icon = ok ? `${GREEN}✓${RESET}` : `${RED}✗${RESET}`;
		console.log(`  ${icon} ${tool.name.padEnd(30)} ${DIM}${tool.version}${RESET}`);
	}
	console.log("");

	// Verify connectivity to the ClawGuard instance
	try {
		const health = await ping();
		console.log(
			`  ${GREEN}✓${RESET} Connected to ${CLAWGUARD_URL} (${health.rulesCount} rules on server)`,
		);
	} catch (error) {
		const msg = error instanceof Error ? error.message : String(error);
		console.error(
			`  ${RED}✗${RESET} Cannot reach ${CLAWGUARD_URL}: ${msg}`,
		);
		console.error(
			`  ${DIM}Set CLAWGUARD_URL to the correct instance URL.${RESET}`,
		);
		process.exit(1);
	}

	console.log("");

	// Initial cycle
	await runCycle();

	if (SINGLE_CYCLE) {
		console.log(`\n${DIM}Single cycle mode — exiting.${RESET}`);
		process.exit(0);
	}

	// Recurring cycles (local dev / persistent Docker mode)
	setInterval(async () => {
		try {
			await runCycle();
		} catch (error) {
			console.error(
				`${RED}Cycle error:${RESET}`,
				error instanceof Error ? error.message : error,
			);
		}
	}, SCAN_INTERVAL_MS);

	console.log(
		`\n${DIM}Worker running. Next cycle in ${SCAN_INTERVAL_MS / 1000}s. Press Ctrl+C to stop.${RESET}`,
	);
}

main().catch((err) => {
	console.error(`${RED}Worker crashed:${RESET}`, err);
	process.exit(1);
});
