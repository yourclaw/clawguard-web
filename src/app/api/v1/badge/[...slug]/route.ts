import { NextRequest, NextResponse } from "next/server";
import { getSkillBySlug, getSkillByUnscopedSlug } from "@/lib/queries";

const BADGE_COLORS: Record<string, string> = {
	verified: "44cc11", // green
	scanned: "0075ca", // blue
	unscanned: "e4e669", // yellow
	blocked: "e05d44", // red
	unknown: "9f9f9f", // gray
};

const BADGE_LABELS: Record<string, string> = {
	verified: "verified",
	scanned: "scanned",
	unscanned: "unscanned",
	blocked: "blocked",
	unknown: "unknown",
};

function generateSVGBadge(
	label: string,
	status: string,
	color: string,
): string {
	const labelWidth = label.length * 6.5 + 12;
	const statusWidth = status.length * 6.5 + 12;
	const totalWidth = labelWidth + statusWidth;

	return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="20" role="img" aria-label="${label}: ${status}">
  <title>${label}: ${status}</title>
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r">
    <rect width="${totalWidth}" height="20" rx="3" fill="#fff"/>
  </clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelWidth}" height="20" fill="#555"/>
    <rect x="${labelWidth}" width="${statusWidth}" height="20" fill="#${color}"/>
    <rect width="${totalWidth}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text x="${labelWidth / 2}" y="14">${label}</text>
    <text x="${labelWidth + statusWidth / 2}" y="14">${status}</text>
  </g>
</svg>`;
}

export async function GET(
	_request: NextRequest,
	{ params }: { params: Promise<{ slug: string[] }> },
) {
	const { slug: segments } = await params;

	let trustLevel = "unknown";

	try {
		if (segments.length === 2) {
			// Scoped format: /api/v1/badge/author/skill-name
			const slug = `${segments[0]}/${segments[1]}`;
			const skill = await getSkillBySlug(slug);
			if (skill) {
				trustLevel = skill.trustLevel;
			} else {
				trustLevel = "unscanned";
			}
		} else if (segments.length === 1) {
			// Legacy format: /api/v1/badge/search-xepv0
			const skill = await getSkillByUnscopedSlug(segments[0]);
			if (skill) {
				trustLevel = skill.trustLevel;
			} else {
				trustLevel = "unscanned";
			}
		}
	} catch (error) {
		console.error("Badge lookup error:", error);
		trustLevel = "unknown";
	}

	const color = BADGE_COLORS[trustLevel] ?? BADGE_COLORS.unknown;
	const statusLabel = BADGE_LABELS[trustLevel] ?? "unknown";

	const svg = generateSVGBadge("ClawGuard", statusLabel, color);

	return new NextResponse(svg, {
		headers: {
			"Content-Type": "image/svg+xml",
			"Cache-Control":
				"public, s-maxage=3600, stale-while-revalidate=86400",
		},
	});
}
