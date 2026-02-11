/**
 * Trigger the GitHub Actions scan worker via workflow_dispatch.
 * Fire-and-forget — if it fails the job stays in the queue and
 * gets picked up by the nightly cron as a fallback.
 */
export async function triggerScanWorker(): Promise<void> {
	const token = process.env.GH_PAT;
	const repo = process.env.GITHUB_WORKER_REPO ?? "yourclaw/clawguard-web";
	const workflow = process.env.GITHUB_WORKER_WORKFLOW ?? "scan-queue.yml";

	if (!token) return; // Not configured — rely on nightly cron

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
		console.error(`workflow_dispatch failed (${res.status}): ${text}`);
	}
}
