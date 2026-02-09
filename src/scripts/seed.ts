/**
 * Seed script: scans the test fixtures from @yourclaw/clawguard-rules and imports
 * skills from registry.yaml.
 *
 * Usage:
 *   npx tsx src/scripts/seed.ts           # Skip already-seeded fixtures
 *   npx tsx src/scripts/seed.ts --force   # Rescan everything
 *
 * Prerequisites:
 *   - Docker Postgres running (make db-start)
 *   - Migrations applied (make db-migrate)
 *   - DATABASE_URL set in .env.local
 */

import { resolve, join } from "node:path";
import { readdirSync, existsSync, readFileSync } from "node:fs";

// Load .env.local if DATABASE_URL isn't already set (e.g. running directly with npx tsx)
if (!process.env.DATABASE_URL) {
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
}

import { scanLocalSkill, parseClawHubUrl } from "../lib/scanner-client";
import { upsertSkillWithScanResults, ensureSkillAndEnqueue, getSkillBySlug } from "../lib/queries";
import { composeSlug } from "../lib/slug-utils";
import { getRegistrySkills } from "../lib/registry";

const forceRescan = process.argv.includes("--force");

// __dirname = <parent>/clawguard-web/src/scripts
// clawguard-rules is a sibling of clawguard-web: <parent>/clawguard-rules
const WEB_ROOT = resolve(__dirname, "../..");  // clawguard-web
const PARENT_DIR = resolve(WEB_ROOT, "..");    // parent of all repos
const RULES_ROOT = resolve(PARENT_DIR, "clawguard-rules");
const FIXTURES_DIR = join(RULES_ROOT, "test-fixtures");

const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const CYAN = "\x1b[36m";
const YELLOW = "\x1b[33m";
const BOLD = "\x1b[1m";
const RESET = "\x1b[0m";

/**
 * Read name and author from a fixture's SKILL.md frontmatter without running
 * the full scanner. Used to compute the expected slug for skip-checks.
 */
function readFixtureMeta(fixturePath: string): { name: string | null; author: string | null } {
	for (const fname of ["SKILL.md", "skill.yaml", "skill.yml"]) {
		const fpath = join(fixturePath, fname);
		if (!existsSync(fpath)) continue;
		const content = readFileSync(fpath, "utf-8");
		const nameMatch = content.match(/^name:\s*["']?([^"'\n]+)["']?\s*$/m);
		const authorMatch = content.match(/^author:\s*["']?([^"'\n]+)["']?\s*$/m);
		return {
			name: nameMatch ? nameMatch[1].trim() : null,
			author: authorMatch ? authorMatch[1].trim() : null,
		};
	}
	return { name: null, author: null };
}

