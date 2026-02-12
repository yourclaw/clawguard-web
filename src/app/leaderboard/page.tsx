import Link from "next/link";
import {
	getDashboardStats,
	getTopStarredSkills,
	getMostSecureSkills,
	getRiskiestSkills,
} from "@/lib/queries";
import type { LeaderboardSkill } from "@/lib/queries";

// Revalidate every 60s — cached on Vercel CDN, refreshed in background
export const revalidate = 60;

function timeAgo(date: Date | null): string {
	if (!date) return "—";
	const diff = Date.now() - new Date(date).getTime();
	const mins = Math.floor(diff / 60_000);
	if (mins < 1) return "just now";
	if (mins < 60) return `${mins}m ago`;
	const hrs = Math.floor(mins / 60);
	if (hrs < 24) return `${hrs}h ago`;
	const days = Math.floor(hrs / 24);
	if (days < 30) return `${days}d ago`;
	const months = Math.floor(days / 30);
	return `${months}mo ago`;
}

function StatusDot({ status }: { status: string | null }) {
	const colors: Record<string, string> = {
		passed: "bg-green-500",
		warning: "bg-amber-500",
		failed: "bg-red-500",
		error: "bg-amber-400",
		blocked: "bg-red-700",
	};
	return (
		<span
			className={`inline-block w-2 h-2 rounded-full ${colors[status ?? ""] ?? "bg-gray-300"}`}
			title={status ?? "unscanned"}
		/>
	);
}

function RiskLabel({ score, status }: { score: number | null; status: string | null }) {
	if (status === "error") return <span className="text-amber-600 font-medium">Incomplete</span>;
	if (score === null) return <span className="text-gray-400">—</span>;
	if (score >= 70) return <span className="text-red-600 font-medium">Critical</span>;
	if (score >= 40) return <span className="text-orange-600 font-medium">High</span>;
	if (score >= 15) return <span className="text-amber-600 font-medium">Medium</span>;
	if (score > 0) return <span className="text-blue-600 font-medium">Low</span>;
	return <span className="text-green-600 font-medium">Clean</span>;
}

function LeaderboardTable({
	title,
	subtitle,
	skills,
	startRank = 1,
	metric,
}: {
	title: string;
	subtitle: string;
	skills: LeaderboardSkill[];
	startRank?: number;
	metric: "stars" | "risk" | "secure";
}) {
	if (skills.length === 0) {
		return (
			<div>
				<h2 className="text-lg font-semibold text-gray-900 mb-1">{title}</h2>
				<p className="text-sm text-gray-500 mb-4">{subtitle}</p>
				<div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-400">
					No data yet
				</div>
			</div>
		);
	}

	return (
		<div>
			<h2 className="text-lg font-semibold text-gray-900 mb-1">{title}</h2>
			<p className="text-sm text-gray-500 mb-4">{subtitle}</p>
			<div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
				{skills.map((skill, i) => {
					const rank = startRank + i;
					return (
						<Link
							key={skill.slug}
							href={`/skills/${skill.slug}`}
							className="flex items-center gap-4 px-5 py-3.5 hover:bg-gray-50 transition-colors border-b border-gray-100 last:border-b-0"
						>
							{/* Rank */}
							<span className="text-sm font-medium text-gray-400 w-6 text-right shrink-0">
								{rank}.
							</span>

							{/* Status dot */}
							<StatusDot status={skill.scanStatus} />

							{/* Name + author */}
							<div className="min-w-0 flex-1">
								<div className="text-sm font-semibold text-gray-900 truncate">
									{skill.name}
								</div>
								{skill.author && skill.author !== "unknown" && (
									<div className="text-xs text-gray-400">
										by {skill.author}
									</div>
								)}
							</div>

							{/* Metric */}
							<div className="text-right shrink-0">
								{metric === "stars" && (
									<>
										<div className="text-sm font-semibold text-gray-900">
											{skill.stars} stars
										</div>
										<div className="text-xs text-gray-400">
											{skill.totalFindings} finding{skill.totalFindings !== 1 ? "s" : ""}
										</div>
									</>
								)}
								{metric === "secure" && (
									<>
										<div className="text-sm">
											<RiskLabel score={skill.severityScore} status={skill.scanStatus} />
										</div>
										<div className="text-xs text-gray-400">
											{timeAgo(skill.scannedAt)}
										</div>
									</>
								)}
								{metric === "risk" && (
									<>
										<div className="text-sm font-semibold text-red-600">
											{skill.totalFindings} finding{skill.totalFindings !== 1 ? "s" : ""}
										</div>
										<div className="text-xs text-gray-400">
											score: {skill.severityScore ?? "—"}
										</div>
									</>
								)}
							</div>
						</Link>
					);
				})}
			</div>
		</div>
	);
}

