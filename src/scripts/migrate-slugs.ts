/**
 * One-time migration: convert simple slugs to author-scoped slugs.
 *
 * Before: slug = "search-xepv0"
 * After:  slug = "thiagoruss0/search-xepv0"
 *
 * Also handles duplicates: if a scoped slug already exists alongside an
 * unscoped one, merges scan data into the scoped record and removes the
 * orphaned unscoped record.
 *
 * Usage:
 *   npx tsx src/scripts/migrate-slugs.ts
 *
 * Run this ONCE after deploying the scoped-slug code changes.
 * Safe to re-run — only updates slugs that don't already contain "/".
 */

import { resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";

// Load .env.local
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

import { eq, sql } from "drizzle-orm";
import { getDb } from "../lib/db";
import { skills, skillVersions, findings, scanQueue } from "../lib/schema";

const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const CYAN = "\x1b[36m";
const YELLOW = "\x1b[33m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

async function migrate() {
	console.log("");
	console.log(`${BOLD}${CYAN}═══ Slug Migration ═══${RESET}`);
	console.log("");

	if (!process.env.DATABASE_URL) {
		console.error(`${RED}Error: DATABASE_URL not set.${RESET}`);
		process.exit(1);
	}

	const db = getDb();

	// ── Phase 0: Merge duplicates ──
	// Find unscoped skills whose scoped equivalent already exists.
	// Move scan data to the scoped record, then delete the unscoped one.

	console.log(`  ${CYAN}Phase 0:${RESET} Checking for duplicate records to merge...\n`);

	const allSkills = await db
		.select({
			id: skills.id,
			slug: skills.slug,
			author: skills.author,
			name: skills.name,
		})
		.from(skills);

	const scopedSlugs = new Map(
		allSkills.filter((s) => s.slug.includes("/")).map((s) => [s.slug, s]),
	);

	const unscopedSkills = allSkills.filter((s) => !s.slug.includes("/"));
	let merged = 0;
	let deleted = 0;

	for (const unscoped of unscopedSkills) {
		const author = unscoped.author ?? "unknown";
		const expectedScopedSlug = `${author}/${unscoped.slug}`;
		const scopedRecord = scopedSlugs.get(expectedScopedSlug);

		if (scopedRecord) {
			// Scoped version already exists — merge data into it
			console.log(
				`  ${YELLOW}↳${RESET} Merging "${unscoped.slug}" (${DIM}${unscoped.id}${RESET}) → "${expectedScopedSlug}" (${DIM}${scopedRecord.id}${RESET})`,
			);

			// Move skill_versions from unscoped → scoped
			await db
				.update(skillVersions)
				.set({ skillId: scopedRecord.id })
				.where(eq(skillVersions.skillId, unscoped.id));

			// Move scan_queue entries
			await db
				.update(scanQueue)
				.set({ skillId: scopedRecord.id })
				.where(eq(scanQueue.skillId, unscoped.id));

			// Delete the orphaned unscoped record
			await db.delete(skills).where(eq(skills.id, unscoped.id));

			console.log(`  ${GREEN}✓${RESET} Merged and deleted "${unscoped.slug}"`);
			merged++;
			deleted++;
		}
	}

	if (merged > 0) {
		console.log(`\n  ${GREEN}Merged ${merged} duplicate(s).${RESET}\n`);
	} else {
		console.log(`  ${GREEN}No duplicates found.${RESET}\n`);
	}

	// ── Phase 1: Find remaining unscoped slugs ──

	console.log(`  ${CYAN}Phase 1:${RESET} Migrating remaining unscoped slugs...\n`);

	const remainingUnscoped = await db
		.select({
			id: skills.id,
			slug: skills.slug,
			author: skills.author,
			name: skills.name,
		})
		.from(skills)
		.where(sql`${skills.slug} NOT LIKE '%/%'`);

	if (remainingUnscoped.length === 0) {
		console.log(`  ${GREEN}✓${RESET} All slugs are already author-scoped. Nothing to do.`);
		console.log("");
		process.exit(0);
	}

	console.log(
		`  Found ${BOLD}${remainingUnscoped.length}${RESET} skill(s) with unscoped slugs:\n`,
	);

	for (const s of remainingUnscoped) {
		console.log(
			`  ${DIM}${s.id}${RESET}  ${s.slug}  (author: ${s.author ?? "null"})`,
		);
	}
	console.log("");

	// ── Phase 2: Check for conflicts ──

	const conflictCheck = new Map<string, typeof remainingUnscoped>();
	for (const s of remainingUnscoped) {
		const author = s.author ?? "unknown";
		const newSlug = `${author}/${s.slug}`;
		const existing = conflictCheck.get(newSlug) ?? [];
		existing.push(s);
		conflictCheck.set(newSlug, existing);
	}

	const conflicts = [...conflictCheck.entries()].filter(
		([, arr]) => arr.length > 1,
	);

	if (conflicts.length > 0) {
		console.log(`  ${RED}${BOLD}CONFLICTS DETECTED:${RESET}`);
		for (const [newSlug, dupes] of conflicts) {
			console.log(`\n  ${RED}${newSlug}${RESET} would be used by:`);
			for (const d of dupes) {
				console.log(`    - ${d.id} (current slug: ${d.slug})`);
			}
		}
		console.log(
			`\n  ${RED}Resolve these conflicts manually before running migration.${RESET}`,
		);
		console.log("");
		process.exit(1);
	}

	// Also check against existing scoped slugs in the DB
	for (const s of remainingUnscoped) {
		const author = s.author ?? "unknown";
		const newSlug = `${author}/${s.slug}`;
		const existing = await db
			.select({ id: skills.id })
			.from(skills)
			.where(sql`${skills.slug} = ${newSlug}`)
			.limit(1);

		if (existing.length > 0) {
			console.log(
				`  ${RED}Conflict: "${newSlug}" already exists in DB (id: ${existing[0].id}).${RESET}`,
			);
			console.log(`  ${RED}Cannot migrate "${s.slug}" (id: ${s.id}).${RESET}`);
			console.log(`\n  Resolve manually before running migration.`);
			console.log("");
			process.exit(1);
		}
	}

	console.log(`  ${GREEN}No conflicts detected.${RESET} Proceeding with migration...\n`);

	// ── Phase 3: Migrate ──

	let migrated = 0;

	for (const s of remainingUnscoped) {
		const author = s.author ?? "unknown";
		const newSlug = `${author}/${s.slug}`;

		await db
			.update(skills)
			.set({
				slug: newSlug,
				author: author,
			})
			.where(sql`${skills.id} = ${s.id}`);

		console.log(
			`  ${GREEN}✓${RESET} ${s.slug} → ${BOLD}${newSlug}${RESET}`,
		);
		migrated++;
	}

	console.log(
		`\n  ${BOLD}${GREEN}Done:${RESET} ${migrated} slug(s) migrated, ${deleted} duplicate(s) cleaned up.`,
	);
	console.log("");
	process.exit(0);
}

migrate().catch((err) => {
	console.error(`${RED}Migration crashed:${RESET}`, err);
	process.exit(1);
});
