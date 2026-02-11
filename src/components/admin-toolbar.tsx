"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface AdminToolbarProps {
	skillId: string;
	currentTrustLevel: string;
}

export function AdminToolbar({ skillId, currentTrustLevel }: AdminToolbarProps) {
	const [loading, setLoading] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const router = useRouter();

	async function handleAction(action: "block" | "unblock" | "verify" | "delete") {
		if (action === "delete") {
			const confirmed = window.confirm(
				"Permanently delete this skill and ALL related data (scan reports, findings, comments, queue jobs)? This cannot be undone.",
			);
			if (!confirmed) return;
		}

		setLoading(action);
		setError(null);

		try {
			const res = await fetch("/api/v1/admin/skills", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ skillId, action }),
			});

			if (!res.ok) {
				const data = await res.json().catch(() => ({}));
				throw new Error(data.error || `Failed (${res.status})`);
			}

			if (action === "delete") {
				// Redirect to skills list after deletion
				router.push("/skills");
				return;
			}

			// Refresh the page to show updated trust level
			router.refresh();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to update skill");
		} finally {
			setLoading(null);
		}
	}

	const isBlocked = currentTrustLevel === "blocked";
	const isVerified = currentTrustLevel === "verified";

	return (
		<div className="mb-6 p-4 rounded-xl border border-purple-200 bg-purple-50">
			<div className="flex items-center justify-between">
				<div className="flex items-center gap-2">
					<span className="text-xs font-semibold uppercase tracking-wider text-purple-600">
						Admin
					</span>
					{error && (
						<span className="text-xs text-red-600">{error}</span>
					)}
				</div>
				<div className="flex items-center gap-2">
					{!isVerified && (
						<button
							onClick={() => handleAction("verify")}
							disabled={loading !== null}
							className="px-3 py-1.5 text-xs font-medium rounded-lg border border-green-300 bg-white text-green-700 hover:bg-green-50 disabled:opacity-50 transition-colors"
						>
							{loading === "verify" ? "..." : "Mark Verified"}
						</button>
					)}
					{isBlocked ? (
						<button
							onClick={() => handleAction("unblock")}
							disabled={loading !== null}
							className="px-3 py-1.5 text-xs font-medium rounded-lg border border-blue-300 bg-white text-blue-700 hover:bg-blue-50 disabled:opacity-50 transition-colors"
						>
							{loading === "unblock" ? "..." : "Unblock & Rescan"}
						</button>
					) : (
						<button
							onClick={() => handleAction("block")}
							disabled={loading !== null}
							className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-300 bg-white text-red-700 hover:bg-red-50 disabled:opacity-50 transition-colors"
						>
							{loading === "block" ? "..." : "Block Skill"}
						</button>
					)}
					<button
						onClick={() => handleAction("delete")}
						disabled={loading !== null}
						className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-400 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
					>
						{loading === "delete" ? "..." : "Delete"}
					</button>
				</div>
			</div>
		</div>
	);
}
