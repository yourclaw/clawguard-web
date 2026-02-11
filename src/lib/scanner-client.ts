import { scanSkill } from "@yourclaw/clawguard-scanner";
import type { ScanReport, ScanOptions } from "@yourclaw/clawguard-scanner";
import { getPatternCount } from "@yourclaw/clawguard-rules";
import { execSync } from "node:child_process";
import {
	mkdtempSync,
	rmSync,
	writeFileSync,
	mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

/**
 * Get info about the loaded rule patterns for scan transparency.
 */
export function getRulesInfo(): {
	total: number;
	byCategory: Record<string, number>;
} {
	return getPatternCount();
}

// ── ClawHub helpers ──

const CLAWHUB_API = "https://clawhub.ai/api/v1";

export interface ClawHubSkillMeta {
	slug: string;
	displayName: string;
	summary: string;
	owner: { handle: string; displayName: string };
	latestVersion: string;
}

/**
 * Parse a ClawHub URL into { slug }.
 * Accepts: https://clawhub.ai/owner/slug  or  https://clawhub.ai/owner/slug/...
 */
export function parseClawHubUrl(url: string): { owner: string; slug: string } | null {
	try {
		const u = new URL(url);
		if (u.hostname !== "clawhub.ai") return null;
		const parts = u.pathname.split("/").filter(Boolean);
		if (parts.length < 2) return null;
		return { owner: parts[0], slug: parts[1] };
	} catch {
		return null;
	}
}

/**
 * Fetch skill metadata from ClawHub's public API.
 */
export async function fetchClawHubSkillMeta(
	slug: string,
): Promise<ClawHubSkillMeta> {
	const res = await fetch(`${CLAWHUB_API}/skills/${slug}`);
	if (!res.ok) {
		throw new Error(
			`ClawHub API error: ${res.status} — skill "${slug}" not found`,
		);
	}
	const data = await res.json();
	return {
		slug: data.skill.slug,
		displayName: data.skill.displayName,
		summary: data.skill.summary,
		owner: {
			handle: data.owner.handle,
			displayName: data.owner.displayName,
		},
		latestVersion: data.latestVersion.version,
	};
}

/**
 * Download a ClawHub skill as a zip, extract it, scan it, clean up.
 */
export async function scanClawHubSkill(
	slug: string,
	version?: string,
	options?: ScanOptions,
): Promise<{ report: ScanReport; meta: ClawHubSkillMeta }> {
	// 1. Fetch metadata to get latest version (if not specified)
	const meta = await fetchClawHubSkillMeta(slug);
	const ver = version ?? meta.latestVersion;

	const tempDir = mkdtempSync(join(tmpdir(), "clawguard-clawhub-"));

	try {
		// 2. Download the zip
		const downloadUrl = `${CLAWHUB_API}/download?slug=${slug}&version=${ver}`;
		const res = await fetch(downloadUrl);
		if (!res.ok) {
			throw new Error(
				`ClawHub download failed: ${res.status} for ${slug}@${ver}`,
			);
		}

		const zipPath = join(tempDir, `${slug}.zip`);
		const buffer = Buffer.from(await res.arrayBuffer());
		writeFileSync(zipPath, buffer);

		// 3. Extract the zip
		const extractDir = join(tempDir, "skill");
		mkdirSync(extractDir, { recursive: true });
		execSync(`unzip -q "${zipPath}" -d "${extractDir}"`, {
			timeout: 15_000,
			stdio: "pipe",
		});

		// 4. Scan the extracted skill
		const report = await scanSkill(extractDir, {
			builtinOnly: false,
			skipAI: true,
			...options,
		});

		return { report, meta };
	} finally {
		try {
			rmSync(tempDir, { recursive: true, force: true });
		} catch {
			// Ignore cleanup errors
		}
	}
}

// ── GitHub scanning ──

/**
 * Clone a GitHub repo (or subdirectory), scan it, clean up.
 *
 * Accepts:
 *   - https://github.com/owner/repo
 *   - https://github.com/owner/repo/tree/main/path/to/skill
 */
export async function scanGitHubRepo(
	githubUrl: string,
	options?: ScanOptions,
): Promise<ScanReport> {
	const tempDir = mkdtempSync(join(tmpdir(), "clawguard-scan-"));

	try {
		// Parse owner/repo, optional branch, and optional subpath from the URL
		const urlMatch = githubUrl.match(
			/^https:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)(?:\/tree\/([a-zA-Z0-9_.-]+)\/(.+?))?$/,
		);
		if (!urlMatch) throw new Error(`Invalid GitHub URL: ${githubUrl}`);

		const owner = urlMatch[1];
		const repo = urlMatch[2];
		const branch = urlMatch[3]; // e.g. "main"
		const subpath = urlMatch[4];
		const cloneUrl = `https://github.com/${owner}/${repo}`;
		const repoDir = `${tempDir}/repo`;

		if (subpath) {
			// Sparse checkout — only fetch the specific subdirectory.
			// Avoids cloning a 46K-file monorepo when we only need one skill folder.
			execSync(`git init ${repoDir}`, { timeout: 5_000, stdio: "pipe" });
			execSync(`git -C ${repoDir} remote add origin ${cloneUrl}`, { timeout: 5_000, stdio: "pipe" });
			execSync(`git -C ${repoDir} config core.sparseCheckout true`, { timeout: 5_000, stdio: "pipe" });
			mkdirSync(join(repoDir, ".git", "info"), { recursive: true });
			writeFileSync(join(repoDir, ".git", "info", "sparse-checkout"), subpath + "\n");
			execSync(`git -C ${repoDir} pull --depth 1 origin ${branch || "main"}`, { timeout: 30_000, stdio: "pipe" });
		} else {
			// Full shallow clone for standalone repos
			execSync(`git clone --depth 1 ${cloneUrl} ${repoDir}`, {
				timeout: 30_000,
				stdio: "pipe",
			});
		}

		// If subpath provided, scan only that directory
		const scanPath = subpath
			? join(repoDir, subpath)
			: repoDir;

		const report = await scanSkill(scanPath, {
			builtinOnly: false,
			skipAI: true,
			...options,
		});

		return report;
	} finally {
		try {
			rmSync(tempDir, { recursive: true, force: true });
		} catch {
			// Ignore cleanup errors
		}
	}
}

// ── Local scanning ──

/**
 * Scan a local skill directory (for seed scripts and local testing).
 */
export async function scanLocalSkill(
	skillPath: string,
	options?: ScanOptions,
): Promise<ScanReport> {
	return scanSkill(skillPath, {
		builtinOnly: false,
		skipAI: true,
		...options,
	});
}
