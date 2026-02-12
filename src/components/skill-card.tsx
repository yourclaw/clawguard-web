import Link from "next/link";
import { TrustBadge } from "./trust-badge";
import { SeverityScore } from "./severity-indicator";

function timeAgo(dateStr: string): string {
	const diff = Date.now() - new Date(dateStr).getTime();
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

interface SkillCardProps {
	id: string;
	slug: string;
	name: string;
	description?: string;
	author?: string;
	trustLevel: "verified" | "scanned" | "unscanned" | "blocked";
	severityScore?: number;
	scanStatus?: string;
	findingsCount?: {
		critical?: number;
		high?: number;
		medium?: number;
		low?: number;
	};
	lastScannedAt?: string;
	stars: number;
	mode?: "card" | "list";
	onStar?: (id: string) => void;
	isStarring?: boolean;
}

function StarButton({
	stars,
	onClick,
	disabled,
}: {
	stars: number;
	onClick: (e: React.MouseEvent) => void;
	disabled?: boolean;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			className="flex items-center gap-1 text-xs px-2 py-1 rounded border border-gray-200 text-gray-500 hover:text-amber-500 hover:border-amber-300 transition-colors disabled:opacity-50"
			title="Star this skill"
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
					d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z"
				/>
			</svg>
			{stars > 0 && <span>{stars}</span>}
		</button>
	);
}

export function SkillCard({
	id,
	slug,
	name,
	description,
	author,
	trustLevel,
	severityScore,
	scanStatus,
	findingsCount,
	lastScannedAt,
	stars,
	mode = "card",
	onStar,
	isStarring,
}: SkillCardProps) {
	const displayAuthor = author && author !== "unknown" ? author : undefined;
	const totalFindings =
		(findingsCount?.critical ?? 0) +
		(findingsCount?.high ?? 0) +
		(findingsCount?.medium ?? 0) +
		(findingsCount?.low ?? 0);

	function handleStar(e: React.MouseEvent) {
		e.preventDefault();
		e.stopPropagation();
		onStar?.(id);
	}

	if (mode === "list") {
		return (
			<Link
				href={`/skills/${slug}`}
				className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white px-5 py-3 hover:border-gray-300 hover:shadow-sm transition-all"
			>
				<TrustBadge level={trustLevel} />

				<div className="min-w-0 flex-1">
					<h3 className="text-sm font-semibold text-gray-900 truncate">
						{name}
					</h3>
					{description && (
						<p className="text-xs text-gray-500 truncate mt-0.5">
							{description}
						</p>
					)}
				</div>

				<div className="flex items-center gap-4 text-xs text-gray-400 shrink-0">
					{severityScore != null && (
						<SeverityScore score={severityScore} scanStatus={scanStatus} />
					)}
					<span>
						{totalFindings} finding
						{totalFindings !== 1 ? "s" : ""}
					</span>
					<span title={lastScannedAt ? new Date(lastScannedAt).toLocaleString() : undefined}>
						{lastScannedAt ? timeAgo(lastScannedAt) : "Not scanned"}
					</span>
					{displayAuthor && <span>{displayAuthor}</span>}
					{onStar && (
						<StarButton
							stars={stars}
							onClick={handleStar}
							disabled={isStarring}
						/>
					)}
				</div>
			</Link>
		);
	}

	return (
		<Link
			href={`/skills/${slug}`}
			className="block rounded-xl border border-gray-200 bg-white p-5 hover:border-gray-300 hover:shadow-sm transition-all"
		>
			<div className="flex items-start justify-between">
				<TrustBadge level={trustLevel} />
				{onStar && (
					<StarButton
						stars={stars}
						onClick={handleStar}
						disabled={isStarring}
					/>
				)}
			</div>

			<h3 className="text-base font-semibold text-gray-900 mt-3">
				{name}
			</h3>

			{description && (
				<p className="text-sm text-gray-500 mt-1.5 line-clamp-2">
					{description}
				</p>
			)}

			<div className="flex items-center gap-1.5 mt-4 text-xs text-gray-400">
				{severityScore != null && (
					<>
						<SeverityScore score={severityScore} scanStatus={scanStatus} />
						<span className="mx-1">&middot;</span>
					</>
				)}
				{totalFindings > 0 ? (
					<span>
						{totalFindings} finding{totalFindings !== 1 ? "s" : ""}
					</span>
				) : (
					severityScore != null && <span>0 findings</span>
				)}
				{displayAuthor && (
					<>
						<span className="mx-1">&middot;</span>
						<span>{displayAuthor}</span>
					</>
				)}
			</div>

			{/* Last scanned — always visible */}
			<div className="mt-2 text-xs text-gray-400">
				{lastScannedAt ? (
					<span title={new Date(lastScannedAt).toLocaleString()}>
						Scanned {timeAgo(lastScannedAt)}
					</span>
				) : (
					<span>Not scanned yet</span>
				)}
			</div>
		</Link>
	);
}