async function seed() {
	console.log("");
	console.log(`${BOLD}${CYAN}═══ ClawGuard Seed ═══${RESET}`);
	console.log("");

	if (!process.env.DATABASE_URL) {
		console.error(
			`${RED}Error: DATABASE_URL not set.${RESET} Make sure .env.local exists with DATABASE_URL.`,
		);
		process.exit(1);
	}

	if (!existsSync(FIXTURES_DIR)) {
		console.error(
			`${RED}Error: Test fixtures not found at ${FIXTURES_DIR}${RESET}`,
		);
		console.error(
			`  Make sure clawguard-rules is cloned at ${RULES_ROOT}`,
		);
		process.exit(1);
	}

	// Discover all fixture directories
	const categories = ["benign", "malicious"];
	const fixtures: { name: string; path: string; category: string }[] = [];

	for (const category of categories) {
		const categoryDir = join(FIXTURES_DIR, category);
		if (!existsSync(categoryDir)) continue;

		const dirs = readdirSync(categoryDir, { withFileTypes: true }).filter(
			(d) => d.isDirectory(),
		);

		for (const dir of dirs) {
			fixtures.push({
				name: dir.name,
				path: join(categoryDir, dir.name),
				category,
			});
		}
	}

	console.log(
		`  Found ${BOLD}${fixtures.length}${RESET} test fixtures${forceRescan ? " (--force: rescanning all)" : ""}:\n`,
	);
	for (const f of fixtures) {
		const icon = f.category === "benign" ? "✓" : "✗";
		const color = f.category === "benign" ? GREEN : RED;
		console.log(`  ${color}${icon}${RESET} ${f.name} (${f.category})`);
	}
	console.log("");

	// Scan each fixture and store results
	let success = 0;
	let skipped = 0;
	let failed = 0;

	for (const fixture of fixtures) {
		const label = `${fixture.category}/${fixture.name}`;
		process.stdout.write(`  ${CYAN}Scanning${RESET} ${label}...`);

		try {
			// Quick slug check: read SKILL.md frontmatter for name + author
			if (!forceRescan) {
				const meta = readFixtureMeta(fixture.path);
				const preAuthor = meta.author || "test";
				const preName = meta.name || fixture.name;
				const preSlug = composeSlug(preAuthor, preName);
				const existing = await getSkillBySlug(preSlug);
				if (existing && existing.latestVersion) {
					console.log(` ${YELLOW}skip${RESET} (already seeded)`);
					skipped++;
					continue;
				}
			}

			const report = await scanLocalSkill(fixture.path);
			report.skill.slug = composeSlug(
				report.skill.author || "test",
				report.skill.slug,
			);

			const { skillId, versionId } = await upsertSkillWithScanResults(report);

			const statusColor =
				report.status === "passed"
					? GREEN
					: report.status === "warning"
						? YELLOW
						: RED;

			console.log(
				` ${statusColor}${report.status}${RESET} (score: ${report.score.total}, findings: ${report.findings.length})`,
			);
			success++;
		} catch (error) {
			const msg =
				error instanceof Error ? error.message : String(error);
			console.log(` ${RED}ERROR${RESET} — ${msg}`);
			failed++;
		}
	}

	console.log("");
	console.log(
		`${BOLD}Phase 1 Results:${RESET} ${GREEN}${success} seeded${RESET}${skipped > 0 ? `, ${YELLOW}${skipped} skipped${RESET}` : ""}${failed > 0 ? `, ${RED}${failed} failed${RESET}` : ""}`,
	);
	console.log("");

	// ── Phase 2: Import registry skills ──

	const registrySkills = getRegistrySkills();
	if (registrySkills.length > 0) {
		console.log(`${BOLD}${CYAN}═══ Phase 2: Registry Skills ═══${RESET}`);
		console.log(
			`  Found ${BOLD}${registrySkills.length}${RESET} skills in registry.yaml\n`,
		);

		let regImported = 0;
		let regSkipped = 0;

		for (const entry of registrySkills) {
			const url = entry.url;
			process.stdout.write(`  ${CYAN}Importing${RESET} ${url}...`);

			try {
				// Determine source and derive slug
				const clawHubParsed = parseClawHubUrl(url);
				let slug: string;
				let name: string;
				let author: string | null = null;
				let source: "github" | "clawhub";

				if (clawHubParsed) {
					source = "clawhub";
					slug = composeSlug(clawHubParsed.owner, clawHubParsed.slug);
					name = entry.name ?? clawHubParsed.slug;
					author = clawHubParsed.owner;
				} else if (url.startsWith("https://github.com/")) {
					source = "github";
					const parts = new URL(url).pathname.split("/").filter(Boolean);
					slug = composeSlug(parts[0], parts[1]);
					name = entry.name ?? parts[1];
					author = parts[0];
				} else {
					console.log(` ${YELLOW}SKIP${RESET} (unsupported URL)`);
					regSkipped++;
					continue;
				}

				const result = await ensureSkillAndEnqueue(url, slug, name, author, source, "registry");

				if (result.queued) {
					console.log(` ${GREEN}queued${RESET} → /skills/${slug}`);
				} else {
					console.log(` ${YELLOW}exists${RESET} → /skills/${slug}`);
				}
				regImported++;
			} catch (error) {
				const msg = error instanceof Error ? error.message : String(error);
				console.log(` ${RED}ERROR${RESET} — ${msg}`);
				regSkipped++;
			}
		}

		console.log("");
		console.log(
			`${BOLD}Phase 2 Results:${RESET} ${GREEN}${regImported} imported${RESET}${regSkipped > 0 ? `, ${YELLOW}${regSkipped} skipped${RESET}` : ""}`,
		);
		console.log("");
	}

	// ── Done ──

	if (failed > 0) {
		process.exit(1);
	}

	process.exit(0);
}

seed().catch((err) => {
	console.error(`${RED}Seed script crashed:${RESET}`, err);
	process.exit(1);
});
