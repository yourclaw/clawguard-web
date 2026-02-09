/**
 * Registry & ban list loader.
 *
 * Reads `registry.yaml` and `banlist.yaml` from the project root,
 * caches them in module scope, and exposes helpers used by the
 * seed script and scan queue endpoint.
 */

import { resolve } from "node:path";
import { readFileSync, existsSync } from "node:fs";
import yaml from "js-yaml";

// ── Types ──

export interface RegistrySkill {
	url: string;
	name?: string;
}

interface Registry {
	skills: RegistrySkill[];
}

interface BanList {
	urls: string[];
	authors: string[];
	slugs: string[];
}

// ── Paths ──

const ROOT = resolve(process.cwd());
const REGISTRY_PATH = resolve(ROOT, "registry.yaml");
const BANLIST_PATH = resolve(ROOT, "banlist.yaml");

// ── Cached state (loaded once per process, cleared on dev server restart) ──

let _registry: Registry | null = null;
let _banList: BanList | null = null;

// ── Loaders ──

export function loadRegistry(): Registry {
	if (_registry) return _registry;

	if (!existsSync(REGISTRY_PATH)) {
		_registry = { skills: [] };
		return _registry;
	}

	const raw = readFileSync(REGISTRY_PATH, "utf-8");
	const parsed = yaml.load(raw) as Record<string, unknown> | null;

	_registry = {
		skills: Array.isArray(parsed?.skills) ? (parsed.skills as RegistrySkill[]) : [],
	};

	return _registry;
}

export function loadBanList(): BanList {
	if (_banList) return _banList;

	if (!existsSync(BANLIST_PATH)) {
		_banList = { urls: [], authors: [], slugs: [] };
		return _banList;
	}

	const raw = readFileSync(BANLIST_PATH, "utf-8");
	const parsed = yaml.load(raw) as Record<string, unknown> | null;

	_banList = {
		urls: Array.isArray(parsed?.urls) ? (parsed.urls as string[]) : [],
		authors: Array.isArray(parsed?.authors) ? (parsed.authors as string[]) : [],
		slugs: Array.isArray(parsed?.slugs) ? (parsed.slugs as string[]) : [],
	};

	return _banList;
}

// ── Helpers ──

/**
 * Check if a skill is banned.
 *
 * @param url    - The submitted URL (exact match against `urls`)
 * @param slug   - The derived slug e.g. "author/skill" (glob match against `slugs`)
 * @param author - The skill author (exact match against `authors`)
 * @returns true if the skill should be rejected
 */
export function isSkillBanned(
	url: string,
	slug: string,
	author: string | null,
): boolean {
	const ban = loadBanList();

	// 1. Exact URL match
	if (ban.urls.includes(url)) return true;

	// 2. Author match (case-insensitive)
	if (
		author &&
		ban.authors.some((a) => a.toLowerCase() === author.toLowerCase())
	) {
		return true;
	}

	// 3. Slug glob pattern match
	for (const pattern of ban.slugs) {
		if (globMatch(pattern, slug)) return true;
	}

	return false;
}

/**
 * Get the list of default skills from the registry.
 */
export function getRegistrySkills(): RegistrySkill[] {
	return loadRegistry().skills;
}

/**
 * Clear cached registry and ban list (useful for tests or hot-reloading).
 */
export function clearRegistryCache(): void {
	_registry = null;
	_banList = null;
}

// ── Glob matching ──

/**
 * Simple glob matcher supporting `*` (any chars) and `?` (single char).
 * Case-insensitive.
 */
function globMatch(pattern: string, value: string): boolean {
	const regex = new RegExp(
		"^" +
			pattern
				.toLowerCase()
				.replace(/[.+^${}()|[\]\\]/g, "\\$&") // Escape regex specials (except * and ?)
				.replace(/\*/g, ".*")
				.replace(/\?/g, ".") +
			"$",
	);
	return regex.test(value.toLowerCase());
}
