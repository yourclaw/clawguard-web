"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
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

type TrustFilter = "all" | "verified" | "scanned" | "unscanned" | "blocked";
type SortOption = "highlighted" | "stars" | "newest" | "severity" | "latest-scanned";
type ViewMode = "cards" | "list";

const TRUST_FILTERS: { value: TrustFilter; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "verified", label: "Verified" },
	{ value: "scanned", label: "Scanned" },
	{ value: "unscanned", label: "Unscanned" },
	{ value: "blocked", label: "Blocked" },
];

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
	{ value: "highlighted", label: "Highlighted" },
	{ value: "stars", label: "Most Starred" },
	{ value: "newest", label: "Newest" },
	{ value: "severity", label: "Severity" },
	{ value: "latest-scanned", label: "Latest Scanned" },
];

const TRUST_ORDER: Record<string, number> = {
	verified: 0,
	scanned: 1,
	unscanned: 2,
	blocked: 3,
};

export default function SkillsPage() {
	const [skills, setSkills] = useState<Skill[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [search, setSearch] = useState("");
	const [trustFilter, setTrustFilter] = useState<TrustFilter>("all");
	const [sort, setSort] = useState<SortOption>("highlighted");
	const [view, setView] = useState<ViewMode>("cards");
	const [starring, setStarring] = useState<Set<string>>(new Set());
	const [sortOpen, setSortOpen] = useState(false);
	const sortRef = useRef<HTMLDivElement>(null);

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
			const res = await fetch("/api/v1/skills");
			if (!res.ok) throw new Error("Failed to fetch skills");
			const json = await res.json();
			setSkills(json.skills);
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to load");
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		fetchSkills();
		const interval = setInterval(fetchSkills, 15_000);
		return () => clearInterval(interval);
	}, [fetchSkills]);

	async function handleStar(skillId: string) {
		setStarring((prev) => new Set([...prev, skillId]));
		// Optimistic update
		setSkills((prev) =>
			prev.map((s) =>
				s.id === skillId ? { ...s, stars: s.stars + 1 } : s,
			),
		);
		try {
			const res = await fetch("/api/v1/skills/star", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ skillId }),
			});
			if (!res.ok) {
				// Revert on failure
				setSkills((prev) =>
					prev.map((s) =>
						s.id === skillId ? { ...s, stars: s.stars - 1 } : s,
					),
				);
			}
		} catch {
			// Revert on error
			setSkills((prev) =>
				prev.map((s) =>
					s.id === skillId ? { ...s, stars: s.stars - 1 } : s,
				),
			);
		} finally {
			setStarring((prev) => {
				const next = new Set(prev);
				next.delete(skillId);
				return next;
			});
		}
	}

	const filteredAndSorted = useMemo(() => {
		let result = [...skills];

		// Search
		if (search.trim()) {
			const q = search.toLowerCase();
			result = result.filter(
				(s) =>
					s.name.toLowerCase().includes(q) ||
					(s.description?.toLowerCase().includes(q) ?? false) ||
					(s.author?.toLowerCase().includes(q) ?? false),
			);
		}

		// Filter
		if (trustFilter !== "all") {
			result = result.filter((s) => s.trustLevel === trustFilter);
		}

		// Sort
		switch (sort) {
			case "highlighted":
				result.sort((a, b) => {
					const ta = TRUST_ORDER[a.trustLevel] ?? 9;
					const tb = TRUST_ORDER[b.trustLevel] ?? 9;
					if (ta !== tb) return ta - tb;
					return (a.severityScore ?? 999) - (b.severityScore ?? 999);
				});
				break;
			case "stars":
				result.sort((a, b) => b.stars - a.stars);
				break;
			case "newest":
				result.sort(
					(a, b) =>
						new Date(b.createdAt).getTime() -
						new Date(a.createdAt).getTime(),
				);
				break;
			case "severity":
				result.sort(
					(a, b) =>
						(b.severityScore ?? -1) - (a.severityScore ?? -1),
				);
				break;
			case "latest-scanned":
				result.sort((a, b) => {
					const da = a.scannedAt
						? new Date(a.scannedAt).getTime()
						: 0;
					const db_ = b.scannedAt
						? new Date(b.scannedAt).getTime()
						: 0;
					return db_ - da;
				});
				break;
		}

		return result;
	}, [skills, search, trustFilter, sort]);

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
				<input
					type="text"
					value={search}
					onChange={(e) => setSearch(e.target.value)}
					placeholder="Search skills by name, description, or author..."
					className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#e8654a]/30 focus:border-[#e8654a] transition-colors"
				/>
			</div>

			{/* Filters */}
			<div className="flex flex-wrap gap-2 mb-6">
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
								{skills.filter(
									(s) => s.trustLevel === f.value,
								).length}
							</span>
						)}
					</button>
				))}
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
						{filteredAndSorted.length} skill
						{filteredAndSorted.length !== 1 ? "s" : ""}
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
			) : filteredAndSorted.length === 0 ? (
				<div className="text-center py-16 text-gray-400">
					{skills.length === 0 ? (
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
					) : (
						<p className="text-lg">
							No skills match your search and filters.
						</p>
					)}
				</div>
			) : view === "cards" ? (
				<div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
					{filteredAndSorted.map((skill) => (
						<SkillCard
							key={skill.slug}
							id={skill.id}
							slug={skill.slug}
							name={skill.name}
							description={skill.description ?? undefined}
							author={skill.author ?? undefined}
							trustLevel={skill.trustLevel}
							severityScore={skill.severityScore ?? undefined}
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
					{filteredAndSorted.map((skill) => (
						<SkillCard
							key={skill.slug}
							id={skill.id}
							slug={skill.slug}
							name={skill.name}
							description={skill.description ?? undefined}
							author={skill.author ?? undefined}
							trustLevel={skill.trustLevel}
							severityScore={skill.severityScore ?? undefined}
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
		</div>
	);
}
