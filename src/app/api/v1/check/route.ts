import { NextRequest, NextResponse } from "next/server";
import { getSkillCheckData, getSkillByUnscopedSlug, getSkillWithLatestScan } from "@/lib/queries";

// The critical integration endpoint for the fortified fork.
// Must be fast (<200ms). Uses edge runtime + caching in production.

// export const runtime = "edge"; // Uncomment when deploying to Vercel

export async function GET(request: NextRequest) {
	const { searchParams } = new URL(request.url);
	const name = searchParams.get("name");
	const _version = searchParams.get("version");

	if (!name) {
		return NextResponse.json(
			{ error: "Missing required parameter: name" },
			{ status: 400 },
		);
	}

	try {
		let data = await getSkillCheckData(name);

		// Backward compat: if name is unscoped (no "/"), try suffix match
		if ((!data || !data.skill) && !name.includes("/")) {
			const legacySkill = await getSkillByUnscopedSlug(name);
			if (legacySkill) {
				data = await getSkillWithLatestScan(legacySkill.slug);
			}
		}

		if (!data || !data.skill) {
			return NextResponse.json(
				{
					status: "unknown",
					trustLevel: "unscanned",
					severityScore: -1,
					findings: { critical: 0, high: 0, medium: 0, low: 0 },
					message: "Skill not found in ClawGuard registry",
					recommendation: "prompt_user",
					lastScanned: null,
					detailUrl: `https://clawguard.sh/skills/${name}`,
				},
				{
					status: 200,
					headers: {
						"Cache-Control":
							"public, s-maxage=300, stale-while-revalidate=600",
					},
				},
			);
		}

		const { skill, latestVersion } = data;
		const findingsCount = (latestVersion?.findingsCount as Record<string, number>) ?? {
			critical: 0,
			high: 0,
			medium: 0,
			low: 0,
		};

		// Determine recommendation based on scan status
		const scanStatus = latestVersion?.scanStatus ?? "unknown";
		let recommendation = "prompt_user";
		let message = "Skill has not been scanned yet";

		if (scanStatus === "passed") {
			recommendation = "install";
			message = "No security issues detected";
		} else if (scanStatus === "warning") {
			recommendation = "install_with_warning";
			const total =
				(findingsCount.critical ?? 0) +
				(findingsCount.high ?? 0) +
				(findingsCount.medium ?? 0) +
				(findingsCount.low ?? 0);
			message = `${total} finding(s) detected — review recommended`;
		} else if (scanStatus === "failed" || scanStatus === "error") {
			recommendation = "block";
			message = `Scan ${scanStatus}: critical security issues detected`;
		}

		return NextResponse.json(
			{
				status: scanStatus,
				trustLevel: skill.trustLevel,
				severityScore: latestVersion?.severityScore ?? -1,
				findings: {
					critical: findingsCount.critical ?? 0,
					high: findingsCount.high ?? 0,
					medium: findingsCount.medium ?? 0,
					low: findingsCount.low ?? 0,
				},
				message,
				recommendation,
				lastScanned: latestVersion?.scannedAt?.toISOString() ?? null,
				detailUrl: `https://clawguard.sh/skills/${skill.slug}`,
			},
			{
				status: 200,
				headers: {
					"Cache-Control":
						"public, s-maxage=300, stale-while-revalidate=600",
				},
			},
		);
	} catch (error) {
		console.error("Check endpoint error:", error);
		return NextResponse.json(
			{ error: "Internal server error" },
			{ status: 500 },
		);
	}
}
