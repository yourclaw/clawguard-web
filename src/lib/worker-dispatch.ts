/**
 * Trigger the GitHub Actions scan worker via workflow_dispatch.
 *
 * Throws on failure so callers can distinguish success/failure.
 * When used fire-and-forget, wrap in `.catch(() => {})`.
 */
export async function triggerScanWorker(): Promise<void> {
	const token = process.env.GH_PAT;
	const repo = process.env.GITHUB_WORKER_REPO ?? "yourclaw/clawguard-web";
	const workflow = process.env.GITHUB_WORKER_WORKFLOW ?? "scan-queue.yml";

	if (!token) {
		throw new Error("GH_PAT not configured — cannot dispatch worker");
	}

	const res = await fetch(
		`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
		{
			method: "POST",
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: "application/vnd.github+json",
				"X-GitHub-Api-Version": "2022-11-28",
			},
			body: JSON.stringify({ ref: "main" }),
			signal: AbortSignal.timeout(10_000),
		},
	);

	if (!res.ok) {
		const text = await res.text().catch(() => "");
		throw new Error(`workflow_dispatch failed (${res.status}): ${text}`);
	}
}
