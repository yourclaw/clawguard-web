"use client";

import { Suspense, useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { SkillCard } from "@/components/skill-card";

interface Skill {
	id: string;
	slug: string;
	name: string;
	description: string | null;
	author: string | null;
	trustLevel: "verified" | "scanned" | "unscanned" | "blocked";
	latestVersion: string | null;
	severityScore: number | null;
	findingsCount: Record<string, number> | null;
	scanStatus: string | null;
	githubUrl: string | null;
	stars: number;
	createdAt: string;
	scannedAt: string | null;
}

interface Pagination {
	page: number;
	pageSize: number;
	totalPages: number;
	totalItems: number;
}

interface SkillsData {
	skills: Skill[];
	pagination: Pagination;
	trustCounts: Record<string, number>;
	statusCounts: Record<string, number>;
}

type TrustFilter = "all" | "verified" | "scanned" | "unscanned" | "blocked";
type StatusFilter = "all" | "passed" | "warning" | "failed";
type SortOption = "highlighted" | "stars" | "newest" | "severity" | "latest-scanned";
type ViewMode = "cards" | "list";

const TRUST_FILTERS: { value: TrustFilter; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "verified", label: "Verified" },
	{ value: "scanned", label: "Scanned" },
	{ value: "unscanned", label: "Unscanned" },
	{ value: "blocked", label: "Blocked" },
];

const STATUS_FILTERS: { value: StatusFilter; label: string; color: string }[] = [
	{ value: "all", label: "All Statuses", color: "" },
	{ value: "passed", label: "Passed", color: "text-green-600" },
	{ value: "warning", label: "Warning", color: "text-amber-600" },
	{ value: "failed", label: "Failed", color: "text-red-600" },
];

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
	{ value: "highlighted", label: "Highlighted" },
	{ value: "stars", label: "Most Starred" },
	{ value: "newest", label: "Newest" },
	{ value: "severity", label: "Severity" },
	{ value: "latest-scanned", label: "Latest Scanned" },
];

export default function SkillsPage() {
	return (
		<Suspense fallback={<div className="max-w-6xl mx-auto px-4 py-12 text-center text-gray-400">Loading...</div>}>
			<SkillsPageContent />
		</Suspense>
	);
}

