import { NextResponse } from "next/server";
import { listSkillsWithLatestScan } from "@/lib/queries";

export async function GET() {
	try {
		const skills = await listSkillsWithLatestScan();

		return NextResponse.json({
			skills: skills.map((s) => ({
				id: s.id,
				slug: s.slug,
				name: s.name,
				description: s.description,
				author: s.author,
				trustLevel: s.trustLevel,
				latestVersion: s.latestVersion,
				severityScore: s.severityScore,
				findingsCount: s.findingsCount,
				scanStatus: s.scanStatus,
				githubUrl: s.githubUrl,
				stars: s.stars,
				createdAt: s.createdAt,
				scannedAt: s.scannedAt,
			})),
			total: skills.length,
		});
	} catch (error) {
		console.error("Skills list endpoint error:", error);
		return NextResponse.json(
			{ error: "Internal server error" },
			{ status: 500 },
		);
	}
}
