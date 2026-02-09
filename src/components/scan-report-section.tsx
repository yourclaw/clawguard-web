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
	name: string;
	status: string;
	findingsCount: number;
	durationMs: number;
	message?: string;
	findings?: ScannerFinding[];
	logs?: string;
}

interface ScanReportSectionProps {
	durationMs: number;
	scannedAt: string;
	scanners: ScannerInfo[];
	filesAnalyzed: string[];
	rulesChecked: number;
	rulesByCategory: Record<string, number>;
}

export const SEVERITY_DOT: Record<string, string> = {
	critical: "bg-red-500",
	high: "bg-orange-500",
	medium: "bg-amber-500",
	low: "bg-blue-500",
	info: "bg-gray-400",
};

/**
 * Colorize a log line for GitHub Actions-style rendering.
 * Returns { text, className } for each line.
 */
export function classifyLogLine(line: string): { text: string; className: string } {
	if (line.startsWith("::error::")) {
		return {
			text: `✗ ${line.replace("::error::", "")}`,
			className: "text-red-400",
		};
	}
	if (line.startsWith("::warning::")) {
		return {
			text: `⚠ ${line.replace("::warning::", "")}`,
			className: "text-amber-400",
		};
	}
	if (line.startsWith("[") && line.includes("] $")) {
		return { text: line, className: "text-blue-400 font-semibold" };
	}
	if (line.startsWith("Process exited with code")) {
		const code = line.match(/code (\d+)/)?.[1];
		return {
			text: line,
			className: code === "0" ? "text-green-400" : "text-red-400",
		};
	}
	if (line.startsWith("Completed in")) {
		return { text: `✓ ${line}`, className: "text-green-400" };
	}
	return { text: line, className: "text-gray-300" };
}

export function ScanReportSection({
	durationMs,
	scannedAt,
	scanners,
	filesAnalyzed,
	rulesChecked,
	rulesByCategory,
}: ScanReportSectionProps) {
	return (
		<div className="space-y-4 mb-8">
			<h2 className="text-xl font-semibold text-gray-900">
				Scan Report
			</h2>

			{/* Quick stats bar */}
			<div className="rounded-xl border border-gray-200 bg-white">
				<div className="grid grid-cols-3 divide-x divide-gray-200">
					<div className="p-4 text-center">
						<div className="text-xs text-gray-500">Duration</div>
						<div className="text-lg font-bold text-gray-900">
							{(durationMs / 1000).toFixed(1)}s
						</div>
					</div>
					<div className="p-4 text-center">
						<div className="text-xs text-gray-500">Rules checked</div>
						<div className="text-lg font-bold text-gray-900">
							{rulesChecked}
						</div>
					</div>
					<div className="p-4 text-center">
						<div className="text-xs text-gray-500">Scanned at</div>
						<div className="text-sm font-medium text-gray-900 mt-0.5">
							{new Date(scannedAt).toLocaleString()}
						</div>
					</div>
				</div>
			</div>

			{/* Scanners breakdown — expandable per scanner */}
			{scanners.length > 0 && (
				<div className="rounded-xl border border-gray-200 bg-white">
					<div className="px-4 py-3 border-b border-gray-200">
						<h3 className="text-sm font-semibold text-gray-900">
							Scanners
							<span className="ml-2 text-xs font-normal text-gray-400">
								{scanners.filter((s) => s.status === "success").length}/{scanners.length} ran
							</span>
						</h3>
					</div>
					<div className="divide-y divide-gray-100">
						{scanners.map((s) => (
							<details key={s.name} className="group">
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
											{s.name}
										</span>
										<span className="text-xs text-gray-400 group-open:hidden">
											▸
										</span>
										<span className="text-xs text-gray-400 hidden group-open:inline">
											▾
										</span>
									</div>
									<div className="flex items-center gap-4 text-xs text-gray-500">
										{s.status === "success" ? (
											<>
												<span>
													{s.findingsCount} finding
													{s.findingsCount !== 1 ? "s" : ""}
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
														<span className="text-gray-400 mx-1">—</span>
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
											No findings — all checks passed.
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
														{s.name}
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

			{/* Files analyzed */}
			{filesAnalyzed.length > 0 && (
				<div className="rounded-xl border border-gray-200 bg-white">
					<div className="px-4 py-3 border-b border-gray-200">
						<h3 className="text-sm font-semibold text-gray-900">
							Files analyzed
						</h3>
					</div>
					<div className="px-4 py-3 flex flex-wrap gap-2">
						{filesAnalyzed.map((f) => (
							<span
								key={f}
								className="text-xs font-mono px-2 py-1 rounded bg-gray-50 border border-gray-200 text-gray-600"
							>
								{f}
							</span>
						))}
					</div>
				</div>
			)}

			{/* Rules coverage */}
			{rulesByCategory && Object.keys(rulesByCategory).length > 0 && (
				<div className="rounded-xl border border-gray-200 bg-white">
					<div className="px-4 py-3 border-b border-gray-200">
						<h3 className="text-sm font-semibold text-gray-900">
							Rules coverage
							<span className="ml-2 text-xs font-normal text-gray-400">
								{rulesChecked} patterns
							</span>
						</h3>
					</div>
					<div className="px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
						{Object.entries(rulesByCategory).map(([cat, count]) => (
							<div key={cat} className="text-center">
								<div className="text-lg font-bold text-gray-900">
									{count}
								</div>
								<div className="text-xs text-gray-500 capitalize">
									{cat.replace("-", " ")}
								</div>
							</div>
						))}
					</div>
				</div>
			)}
		</div>
	);
}
