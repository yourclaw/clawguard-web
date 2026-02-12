import { redirect, notFound } from "next/navigation";
import { TrustBadge } from "@/components/trust-badge";
import {
	SeverityIndicator,
	SeverityScore,
} from "@/components/severity-indicator";
import { ScanReportSection } from "@/components/scan-report-section";
import { RescanButton } from "@/components/rescan-button";
import { ScanHistorySection } from "@/components/scan-history-section";
import { AutoRefresh } from "@/components/auto-refresh";
import { AdminToolbar } from "@/components/admin-toolbar";
import { CommentsSection } from "@/components/comments-section";
import { getSkillWithLatestScan, getSkillScanHistory, getSkillQueueStatus, getSkillByUnscopedSlug, getSkillComments } from "@/lib/queries";
import { getRulesInfo } from "@/lib/scanner-client";
import { requireAuth } from "@/lib/auth";

// Revalidate every 30s — skill pages change infrequently but are viewed often
export const revalidate = 30;

export default async function SkillDetailPage({
	params,
	searchParams,
}: {
	params: Promise<{ slug: string[] }>;
	searchParams: Promise<{ page?: string }>;
}) {
	const { slug: segments } = await params;
	const { page: pageParam } = await searchParams;

	// Resolve slug from path segments
	let slug: string;

	if (segments.length === 2) {
		// Scoped format: /skills/author/skill-name
		slug = `${segments[0]}/${segments[1]}`;
	} else if (segments.length === 1) {
		// Legacy or unscoped format: /skills/wed or /skills/search-xepv0
		const skill = await getSkillByUnscopedSlug(segments[0]);
		if (skill) {
			// If the skill has a scoped slug (contains "/"), redirect to the canonical URL
			if (skill.slug.includes("/")) {
				redirect(`/skills/${skill.slug}`);
			}
			// Otherwise render the unscoped skill directly (pre-migration)
			slug = skill.slug;
		} else {
			notFound();
		}
	} else {
		notFound();
	}

	const page = Math.max(1, parseInt(pageParam ?? "1", 10) || 1);
	const data = await getSkillWithLatestScan(slug);

	if (!data) {
		notFound();
	}

	const { skill, latestVersion, findings } = data;

	// Check auth state (non-blocking — page works without auth)
	let isAdmin = false;
	let isSignedIn = false;
	let currentUserId: string | null = null;
	try {
		const authResult = await requireAuth();
		if (!("error" in authResult)) {
			isSignedIn = true;
			currentUserId = authResult.userId;
			if (authResult.role === "admin") isAdmin = true;
		}
	} catch {
		// Auth unavailable — not signed in
	}

	// Fetch paginated scan history, queue status, and comments in parallel
	const [scanHistory, queueStatus, commentsData] = await Promise.all([
		getSkillScanHistory(skill.id, page),
		getSkillQueueStatus(skill.id),
		getSkillComments(skill.id),
	]);

	// Extract scan report data from the stored JSON
	const scanReport = latestVersion?.scanReport as Record<string, unknown> | null;
	const reportScanners = (scanReport?.scanners ?? []) as Array<{
		scanner: string;
		status: string;
		findings: unknown[];
		durationMs: number;
		message?: string;
		logs?: string;
	}>;
	const reportSkill = (scanReport?.skill ?? {}) as Record<string, unknown>;
	const filesAnalyzed = [
		reportSkill.filePath
			? String(reportSkill.filePath).split("/").pop()
			: null,
		...((reportSkill.scriptFiles as string[]) ?? []).map(
			(f: string) => f.split("/").pop(),
		),
	].filter(Boolean) as string[];

	// Get current rules info to detect staleness
	const rulesInfo = getRulesInfo();

	// Determine if scan is stale
	const scanRulesChecked = scanReport?.rulesChecked as number | undefined;
	const isStale =
		scanRulesChecked != null && scanRulesChecked !== rulesInfo.total;

	const severityBorderColor: Record<string, string> = {
		critical: "border-l-red-500",
		high: "border-l-orange-500",
		medium: "border-l-amber-500",
		low: "border-l-blue-500",
		info: "border-l-gray-400",
	};

	const scanUrl = skill.clawhubUrl ?? skill.githubUrl;

	return (
		<div className="max-w-4xl mx-auto px-4 py-12">
			<div className="flex items-start justify-between gap-4 mb-8">
				<div>
					<h1 className="text-3xl font-bold text-gray-900">
						{skill.name}
					</h1>
					{(skill.author && skill.author !== "unknown") || (skill.latestVersion && skill.latestVersion !== "unknown") ? (
					<p className="text-gray-500 mt-1">
						{skill.author && skill.author !== "unknown" && <>by {skill.author}</>}
						{skill.author && skill.author !== "unknown" && skill.latestVersion && skill.latestVersion !== "unknown" && <> &middot; </>}
						{skill.latestVersion && skill.latestVersion !== "unknown" && <>v{skill.latestVersion}</>}
					</p>
				) : null}
					{skill.description && (
						<p className="text-gray-600 mt-2">
							{skill.description}
						</p>
					)}
				</div>
				<div className="flex items-center gap-3">
					<TrustBadge level={skill.trustLevel} />
				</div>
			</div>

			{/* Admin toolbar — only visible to admins */}
			{isAdmin && (
				<AdminToolbar skillId={skill.id} currentTrustLevel={skill.trustLevel} />
			)}

			{/* Queue status banner — auto-refreshes until scan completes */}
			{queueStatus && (
				<>
				<AutoRefresh intervalMs={8000} />
				<div className="mb-6 p-4 rounded-xl border border-blue-200 bg-blue-50 flex items-center gap-3">
					<div className="relative flex h-3 w-3 shrink-0">
						<span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
						<span className="relative inline-flex rounded-full h-3 w-3 bg-blue-500" />
					</div>
					<div>
						<div className="text-sm font-medium text-blue-800">
							{queueStatus.status === "processing" ? "Scan in progress" : "Scan queued"}
						</div>
						<p className="text-xs text-blue-600 mt-0.5">
							{queueStatus.status === "processing"
								? "This skill is currently being scanned. Results will appear shortly."
								: "This skill is waiting in the scan queue. It will be processed soon."}
						</p>
					</div>
				</div>
				</>
			)}

			{/* Stale scan warning */}
			{isStale && !queueStatus && (
				<div className="mb-6 p-4 rounded-xl border border-amber-200 bg-amber-50 flex items-center justify-between">
					<div>
						<div className="text-sm font-medium text-amber-800">
							Scan outdated
						</div>
						<p className="text-xs text-amber-600 mt-0.5">
							Rules have been updated since this scan ({scanRulesChecked} → {rulesInfo.total} patterns). Results may be incomplete.
						</p>
					</div>
					{scanUrl && (
						<RescanButton url={scanUrl} slug={slug} skillId={skill.id} initialQueued />
					)}
				</div>
			)}

			<div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
				<div className="p-4 rounded-xl border border-gray-200 bg-white">
					<div className="text-sm text-gray-500">Risk</div>
					<div className="text-xl mt-1">
						{latestVersion ? (
							<SeverityScore score={latestVersion.severityScore ?? 0} scanStatus={latestVersion.scanStatus} />
						) : (
							<span className="text-gray-400 font-semibold">—</span>
						)}
					</div>
				</div>
				<div className="p-4 rounded-xl border border-gray-200 bg-white">
					<div className="text-sm text-gray-500">Status</div>
					<div className="text-lg mt-1 font-medium capitalize text-gray-900">
						{latestVersion?.scanStatus ?? "Unscanned"}
					</div>
				</div>
				<div className="p-4 rounded-xl border border-gray-200 bg-white">
					<div className="text-sm text-gray-500">Findings</div>
					<div className="text-2xl mt-1 font-bold text-gray-900">
						{latestVersion ? findings.length : "—"}
					</div>
				</div>
				<div className="p-4 rounded-xl border border-gray-200 bg-white">
					<div className="text-sm text-gray-500">Last Scanned</div>
					<div
						className="text-sm mt-1 text-gray-700"
						title={
							latestVersion?.scannedAt
								? new Date(latestVersion.scannedAt).toISOString()
								: undefined
						}
					>
						{latestVersion?.scannedAt
							? new Date(
									latestVersion.scannedAt,
								).toLocaleDateString()
							: "Never"}
					</div>
				</div>
			</div>

			{(skill.githubUrl || skill.clawhubUrl) && (
				<div className="flex items-center gap-4 mb-8">
					{skill.clawhubUrl && (
						<a
							href={skill.clawhubUrl}
							target="_blank"
							rel="noopener noreferrer"
							className="text-[#e8654a] hover:underline text-sm"
						>
							View on ClawHub →
						</a>
					)}
					{skill.githubUrl && (
						<a
							href={skill.githubUrl}
							target="_blank"
							rel="noopener noreferrer"
							className="text-gray-500 hover:text-gray-700 hover:underline text-sm"
						>
							View on GitHub →
						</a>
					)}
					{scanUrl && !isStale && (
						<RescanButton url={scanUrl} slug={slug} skillId={skill.id} initialQueued={!!queueStatus} />
					)}
				</div>
			)}

			{/* ── Discussion ── */}
			<CommentsSection
				skillId={skill.id}
				initialComments={commentsData.comments.map((c) => ({
					...c,
					parentId: c.parentId ?? null,
					replyCount: c.replyCount,
					createdAt: c.createdAt.toISOString(),
					updatedAt: c.updatedAt?.toISOString() ?? null,
				}))}
				initialPagination={commentsData.pagination}
				isSignedIn={isSignedIn}
				currentUserId={currentUserId}
				isAdmin={isAdmin}
			/>

			{/* ── Scan Report Transparency ── */}
			{scanReport && (
				<ScanReportSection
					durationMs={scanReport.durationMs as number}
					scannedAt={scanReport.scannedAt as string}
					scanners={reportScanners.map((s) => ({
						name: s.scanner,
						status: s.status,
						findingsCount: s.findings.length,
						durationMs: s.durationMs,
						message: s.message,
						logs: s.logs,
						findings: (s.findings as Array<{
							id: string;
							severity: string;
							category: string;
							message: string;
							filePath?: string;
							lineNumber?: number;
							evidence?: string;
						}>).map((f) => ({
							id: f.id,
							severity: f.severity,
							category: f.category,
							message: f.message,
							filePath: f.filePath,
							lineNumber: f.lineNumber,
							evidence: f.evidence,
						})),
					}))}
					filesAnalyzed={filesAnalyzed}
					rulesChecked={rulesInfo.total}
					rulesByCategory={rulesInfo.byCategory}
				/>
			)}

			<h2 className="text-xl font-semibold text-gray-900 mb-4">
				Security Findings
			</h2>
			{findings.length === 0 ? (
				<div className="p-6 rounded-xl border border-gray-200 bg-white text-center text-gray-400">
					{!latestVersion
						? "This skill has not been scanned yet."
						: latestVersion.scanStatus === "error"
							? "No findings, but some scanners failed. Results may be incomplete."
							: "No security findings — this skill passed all checks."}
				</div>
			) : (
				<div className="space-y-3">
					{findings.map((f, i) => (
						<div
							key={`${f.ruleId}-${i}`}
							className={`p-4 rounded-xl border border-gray-200 bg-white border-l-4 ${severityBorderColor[f.severity] ?? "border-l-gray-300"}`}
						>
							<div className="flex items-center gap-3 mb-2">
								<SeverityIndicator severity={f.severity} />
								<span className="font-mono text-sm text-gray-600">
									{f.ruleId}
								</span>
								<span className="text-xs text-gray-400">
									{f.scanner}
								</span>
								{f.category && (
									<span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-500 border border-gray-200">
										{f.category}
									</span>
								)}
							</div>
							<p className="text-sm text-gray-700">
								{f.message}
							</p>
							{f.filePath && (
								<p className="text-xs text-gray-400 mt-1 font-mono bg-gray-50 inline-block px-2 py-0.5 rounded">
									{f.filePath}
									{f.lineNumber ? `:${f.lineNumber}` : ""}
								</p>
							)}
							{f.evidence && (
								<p className="text-xs text-gray-400 mt-1 font-mono">
									Evidence: {f.evidence}
								</p>
							)}
						</div>
					))}
				</div>
			)}

			{/* ── Scan History ── */}
			<ScanHistorySection
				slug={slug}
				versions={scanHistory.versions.map((v) => ({
					...v,
					findingsCount: v.findingsCount as Record<string, number> | null,
					scanReport: v.scanReport as Record<string, unknown> | null,
				}))}
				pagination={scanHistory.pagination}
			/>
		</div>
	);
}
