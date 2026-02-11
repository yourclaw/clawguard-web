"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface QueueJob {
	id: string;
	skill: { slug: string; name: string };
	url: string;
	reason: string;
	status: string;
	priority: number;
	attempts: number;
	lastError: string | null;
	createdAt: string;
	startedAt: string | null;
	completedAt: string | null;
}

interface QueueStats {
	total: number;
	pending: number;
	processing: number;
	completed: number;
	failed: number;
}

interface Pagination {
	page: number;
	pageSize: number;
	totalPages: number;
	totalItems: number;
}

interface QueueData {
	stats: QueueStats;
	jobs: QueueJob[];
	pagination: Pagination;
}

const STATUS_CONFIG: Record<
	string,
	{ label: string; color: string; bg: string }
> = {
	pending: {
		label: "Pending",
		color: "text-amber-700",
		bg: "bg-amber-50 border-amber-200",
	},
	processing: {
		label: "Scanning",
		color: "text-blue-700",
		bg: "bg-blue-50 border-blue-200",
	},
	completed: {
		label: "Done",
		color: "text-green-700",
		bg: "bg-green-50 border-green-200",
	},
	failed: {
		label: "Failed",
		color: "text-red-700",
		bg: "bg-red-50 border-red-200",
	},
};

const REASON_LABELS: Record<string, string> = {
	stale_rules: "Rules updated",
	version_changed: "New version",
	manual: "Manual rescan",
	scheduled: "Scheduled",
};

