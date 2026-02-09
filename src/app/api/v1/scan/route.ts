import { NextRequest, NextResponse } from "next/server";
import {
	scanGitHubRepo,
	scanClawHubSkill,
	parseClawHubUrl,
	getRulesInfo,
} from "@/lib/scanner-client";
import { upsertSkillWithScanResults } from "@/lib/queries";
import { rateLimit, getClientIp, validateScanUrl } from "@/lib/security";
import { composeSlug } from "@/lib/slug-utils";
import { requireAuth } from "@/lib/auth";
import { isSkillBanned } from "@/lib/registry";

export async function POST(request: NextRequest) {
	try {
		// Auth check
		const authResult = await requireAuth();
		if ("error" in authResult) {
			return NextResponse.json({ error: authResult.error }, { status: 401 });
		}

		// Rate limit: 10 scans per minute per IP
		const ip = getClientIp(request);
		const rateLimited = rateLimit(`scan:${ip}`, 10, 60_000);
		if (rateLimited) return rateLimited;

		const body = await request.json();
		// Accept both "url" (new) and "github_url" (legacy) fields
		const rawUrl: string | undefined = body.url ?? body.github_url;

		// Validate and sanitize URL
		const url = validateScanUrl(rawUrl);
		if (!url) {
			return NextResponse.json(
				{
					error:
						"Invalid URL. Provide a GitHub URL (https://github.com/owner/repo) or ClawHub URL (https://clawhub.ai/owner/slug).",
				},
				{ status: 400 },
			);
		}

		// ── Determine source type ──

		const clawHubParsed = parseClawHubUrl(url);
		const isGitHub = url.startsWith("https://github.com/");

		// ── Ban list check ──
		{
			let checkSlug: string;
			let checkAuthor: string | null = null;
			if (clawHubParsed) {
				checkSlug = composeSlug(clawHubParsed.owner, clawHubParsed.slug);
				checkAuthor = clawHubParsed.owner;
			} else {
				const parts = new URL(url).pathname.split("/").filter(Boolean);
				checkSlug = composeSlug(parts[0], parts[1]);
				checkAuthor = parts[0];
			}
			if (isSkillBanned(url, checkSlug, checkAuthor)) {
				return NextResponse.json(
					{ error: "This skill has been banned from the registry." },
					{ status: 403 },
				);
			}
		}

		// ── Scan ──

		let scanReport;
		let clawHubUrl: string | undefined;

		if (clawHubParsed) {
			// ClawHub skill — download zip and scan
			const { report, meta } = await scanClawHubSkill(
				clawHubParsed.slug,
			);
			scanReport = report;
			clawHubUrl = url;

			// Override report metadata with ClawHub's richer data
			const author =
				meta.owner.handle || scanReport.skill.author || clawHubParsed.owner;
			scanReport.skill.name =
				meta.displayName || scanReport.skill.name;
			scanReport.skill.slug = composeSlug(author, clawHubParsed.slug);
			scanReport.skill.description =
				meta.summary || scanReport.skill.description;
			scanReport.skill.author = author;
		} else {
			// GitHub repo — clone and scan
			scanReport = await scanGitHubRepo(url);

			// Compose author-scoped slug from GitHub URL
			const parts = new URL(url).pathname.split("/").filter(Boolean);
			const owner = parts[0];
			const repo = parts[1];
			scanReport.skill.slug = composeSlug(owner, repo);
			if (!scanReport.skill.author) {
				scanReport.skill.author = owner;
			}
		}

		// Build scan transparency data (before storing so it's in the DB)
		const rulesInfo = getRulesInfo();

		// Stamp rules count into the report for future staleness detection
		(scanReport as unknown as Record<string, unknown>).rulesChecked = rulesInfo.total;

		// ── Store results ──

		const { skillId, versionId } = await upsertSkillWithScanResults(
			scanReport,
			isGitHub ? url : undefined,
			clawHubUrl,
		);
		const scanners = (scanReport.scanners ?? []).map(
			(s: { scanner: string; status: string; findings: unknown[]; durationMs: number; message?: string }) => ({
				name: s.scanner,
				status: s.status,
				findingsCount: s.findings.length,
				durationMs: s.durationMs,
				message: s.message,
			}),
		);

		return NextResponse.json({
			source: clawHubParsed ? "clawhub" : "github",
			status: scanReport.status,
			skill: {
				id: skillId,
				slug: scanReport.skill.slug,
				name: scanReport.skill.name,
				version: scanReport.skill.version,
			},
			versionId,
			score: scanReport.score,
			findingsCount: scanReport.findings.length,
			findings: scanReport.findings.map((f) => ({
				id: f.id,
				severity: f.severity,
				category: f.category,
				message: f.message,
				filePath: f.filePath,
				lineNumber: f.lineNumber,
			})),
			scanSummary: {
				durationMs: scanReport.durationMs,
				scannedAt: scanReport.scannedAt,
				filesAnalyzed: [
					scanReport.skill.filePath
						? scanReport.skill.filePath.split("/").pop()
						: null,
					...(scanReport.skill.scriptFiles ?? []).map(
						(f: string) => f.split("/").pop(),
					),
				].filter(Boolean),
				rulesChecked: rulesInfo.total,
				rulesByCategory: rulesInfo.byCategory,
				scanners,
			},
			detailUrl: `/skills/${scanReport.skill.slug}`,
		});
	} catch (error) {
		console.error("Scan endpoint error:", error);

		const message =
			error instanceof Error ? error.message : "Unknown error";

		return NextResponse.json(
			{
				error: "Scan failed",
				message,
			},
			{ status: 500 },
		);
	}
}
