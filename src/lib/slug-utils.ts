/**
 * Slug utilities for author-scoped skill slugs.
 *
 * ClawGuard slugs follow the pattern "author/skill-name", similar to
 * GitHub repos (owner/repo) and ClawHub skills (owner/slug).
 *
 * Examples:
 *   composeSlug("thiagoruss0", "search-xepv0")  → "thiagoruss0/search-xepv0"
 *   decomposeSlug("thiagoruss0/search-xepv0")   → { author: "thiagoruss0", skillName: "search-xepv0" }
 *   decomposeSlug("search-xepv0")                → { author: "unknown", skillName: "search-xepv0" }
 */

/** Compose an author-scoped slug: "author/skill-name" */
export function composeSlug(author: string, skillName: string): string {
	return `${author}/${skillName}`;
}

/** Decompose an author-scoped slug into { author, skillName } */
export function decomposeSlug(slug: string): {
	author: string;
	skillName: string;
} {
	const idx = slug.indexOf("/");
	if (idx === -1) {
		return { author: "unknown", skillName: slug };
	}
	return { author: slug.slice(0, idx), skillName: slug.slice(idx + 1) };
}
