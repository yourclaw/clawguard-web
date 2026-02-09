"use client";

import { useState } from "react";

interface RescanButtonProps {
	url: string;
	slug: string;
	skillId: string;
	/** If true, the skill is already queued — show "Queued" state from the start */
	initialQueued?: boolean;
}

export function RescanButton({ url, slug, skillId, initialQueued }: RescanButtonProps) {
	const [status, setStatus] = useState<"idle" | "queueing" | "queued" | "error">(
		initialQueued ? "queued" : "idle",
	);

	async function handleRescan() {
		setStatus("queueing");
		try {
			const response = await fetch("/api/v1/queue", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ skillId, url, reason: "manual" }),
			});
			const data = await response.json();
			if (!response.ok) {
				throw new Error(data.message ?? data.error ?? "Failed to queue rescan");
			}
			setStatus("queued");
		} catch (err) {
			alert(err instanceof Error ? err.message : "Failed to queue rescan");
			setStatus("error");
		}
	}

	const label = {
		idle: "Rescan",
		queueing: "Queueing…",
		queued: "Queued",
		error: "Rescan",
	}[status];

	return (
		<button
			type="button"
			onClick={handleRescan}
			disabled={status === "queueing" || status === "queued"}
			className="text-xs px-3 py-1.5 rounded-lg border border-[#e8654a] text-[#e8654a] hover:bg-[#e8654a] hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
		>
			{label}
		</button>
	);
}
