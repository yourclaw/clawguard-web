type Severity = "critical" | "high" | "medium" | "low" | "info";

const SEVERITY_CONFIG: Record<
	Severity,
	{ label: string; color: string; bg: string }
> = {
	critical: {
		label: "Critical",
		color: "text-red-700",
		bg: "bg-red-50 border-red-200",
	},
	high: {
		label: "High",
		color: "text-orange-700",
		bg: "bg-orange-50 border-orange-200",
	},
	medium: {
		label: "Medium",
		color: "text-amber-700",
		bg: "bg-amber-50 border-amber-200",
	},
	low: {
		label: "Low",
		color: "text-blue-700",
		bg: "bg-blue-50 border-blue-200",
	},
	info: {
		label: "Info",
		color: "text-gray-600",
		bg: "bg-gray-100 border-gray-200",
	},
};

export function SeverityIndicator({ severity }: { severity: Severity }) {
	const config = SEVERITY_CONFIG[severity] ?? SEVERITY_CONFIG.info;
	return (
		<span
			className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${config.bg} ${config.color}`}
		>
			{config.label}
		</span>
	);
}

export function SeverityScore({ score, scanStatus }: { score: number; scanStatus?: string }) {
	let color = "text-green-600";
	let label = "Clean";

	if (scanStatus === "error") {
		color = "text-amber-600";
		label = "Incomplete";
	} else if (score >= 70) {
		color = "text-red-600";
		label = "Critical";
	} else if (score >= 40) {
		color = "text-orange-600";
		label = "High Risk";
	} else if (score >= 15) {
		color = "text-amber-600";
		label = "Medium Risk";
	} else if (score > 0) {
		color = "text-blue-600";
		label = "Low Risk";
	}

	return (
		<span className={`font-semibold ${color}`}>
			{label}
		</span>
	);
}
