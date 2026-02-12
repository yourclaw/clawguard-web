import Link from "next/link";
import { SeverityScore } from "@/components/severity-indicator";
import { classifyLogLine, SEVERITY_DOT } from "@/components/scan-report-section";

const SCAN_STATUS_CONFIG: Record<
	string,
	{ label: string; color: string; bg: string }
> = {
	pending: {
		label: "Pending",
		color: "text-amber-700",
		bg: "bg-amber-50 border-amber-200",
	},
	scanning: {
		label: "Scanning",
		color: "text-blue-700",
		bg: "bg-blue-50 border-blue-200",
	},
	passed: {
		label: "Passed",
		color: "text-green-700",
		bg: "bg-green-50 border-green-200",
	},
	warning: {
		label: "Warning",
		color: "text-amber-700",
		bg: "bg-amber-50 border-amber-200",
	},
	failed: {
		label: "Failed",
		color: "text-red-700",
		bg: "bg-red-50 border-red-200",
	},
	error: {
		label: "Error",
		color: "text-red-700",
		bg: "bg-red-50 border-red-200",
	},
};

interface ScannerFinding {
	id: string;
	severity: string;
	category: string;
	message: string;
	filePath?: string;
	lineNumber?: number;
	evidence?: string;
}

interface ScannerInfo {
	scanner: string;
	status: string;
	findings: ScannerFinding[];
	durationMs: number;
	message?: string;
	logs?: string;
}

interface ScanHistoryVersion {
	id: string;
	version: string;
	commitSha: string | null;
	scanStatus: string;
	severityScore: number | null;
	findingsCount: Record<string, number> | null;
	scanReport: Record<string, unknown> | null;
	scannedAt: Date | null;
	createdAt: Date;
}

interface PaginationInfo {
	page: number;
	totalPages: number;
	hasNext: boolean;
	hasPrev: boolean;
	totalCount: number;
}

interface ScanHistorySectionProps {
	slug: string;
	versions: ScanHistoryVersion[];
	pagination: PaginationInfo;
}