export default function QueuePage() {
	const router = useRouter();
	const [data, setData] = useState<QueueData | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [filter, setFilter] = useState<string>("all");
	const [page, setPage] = useState(1);
	const [search, setSearch] = useState("");
	const [searchInput, setSearchInput] = useState("");
	const [upvoting, setUpvoting] = useState<Set<string>>(new Set());
	const searchTimeout = useRef<NodeJS.Timeout | null>(null);

	const fetchQueue = useCallback(async () => {
		try {
			const params = new URLSearchParams();
			params.set("page", String(page));
			if (filter !== "all") params.set("status", filter);
			if (search) params.set("search", search);

			const res = await fetch(`/api/v1/queue?${params}`);
			if (res.status === 401 || res.status === 403) {
				router.replace("/");
				return;
			}
			if (!res.ok) throw new Error("Failed to fetch queue");
			const json = await res.json();
			setData(json);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to load");
		}
	}, [router, page, filter, search]);

	useEffect(() => {
		fetchQueue();
		// Auto-refresh every 10 seconds
		const interval = setInterval(fetchQueue, 10_000);
		return () => clearInterval(interval);
	}, [fetchQueue]);

	// Reset to page 1 when filter or search changes
	useEffect(() => {
		setPage(1);
	}, [filter, search]);

	// Debounced search
	function handleSearchInput(value: string) {
		setSearchInput(value);
		if (searchTimeout.current) clearTimeout(searchTimeout.current);
		searchTimeout.current = setTimeout(() => {
			setSearch(value);
		}, 300);
	}

	async function handleUpvote(jobId: string) {
		setUpvoting((prev) => new Set([...prev, jobId]));
		try {
			const res = await fetch("/api/v1/queue/upvote", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ jobId }),
			});
			if (!res.ok) throw new Error("Upvote failed");
			// Refresh the queue
			await fetchQueue();
		} catch {
			// Silently fail for upvotes
		} finally {
			setUpvoting((prev) => {
				const next = new Set(prev);
				next.delete(jobId);
				return next;
			});
		}
	}

	const pagination = data?.pagination;

	return (
		<div className="max-w-4xl mx-auto px-4 py-12">
			<div className="flex items-center justify-between mb-2">
				<h1 className="text-3xl font-bold text-gray-900">Scan Queue</h1>
				<button
					onClick={fetchQueue}
					className="text-xs px-3 py-1.5 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors"
				>
					Refresh
				</button>
			</div>
			<p className="text-gray-500 mb-8">
				Skills queued for scanning. Upvote to prioritize.
			</p>

			{error && (
				<div className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-700 mb-6">
					{error}
				</div>
			)}

			{/* Stats */}
			{data && (
				<div className="grid grid-cols-4 gap-4 mb-8">
					<div className="p-4 rounded-xl border border-gray-200 bg-white text-center">
						<div className="text-xs text-gray-500">Pending</div>
						<div className="text-2xl font-bold text-amber-600">
							{data.stats.pending.toLocaleString()}
						</div>
					</div>
					<div className="p-4 rounded-xl border border-gray-200 bg-white text-center">
						<div className="text-xs text-gray-500">Scanning</div>
						<div className="text-2xl font-bold text-blue-600">
							{data.stats.processing.toLocaleString()}
						</div>
					</div>
					<div className="p-4 rounded-xl border border-gray-200 bg-white text-center">
						<div className="text-xs text-gray-500">Completed</div>
						<div className="text-2xl font-bold text-green-600">
							{data.stats.completed.toLocaleString()}
						</div>
					</div>
					<div className="p-4 rounded-xl border border-gray-200 bg-white text-center">
						<div className="text-xs text-gray-500">Failed</div>
						<div className="text-2xl font-bold text-red-600">
							{data.stats.failed.toLocaleString()}
						</div>
					</div>
				</div>
			)}

			{/* Search */}
			<div className="mb-4">
				<div className="relative">
					<svg
						className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400"
						fill="none"
						viewBox="0 0 24 24"
						stroke="currentColor"
						strokeWidth={2}
					>
						<path
							strokeLinecap="round"
							strokeLinejoin="round"
							d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
						/>
					</svg>
					<input
						type="text"
						placeholder="Search by skill name, author, or URL..."
						value={searchInput}
						onChange={(e) => handleSearchInput(e.target.value)}
						className="w-full pl-10 pr-4 py-2 text-sm rounded-xl border border-gray-200 bg-white text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#e8654a]/30 focus:border-[#e8654a] transition-colors"
					/>
					{searchInput && (
						<button
							onClick={() => {
								setSearchInput("");
								setSearch("");
							}}
							className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
						>
							<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
								<path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
							</svg>
						</button>
					)}
				</div>
			</div>

			{/* Filters */}
			<div className="flex gap-2 mb-6">
				{["all", "pending", "processing", "completed", "failed"].map(
					(f) => (
						<button
							key={f}
							onClick={() => setFilter(f)}
							className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
								filter === f
									? "bg-[#e8654a] text-white border-[#e8654a]"
									: "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
							}`}
						>
							{f === "all" ? "All" : (STATUS_CONFIG[f]?.label ?? f)}
							{f !== "all" && data && (
								<span className="ml-1 opacity-70">
									{(data.stats[f as keyof QueueStats] ?? 0).toLocaleString()}
								</span>
							)}
						</button>
					),
				)}
			</div>

			{/* Job list */}
			{data?.jobs.length === 0 ? (
				<div className="p-8 rounded-xl border border-gray-200 bg-white text-center text-gray-400">
					{search
						? `No results for "${search}"`
						: data
							? "No scan jobs in queue."
							: "Loading..."}
				</div>
			) : (
				<div className="space-y-3">
					{data?.jobs.map((job) => {
						const statusConfig =
							STATUS_CONFIG[job.status] ?? STATUS_CONFIG.pending;
						return (
							<div
								key={job.id}
								className="rounded-xl border border-gray-200 bg-white p-4"
							>
								<div className="flex items-center justify-between">
									<div className="flex items-center gap-3">
										{/* Status badge */}
										<span
											className={`text-xs px-2 py-0.5 rounded-full border ${statusConfig.bg} ${statusConfig.color}`}
										>
											{job.status === "processing" && (
												<span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse mr-1" />
											)}
											{statusConfig.label}
										</span>

										{/* Skill name */}
										<Link
											href={`/skills/${job.skill.slug}`}
											className="font-semibold text-gray-900 hover:text-[#e8654a] transition-colors"
										>
											{job.skill.name}
										</Link>

										{/* Reason tag */}
										<span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-500 border border-gray-200">
											{REASON_LABELS[job.reason] ?? job.reason}
										</span>
									</div>

									<div className="flex items-center gap-3">
										{/* Priority / Upvote */}
										{job.status === "pending" && (
											<button
												onClick={() =>
													handleUpvote(job.id)
												}
												disabled={upvoting.has(job.id)}
												className="flex items-center gap-1 text-xs px-2 py-1 rounded border border-gray-200 text-gray-500 hover:text-[#e8654a] hover:border-[#e8654a] transition-colors disabled:opacity-50"
												title="Upvote to scan sooner"
											>
												<svg
													className="w-3.5 h-3.5"
													fill="none"
													viewBox="0 0 24 24"
													stroke="currentColor"
													strokeWidth={2}
												>
													<path
														strokeLinecap="round"
														strokeLinejoin="round"
														d="M5 15l7-7 7 7"
													/>
												</svg>
												{job.priority > 0 && (
													<span>{job.priority}</span>
												)}
											</button>
										)}

										{/* Timestamp */}
										<span className="text-xs text-gray-400">
											{new Date(
												job.createdAt,
											).toLocaleString()}
										</span>
									</div>
								</div>

								{/* Error message */}
								{job.lastError && (
									<p className="text-xs text-red-500 mt-2 font-mono bg-red-50 px-2 py-1 rounded">
										{job.lastError}
									</p>
								)}

								{/* URL */}
								<p className="text-xs text-gray-400 mt-1 font-mono truncate">
									{job.url}
								</p>
							</div>
						);
					})}
				</div>
			)}

			{/* Pagination */}
			{pagination && pagination.totalPages > 1 && (
				<div className="flex items-center justify-between mt-8">
					<p className="text-xs text-gray-500">
						Showing {((pagination.page - 1) * pagination.pageSize) + 1}–{Math.min(pagination.page * pagination.pageSize, pagination.totalItems)} of {pagination.totalItems.toLocaleString()} jobs
					</p>
					<div className="flex items-center gap-1">
						<button
							onClick={() => setPage(1)}
							disabled={pagination.page <= 1}
							className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-500 hover:bg-gray-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
						>
							First
						</button>
						<button
							onClick={() => setPage((p) => Math.max(1, p - 1))}
							disabled={pagination.page <= 1}
							className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-500 hover:bg-gray-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
						>
							<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
								<path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
							</svg>
						</button>
						<span className="text-xs px-3 py-1 text-gray-700 font-medium">
							{pagination.page} / {pagination.totalPages.toLocaleString()}
						</span>
						<button
							onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
							disabled={pagination.page >= pagination.totalPages}
							className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-500 hover:bg-gray-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
						>
							<svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
								<path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
							</svg>
						</button>
						<button
							onClick={() => setPage(pagination.totalPages)}
							disabled={pagination.page >= pagination.totalPages}
							className="text-xs px-2 py-1 rounded border border-gray-200 text-gray-500 hover:bg-gray-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
						>
							Last
						</button>
					</div>
				</div>
			)}
		</div>
	);
}
