type TrustLevel = "verified" | "scanned" | "unscanned" | "blocked";

const TRUST_CONFIG: Record<
	TrustLevel,
	{ label: string; color: string; bg: string; dot: string }
> = {
	verified: {
		label: "Verified",
		color: "text-green-700",
		bg: "bg-green-50 border-green-200",
		dot: "bg-green-500",
	},
	scanned: {
		label: "Scanned",
		color: "text-blue-700",
		bg: "bg-blue-50 border-blue-200",
		dot: "bg-blue-500",
	},
	unscanned: {
		label: "Unscanned",
		color: "text-amber-700",
		bg: "bg-amber-50 border-amber-200",
		dot: "bg-amber-500",
	},
	blocked: {
		label: "Blocked",
		color: "text-red-700",
		bg: "bg-red-50 border-red-200",
		dot: "bg-red-500",
	},
};

export function TrustBadge({ level }: { level: TrustLevel }) {
	const config = TRUST_CONFIG[level] ?? TRUST_CONFIG.unscanned;
	return (
		<span
			className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${config.bg} ${config.color}`}
		>
			<span className="relative flex h-2 w-2">
				<span
					className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${config.dot}`}
				/>
				<span
					className={`relative inline-flex rounded-full h-2 w-2 ${config.dot}`}
				/>
			</span>
			{config.label}
		</span>
	);
}