export default async function LeaderboardPage() {
	const [stats, topStarred, mostSecure, riskiest] = await Promise.all([
		getDashboardStats(),
		getTopStarredSkills(10),
		getMostSecureSkills(10),
		getRiskiestSkills(10),
	]);

	const { total, byTrustLevel, byScanStatus } = stats;
	const scanned = total - (byTrustLevel.unscanned ?? 0);
	const passed = byScanStatus.passed ?? 0;
	const warning = byScanStatus.warning ?? 0;
	const failed = (byScanStatus.failed ?? 0) + (byScanStatus.error ?? 0);
	const passRate = scanned > 0 ? Math.round((passed / scanned) * 100) : 0;

	return (
		<div className="max-w-6xl mx-auto px-4 py-12">
			{/* Header */}
			<div className="flex items-center gap-3 mb-2">
				<svg className="w-7 h-7 text-gray-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
					<path strokeLinecap="round" strokeLinejoin="round" d="M16.5 18.75h-9m9 0a3 3 0 013 3h-15a3 3 0 013-3m9 0v-3.375c0-.621-.503-1.125-1.125-1.125h-.871M7.5 18.75v-3.375c0-.621.504-1.125 1.125-1.125h.872m5.007 0H9.497m5.007 0a7.454 7.454 0 01-.982-3.172M9.497 14.25a7.454 7.454 0 00.981-3.172M5.25 4.236c-.982.143-1.954.317-2.916.52A6.003 6.003 0 007.73 9.728M5.25 4.236V4.5c0 2.108.966 3.99 2.48 5.228M5.25 4.236V2.721C7.456 2.41 9.71 2.25 12 2.25c2.291 0 4.545.16 6.75.47v1.516M18.75 4.236c.982.143 1.954.317 2.916.52A6.003 6.003 0 0016.27 9.728M18.75 4.236V4.5c0 2.108-.966 3.99-2.48 5.228M18.75 4.236V2.721M16.27 9.728a7.01 7.01 0 01-4.27 1.453 7.01 7.01 0 01-4.27-1.453M16.27 9.728l.97 4.522M7.73 9.728l-.97 4.522" />
				</svg>
				<h1 className="text-3xl font-bold text-gray-900">
					Leaderboard
				</h1>
			</div>
			<p className="text-gray-500 mb-8">
				Compare skills across the OpenClaw ecosystem
			</p>

			{/* Stats row */}
			<div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-10">
				{[
					{ label: "Total Skills", value: total.toLocaleString(), color: "text-gray-900", href: "/skills" },
					{ label: "Scanned", value: scanned.toLocaleString(), color: "text-blue-600", href: "/skills?trust=scanned" },
					{ label: "Passed", value: passed.toLocaleString(), color: "text-green-600", href: "/skills?status=passed" },
					{ label: "Warnings", value: warning.toLocaleString(), color: "text-amber-600", href: "/skills?status=warning" },
					{ label: "Failed", value: failed.toLocaleString(), color: "text-red-600", href: "/skills?status=failed" },
				].map((s) => (
					<Link
						key={s.label}
						href={s.href}
						className="p-4 rounded-xl border border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm transition-all"
					>
						<div className="text-xs text-gray-500 uppercase tracking-wide">
							{s.label}
						</div>
						<div className={`text-2xl font-bold mt-0.5 ${s.color}`}>
							{s.value}
						</div>
					</Link>
				))}
			</div>

			{/* Pass rate bar */}
			<div className="rounded-xl border border-gray-200 bg-white p-5 mb-10">
				<div className="flex justify-between text-sm mb-2">
					<span className="text-gray-700 font-medium">Scan Pass Rate</span>
					<span className="text-green-600 font-semibold">{passRate}%</span>
				</div>
				<div className="w-full bg-gray-100 rounded-full h-3 overflow-hidden flex">
					{scanned > 0 && (
						<>
							<div
								className="h-3 bg-green-500 transition-all"
								style={{ width: `${(passed / scanned) * 100}%` }}
								title={`Passed: ${passed}`}
							/>
							<div
								className="h-3 bg-amber-400 transition-all"
								style={{ width: `${(warning / scanned) * 100}%` }}
								title={`Warning: ${warning}`}
							/>
							<div
								className="h-3 bg-red-500 transition-all"
								style={{ width: `${(failed / scanned) * 100}%` }}
								title={`Failed: ${failed}`}
							/>
						</>
					)}
				</div>
				<div className="flex gap-4 mt-2 text-xs text-gray-400">
					<span className="flex items-center gap-1">
						<span className="w-2 h-2 rounded-full bg-green-500 inline-block" /> Passed
					</span>
					<span className="flex items-center gap-1">
						<span className="w-2 h-2 rounded-full bg-amber-400 inline-block" /> Warning
					</span>
					<span className="flex items-center gap-1">
						<span className="w-2 h-2 rounded-full bg-red-500 inline-block" /> Failed
					</span>
				</div>
			</div>

			{/* Leaderboard tables — two-column layout */}
			<div className="grid md:grid-cols-2 gap-8 mb-10">
				<LeaderboardTable
					title="Most Secure"
					subtitle="Lowest severity and fewest findings"
					skills={mostSecure}
					metric="secure"
				/>
				<LeaderboardTable
					title="Highest Risk"
					subtitle="Skills with the most security findings"
					skills={riskiest}
					metric="risk"
				/>
			</div>

			{/* Most Popular — full width */}
			<LeaderboardTable
				title="Most Popular"
				subtitle="Top starred skills in the ecosystem"
				skills={topStarred}
				metric="stars"
			/>
		</div>
	);
}