export function ScanHistorySection({
	slug,
	versions,
	pagination,
}: ScanHistorySectionProps) {
	if (versions.length === 0 && pagination.page === 1) {
		return null;
	}

	return (
		<div className="mt-8">
			<div className="flex items-center justify-between mb-4">
				<h2 className="text-xl font-semibold text-gray-900">
					Scan History
					<span className="ml-2 text-sm font-normal text-gray-400">
						{pagination.totalCount} scan
						{pagination.totalCount !== 1 ? "s" : ""}
					</span>
				</h2>
			</div>

			<div className="space-y-3">
				{versions.map((v) => {
					const statusConfig =
						SCAN_STATUS_CONFIG[v.scanStatus] ??
						SCAN_STATUS_CONFIG.pending;
					const fc = (v.findingsCount ?? {}) as Record<
						string,
						number
					>;
					const totalFindings =
						(fc.critical ?? 0) +
						(fc.high ?? 0) +
						(fc.medium ?? 0) +
						(fc.low ?? 0) +
						(fc.info ?? 0);

					// Extract scanners from the scan report
					const scanners = (v.scanReport?.scanners ?? []) as ScannerInfo[];

					return (
						<details
							key={v.id}
							className="rounded-xl border border-gray-200 bg-white group"
						>
							<summary className="p-4 cursor-pointer hover:bg-gray-50 transition-colors list-none">
								<div className="flex items-center justify-between">
									<div className="flex items-center gap-3">
										{/* Expand indicator */}
										<span className="text-xs text-gray-400 group-open:hidden">
											▸
										</span>
										<span className="text-xs text-gray-400 hidden group-open:inline">
											▾
										</span>

										{/* Status badge */}
										<span
											className={`text-xs px-2 py-0.5 rounded-full border ${statusConfig.bg} ${statusConfig.color}`}
										>
											{statusConfig.label}
										</span>

										{/* Version */}
										{v.version && v.version !== "unknown" && (
											<span className="font-mono text-sm font-medium text-gray-900">
												v{v.version}
											</span>
										)}

										{/* Commit SHA (truncated) */}
										{v.commitSha && (
											<span className="font-mono text-xs text-gray-400">
												{v.commitSha.slice(0, 7)}
											</span>
										)}
									</div>

									<div className="flex items-center gap-4 text-xs text-gray-500">
										{/* Severity score */}
										{v.severityScore != null && (
											<span className="hidden sm:inline">
												<SeverityScore
													score={v.severityScore}
													scanStatus={v.scanStatus}
												/>
											</span>
										)}

										{/* Findings count */}
										<span>
											{totalFindings} finding
											{totalFindings !== 1 ? "s" : ""}
										</span>

										{/* Scanned date */}
										<span
											className="hidden sm:inline"
											title={
												v.scannedAt
													? new Date(v.scannedAt).toISOString()
													: undefined
											}
										>
											{v.scannedAt
												? new Date(
														v.scannedAt,
													).toLocaleDateString()
												: "Pending"}
										</span>
									</div>
								</div>
							</summary>

							{/* Expanded detail */}
							<div className="px-4 pb-4 border-t border-gray-100">
								{/* Severity breakdown grid */}
								<div className="grid grid-cols-5 gap-3 mt-3">
									{(
										[
											"critical",
											"high",
											"medium",
											"low",
											"info",
										] as const
									).map((sev) => (
										<div
											key={sev}
											className="text-center p-2 rounded-lg bg-gray-50"
										>
											<div className="text-lg font-bold text-gray-900">
												{fc[sev] ?? 0}
											</div>
											<div className="text-xs text-gray-500 capitalize">
												{sev}
											</div>
										</div>
									))}
								</div>

								{/* Scanner details from scan report */}
								{scanners.length > 0 && (
									<div className="mt-4 rounded-xl border border-gray-200">
										<div className="px-4 py-3 border-b border-gray-200">
											<h4 className="text-sm font-semibold text-gray-900">
												Scanners
												<span className="ml-2 text-xs font-normal text-gray-400">
													{scanners.filter((s) => s.status === "success").length}/{scanners.length} ran
												</span>
											</h4>
										</div>
										<div className="divide-y divide-gray-100">
											{scanners.map((s) => (
												<details key={s.scanner} className="group/scanner">
													<summary className="px-4 py-2.5 flex items-center justify-between cursor-pointer hover:bg-gray-50 transition-colors">
														<div className="flex items-center gap-2">
															<span
																className={`w-2 h-2 rounded-full ${
																	s.status === "success"
																		? "bg-green-500"
																		: s.status === "skipped"
																			? "bg-gray-300"
																			: "bg-red-500"
																}`}
															/>
															<span className="text-sm font-mono text-gray-700">
																{s.scanner}
															</span>
															<span className="text-xs text-gray-400 group-open/scanner:hidden">
																▸
															</span>
															<span className="text-xs text-gray-400 hidden group-open/scanner:inline">
																▾
															</span>
														</div>
														<div className="flex items-center gap-4 text-xs text-gray-500">
															{s.status === "success" ? (
																<>
																	<span>
																		{s.findings.length} finding
																		{s.findings.length !== 1 ? "s" : ""}
																	</span>
																	<span>{s.durationMs}ms</span>
																</>
															) : (
																<span className="text-gray-400 italic">
																	{s.status === "skipped"
																		? s.message || "not available"
																		: s.status}
																</span>
															)}
														</div>
													</summary>

													{/* Expanded scanner detail */}
													<div className="px-4 pb-3 border-t border-gray-50">
														{/* Status message */}
														{s.message && (
															<div className="mt-2 text-xs text-gray-500 font-mono bg-gray-50 px-3 py-2 rounded">
																{s.message}
															</div>
														)}

														{/* Per-scanner findings */}
														{s.findings && s.findings.length > 0 ? (
															<div className="mt-2 space-y-1.5">
																{s.findings.map((f, i) => (
																	<div
																		key={`${f.id}-${i}`}
																		className="flex items-start gap-2 text-xs"
																	>
																		<span
																			className={`w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0 ${
																				SEVERITY_DOT[f.severity] ?? "bg-gray-400"
																			}`}
																		/>
																		<div className="min-w-0">
																			<span className="font-mono text-gray-500">
																				{f.id}
																			</span>
																			<span className="text-gray-400 mx-1">&mdash;</span>
																			<span className="text-gray-700">
																				{f.message}
																			</span>
																			{f.filePath && (
																				<span className="text-gray-400 ml-1 font-mono">
																					({f.filePath}
																					{f.lineNumber
																						? `:${f.lineNumber}`
																						: ""}
																					)
																				</span>
																			)}
																		</div>
																	</div>
																))}
															</div>
														) : s.status === "success" ? (
															<div className="mt-2 text-xs text-gray-400 italic">
																No findings &mdash; all checks passed.
															</div>
														) : null}

														{/* Scanner logs — GitHub Actions style */}
														{s.logs && (
															<details className="mt-3">
																<summary className="text-xs text-gray-500 cursor-pointer hover:text-gray-700 flex items-center gap-1.5 select-none">
																	<svg
																		className="w-3.5 h-3.5 transition-transform group-open:rotate-90"
																		fill="none"
																		viewBox="0 0 24 24"
																		stroke="currentColor"
																		strokeWidth={2}
																	>
																		<path
																			strokeLinecap="round"
																			strokeLinejoin="round"
																			d="M8 9l4-4 4 4m0 6l-4 4-4-4"
																		/>
																	</svg>
																	<span className="font-mono">View logs</span>
																</summary>
																<div className="mt-2 rounded-lg bg-[#0d1117] border border-[#30363d] overflow-hidden">
																	<div className="px-3 py-1.5 bg-[#161b22] border-b border-[#30363d] flex items-center gap-2">
																		<span
																			className={`w-2 h-2 rounded-full ${
																				s.status === "success"
																					? "bg-green-500"
																					: s.status === "skipped"
																						? "bg-gray-500"
																						: "bg-red-500"
																			}`}
																		/>
																		<span className="text-xs font-mono text-gray-400">
																			{s.scanner}
																		</span>
																		<span className="ml-auto text-xs font-mono text-gray-500">
																			{s.durationMs}ms
																		</span>
																	</div>
																	<pre className="p-3 text-xs font-mono leading-5 overflow-x-auto max-h-80 overflow-y-auto">
																		{s.logs.split("\n").map((line, i) => {
																			const { text, className } =
																				classifyLogLine(line);
																			return (
																				<div key={i} className="flex hover:bg-[#161b22]">
																					<span className="text-gray-600 select-none w-8 text-right pr-3 flex-shrink-0">
																						{i + 1}
																					</span>
																					<span className={className}>
																						{text}
																					</span>
																				</div>
																			);
																		})}
																	</pre>
																</div>
															</details>
														)}
													</div>
												</details>
											))}
										</div>
									</div>
								)}

								{v.scannedAt && (
									<p
										className="text-xs text-gray-400 mt-3"
										title={new Date(v.scannedAt).toISOString()}
									>
										Scanned:{" "}
										{new Date(
											v.scannedAt,
										).toLocaleString()}
									</p>
								)}
							</div>
						</details>
					);
				})}
			</div>

			{/* Pagination */}
			{pagination.totalPages > 1 && (
				<div className="flex items-center justify-between mt-6">
					<div className="text-xs text-gray-400">
						Page {pagination.page} of {pagination.totalPages}
					</div>
					<div className="flex gap-2">
						{pagination.hasPrev ? (
							<Link
								href={`/skills/${slug}?page=${pagination.page - 1}`}
								className="text-xs px-3 py-1.5 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors"
							>
								Previous
							</Link>
						) : (
							<span className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-300 cursor-not-allowed">
								Previous
							</span>
						)}
						{pagination.hasNext ? (
							<Link
								href={`/skills/${slug}?page=${pagination.page + 1}`}
								className="text-xs px-3 py-1.5 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 transition-colors"
							>
								Next
							</Link>
						) : (
							<span className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-300 cursor-not-allowed">
								Next
							</span>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