function SkillsPageContent() {
	const searchParams = useSearchParams();
	const router = useRouter();

	const [data, setData] = useState<SkillsData | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [search, setSearch] = useState("");
	const [searchInput, setSearchInput] = useState("");
	const [trustFilter, setTrustFilter] = useState<TrustFilter>("all");
	const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
	const [sort, setSort] = useState<SortOption>("latest-scanned");
	const [page, setPage] = useState(1);
	const [view, setView] = useState<ViewMode>("cards");
	const [starring, setStarring] = useState<Set<string>>(new Set());
	const [sortOpen, setSortOpen] = useState(false);
	const sortRef = useRef<HTMLDivElement>(null);
	const searchTimeout = useRef<NodeJS.Timeout | null>(null);

	// Sync status filter from URL search params (handles leaderboard deep links + navigation)
	useEffect(() => {
		const s = searchParams.get("status");
		if (s && ["passed", "warning", "failed"].includes(s)) {
			setStatusFilter(s as StatusFilter);
		} else {
			setStatusFilter("all");
		}
	}, [searchParams]);

	// Close sort dropdown on click outside
	useEffect(() => {
		function handleClickOutside(e: MouseEvent) {
			if (sortRef.current && !sortRef.current.contains(e.target as Node)) {
				setSortOpen(false);
			}
		}
		document.addEventListener("mousedown", handleClickOutside);
		return () => document.removeEventListener("mousedown", handleClickOutside);
	}, []);

	const fetchSkills = useCallback(async () => {
		try {
			const params = new URLSearchParams();
			params.set("page", String(page));
			params.set("sort", sort);
			if (trustFilter !== "all") params.set("trust", trustFilter);
			if (statusFilter !== "all") params.set("status", statusFilter);
			if (search) params.set("search", search);

			const res = await fetch(`/api/v1/skills?${params}`);
			if (!res.ok) throw new Error("Failed to fetch skills");
			const json = await res.json();
			setData(json);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to load");
		} finally {
			setLoading(false);
		}
	}, [page, sort, trustFilter, statusFilter, search]);

	useEffect(() => {
		setLoading(true);
		fetchSkills();
	}, [fetchSkills]);

	// Reset to page 1 when filter, search, or sort changes
	useEffect(() => {
		setPage(1);
	}, [trustFilter, statusFilter, search, sort]);

	// Sync status filter to URL when user clicks a filter button
	function handleStatusFilterChange(value: StatusFilter) {
		setStatusFilter(value);
		const params = new URLSearchParams(window.location.search);
		if (value !== "all") {
			params.set("status", value);
		} else {
			params.delete("status");
		}
		const qs = params.toString();
		router.replace(`/skills${qs ? `?${qs}` : ""}`, { scroll: false });
	}

	// Debounced search
	function handleSearchInput(value: string) {
		setSearchInput(value);
		if (searchTimeout.current) clearTimeout(searchTimeout.current);
		searchTimeout.current = setTimeout(() => {
			setSearch(value);
		}, 300);
	}

	async function handleStar(skillId: string) {
		if (!data) return;
		setStarring((prev) => new Set([...prev, skillId]));
		// Optimistic update
		setData((prev) => {
			if (!prev) return prev;
			return {
				...prev,
				skills: prev.skills.map((s) =>
					s.id === skillId ? { ...s, stars: s.stars + 1 } : s,
				),
			};
		});
		try {
			const res = await fetch("/api/v1/skills/star", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ skillId }),
			});
			if (!res.ok) {
				// Revert on failure
				setData((prev) => {
					if (!prev) return prev;
					return {
						...prev,
						skills: prev.skills.map((s) =>
							s.id === skillId ? { ...s, stars: s.stars - 1 } : s,
						),
					};
				});
			}
		} catch {
			setData((prev) => {
				if (!prev) return prev;
				return {
					...prev,
					skills: prev.skills.map((s) =>
						s.id === skillId ? { ...s, stars: s.stars - 1 } : s,
					),
				};
			});
		} finally {
			setStarring((prev) => {
				const next = new Set(prev);
				next.delete(skillId);
				return next;
			});
		}
	}

	const pagination = data?.pagination;
	const trustCounts = data?.trustCounts ?? {};
	const statusCounts = data?.statusCounts ?? {};
	const skills = data?.skills ?? [];

	return (
		<div className="max-w-6xl mx-auto px-4 py-12">
			<div className="mb-8">
				<h1 className="text-3xl font-bold text-gray-900">
					Skills Registry
				</h1>
				<p className="text-gray-500 mt-2">
					Browse security-vetted AI agent skills. Trust badges show
					scan status.
				</p>
			</div>

			{/* Search */}
			<div className="mb-6">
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
						value={searchInput}
						onChange={(e) => handleSearchInput(e.target.value)}
						placeholder="Search skills by name, description, or author..."
						className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#e8654a]/30 focus:border-[#e8654a] transition-colors"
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
			<div className="flex flex-wrap gap-2 mb-4">
				{TRUST_FILTERS.map((f) => (
					<button
						key={f.value}
						onClick={() => setTrustFilter(f.value)}
						className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
							trustFilter === f.value
								? "bg-[#e8654a] text-white border-[#e8654a]"
								: "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
						}`}
					>
						{f.label}
						{f.value !== "all" && (
							<span className="ml-1 opacity-70">
								{(trustCounts[f.value] ?? 0).toLocaleString()}
							</span>
						)}
					</button>
				))}
			</div>

			{/* Scan status filters */}
			<div className="flex flex-wrap gap-2 mb-6">
				{STATUS_FILTERS.map((f) => {
					const count = f.value === "failed"
						? (statusCounts.failed ?? 0) + (statusCounts.error ?? 0)
						: statusCounts[f.value] ?? 0;
					return (
						<button
							key={f.value}
							onClick={() => handleStatusFilterChange(f.value)}
							className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
								statusFilter === f.value
									? "bg-gray-900 text-white border-gray-900"
									: "bg-white text-gray-600 border-gray-200 hover:border-gray-300"
							}`}
						>
							{f.value !== "all" && statusFilter !== f.value && (
								<span className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 ${
									f.value === "passed" ? "bg-green-500" :
									f.value === "warning" ? "bg-amber-500" :
									"bg-red-500"
								}`} />
							)}
							{f.label}
							{f.value !== "all" && (
								<span className="ml-1 opacity-70">
									{count.toLocaleString()}
								</span>
							)}
						</button>
					);
				})}
			</div>

			{/* Sort + View toggle */}
			<div className="flex items-center justify-between mb-6">
				<div ref={sortRef} className="relative">
					<button
						onClick={() => setSortOpen((prev) => !prev)}
						className="flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 hover:border-gray-300 transition-colors"
					>
						<svg className="w-3.5 h-3.5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
							<path strokeLinecap="round" strokeLinejoin="round" d="M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12" />
						</svg>
						<span>{SORT_OPTIONS.find((o) => o.value === sort)?.label}</span>
						<svg className={`w-3 h-3 text-gray-400 transition-transform ${sortOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
							<path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
						</svg>
					</button>

					{sortOpen && (
						<div className="absolute left-0 mt-1 w-44 rounded-xl border border-gray-200 bg-white shadow-lg py-1 z-20">
							{SORT_OPTIONS.map((o) => (
								<button
									key={o.value}
									onClick={() => {
										setSort(o.value);
										setSortOpen(false);
									}}
									className={`w-full text-left px-3 py-2 text-xs transition-colors flex items-center justify-between ${
										sort === o.value
											? "text-[#e8654a] bg-[#e8654a]/5 font-medium"
											: "text-gray-700 hover:bg-gray-50"
									}`}
								>
									{o.label}
									{sort === o.value && (
										<svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
											<path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
										</svg>
									)}
								</button>
							))}
						</div>
					)}
				</div>

				<div className="flex items-center gap-1">
					<span className="text-xs text-gray-400 mr-2">
						{pagination
							? `${pagination.totalItems.toLocaleString()} skill${pagination.totalItems !== 1 ? "s" : ""}`
							: ""}
					</span>
					{/* Card view */}
					<button
						onClick={() => setView("cards")}
						className={`p-1.5 rounded ${
							view === "cards"
								? "text-[#e8654a] bg-[#e8654a]/10"
								: "text-gray-400 hover:text-gray-600"
						}`}
						title="Card view"
					>
						<svg
							className="w-4 h-4"
							fill="none"
							viewBox="0 0 24 24"
							stroke="currentColor"
							strokeWidth={2}
						>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
							/>
						</svg>
					</button>
					{/* List view */}
					<button
						onClick={() => setView("list")}
						className={`p-1.5 rounded ${
							view === "list"
								? "text-[#e8654a] bg-[#e8654a]/10"
								: "text-gray-400 hover:text-gray-600"
						}`}
						title="List view"
					>
						<svg
							className="w-4 h-4"
							fill="none"
							viewBox="0 0 24 24"
							stroke="currentColor"
							strokeWidth={2}
						>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								d="M4 6h16M4 12h16M4 18h16"
							/>
						</svg>
					</button>
				</div>
			</div>

			{error && (
				<div className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-700 mb-6">
					{error}
				</div>
			)}

			{loading ? (
				<div className="text-center py-16 text-gray-400">
					Loading...
				</div>
			) : skills.length === 0 ? (
				<div className="text-center py-16 text-gray-400">
					{pagination && pagination.totalItems === 0 && !search ? (
						<>
							<p className="text-lg">
								No skills in the registry yet.
							</p>
							<p className="text-sm mt-2">
								Run{" "}
								<code className="text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">
									make seed
								</code>{" "}
								to populate with test data, or scan a skill via
								the{" "}
								<a
									href="/scan"
									className="text-[#e8654a] hover:underline"
								>
									scan page
								</a>
								.
							</p>
						</>
					) : search ? (
						<p className="text-lg">
							No skills match &ldquo;{search}&rdquo;
						</p>
					) : (
						<p className="text-lg">
							No skills match your filters.
						</p>
					)}
				</div>
			) : view === "cards" ? (
				<div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
					{skills.map((skill) => (
						<SkillCard
							key={skill.slug}
							id={skill.id}
							slug={skill.slug}
							name={skill.name}
							description={skill.description ?? undefined}
							author={skill.author ?? undefined}
							trustLevel={skill.trustLevel}
							severityScore={skill.severityScore ?? undefined}
							scanStatus={skill.scanStatus ?? undefined}
							lastScannedAt={skill.scannedAt ?? undefined}
							findingsCount={
								skill.findingsCount as
									| Record<string, number>
									| undefined
							}
							stars={skill.stars}
							mode="card"
							onStar={handleStar}
							isStarring={starring.has(skill.id)}
						/>
					))}
				</div>
			) : (
				<div className="space-y-2">
					{skills.map((skill) => (
						<SkillCard
							key={skill.slug}
							id={skill.id}
							slug={skill.slug}
							name={skill.name}
							description={skill.description ?? undefined}
							author={skill.author ?? undefined}
							trustLevel={skill.trustLevel}
							severityScore={skill.severityScore ?? undefined}
							scanStatus={skill.scanStatus ?? undefined}
							lastScannedAt={skill.scannedAt ?? undefined}
							findingsCount={
								skill.findingsCount as
									| Record<string, number>
									| undefined
							}
							stars={skill.stars}
							mode="list"
							onStar={handleStar}
							isStarring={starring.has(skill.id)}
						/>
					))}
				</div>
			)}

			{/* Pagination */}
			{pagination && pagination.totalPages > 1 && (
				<div className="flex items-center justify-between mt-8">
					<p className="text-xs text-gray-500">
						Showing {((pagination.page - 1) * pagination.pageSize) + 1}–{Math.min(pagination.page * pagination.pageSize, pagination.totalItems)} of {pagination.totalItems.toLocaleString()} skills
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
