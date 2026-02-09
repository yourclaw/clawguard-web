import { NextRequest, NextResponse } from "next/server";
import { starSkill } from "@/lib/queries";
import { rateLimit, getClientIp } from "@/lib/security";
import { requireAuth } from "@/lib/auth";

/**
 * POST /api/v1/skills/star — Star a skill to show appreciation.
 * Body: { skillId: string }
 *
 * Rate limited: 30 stars per minute per IP.
 */
export async function POST(request: NextRequest) {
	try {
		// Auth check
		const authResult = await requireAuth();
		if ("error" in authResult) {
			return NextResponse.json({ error: authResult.error }, { status: 401 });
		}

		// Rate limit stars
		const ip = getClientIp(request);
		const rateLimited = rateLimit(`star:${ip}`, 30, 60_000);
		if (rateLimited) return rateLimited;

		const body = await request.json();
		const { skillId } = body;

		// Validate skillId is UUID format
		if (
			!skillId ||
			typeof skillId !== "string" ||
			!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(skillId)
		) {
			return NextResponse.json(
				{ error: "Invalid skillId" },
				{ status: 400 },
			);
		}

		const skill = await starSkill(skillId);

		if (!skill) {
			return NextResponse.json(
				{ error: "Skill not found" },
				{ status: 404 },
			);
		}

		return NextResponse.json({
			id: skill.id,
			stars: skill.stars,
		});
	} catch (error) {
		console.error("Star endpoint error:", error);
		return NextResponse.json(
			{ error: "Star failed" },
			{ status: 500 },
		);
	}
}
