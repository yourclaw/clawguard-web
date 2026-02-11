/**
 * GitHub REST API client — lightweight wrappers around native fetch.
 *
 * Uses GH_PAT (fine-grained PAT) for authentication.
 * Rate limit: 5,000 requests/hour with a PAT.
 */

function githubHeaders(): Record<string, string> {
	const token = process.env.GH_PAT;
	const headers: Record<string, string> = {
		Accept: "application/vnd.github+json",
		"X-GitHub-Api-Version": "2022-11-28",
	};
	if (token) {
		headers["Authorization"] = `Bearer ${token}`;
	}
	return headers;
}

/**
 * Get the latest commit SHA for a specific path within a repo.
 *
 * Uses: GET /repos/{owner}/{repo}/commits?path={subpath}&per_page=1
 * Returns the SHA string, or null if no commits found / repo not accessible.
 */
export async function getLatestCommitSha(
	owner: string,
	repo: string,
	subpath?: string,
): Promise<string | null> {
	const params = new URLSearchParams({ per_page: "1" });
	if (subpath) params.set("path", subpath);

	const url = `https://api.github.com/repos/${owner}/${repo}/commits?${params}`;
	const res = await fetch(url, {
		headers: githubHeaders(),
		signal: AbortSignal.timeout(10_000),
	});

	if (!res.ok) {
		// 409 = empty repo, 404 = not found — both mean "no SHA available"
		if (res.status === 404 || res.status === 409) return null;
		const text = await res.text().catch(() => "");
		throw new Error(
			`GitHub API error ${res.status} fetching commits for ${owner}/${repo}: ${text}`,
		);
	}

	const data = await res.json();
	if (!Array.isArray(data) || data.length === 0) return null;
	return data[0].sha as string;
}

/**
 * Get the full recursive git tree for a repo at a given ref.
 *
 * Uses: GET /repos/{owner}/{repo}/git/trees/{ref}?recursive=1
 * Returns the tree entries (path, type, sha).
 *
 * Note: For repos with >100k files, the response may be truncated.
 * The `openclaw/skills` repo is well under this limit.
 */
export async function getRepoTree(
	owner: string,
	repo: string,
	ref: string = "main",
): Promise<Array<{ path: string; type: string; sha: string }>> {
	const url = `https://api.github.com/repos/${owner}/${repo}/git/trees/${ref}?recursive=1`;
	const res = await fetch(url, {
		headers: githubHeaders(),
		signal: AbortSignal.timeout(15_000),
	});

	if (!res.ok) {
		const text = await res.text().catch(() => "");
		throw new Error(
			`GitHub API error ${res.status} fetching tree for ${owner}/${repo}@${ref}: ${text}`,
		);
	}

	const data = await res.json();
	return data.tree as Array<{ path: string; type: string; sha: string }>;
}
