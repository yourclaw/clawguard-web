import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { updateSkillTrustLevel, enqueueScan, getSkillBySlug } from "@/lib/queries";

/**
 * PATCH /api/v1/admin/skills — Admin action on a skill.
 *
 * Body: { skillId: string, action: "block" | "unblock" | "verify" }
 *
 * Actions:
 *   - block:   Set trust_level to "blocked"
 *   - unblock: Set trust_level to "unscanned" and queue a rescan
 *   - verify:  Set trust_level to "verified"
 *
 * Requires admin role.
 */
export async function PATCH(request: NextRequest) {
	try {
		const adminResult = await requireAdmin();
		if ("error" in adminResult) {
			return NextResponse.json(
				{ error: adminResult.error },
				{ status: adminResult.status },
			);
		}

		const body = await request.json();
		const { skillId, action } = body as {
			skillId?: string;
			action?: string;
		};

		if (!skillId || typeof skillId !== "string") {
			return NextResponse.json(
				{ error: "skillId is required" },
				{ status: 400 },
			);
		}

		if (!action || !["block", "unblock", "verify"].includes(action)) {
			return NextResponse.json(
				{ error: 'action must be one of: "block", "unblock", "verify"' },
				{ status: 400 },
			);
		}

		const trustLevelMap: Record<string, "verified" | "scanned" | "unscanned" | "blocked"> = {
			block: "blocked",
			unblock: "unscanned",
			verify: "verified",
		};

		const newTrustLevel = trustLevelMap[action];
		const updated = await updateSkillTrustLevel(skillId, newTrustLevel);

		if (!updated) {
			return NextResponse.json(
				{ error: "Skill not found" },
				{ status: 404 },
			);
		}

		// If unblocking, queue a rescan so the skill gets fresh results
		if (action === "unblock") {
			const scanUrl = updated.clawhubUrl ?? updated.githubUrl;
			if (scanUrl) {
				await enqueueScan(skillId, scanUrl, "manual");
			}
		}

		return NextResponse.json({
			id: updated.id,
			slug: updated.slug,
			trustLevel: updated.trustLevel,
			action,
			message: `Skill ${action === "block" ? "blocked" : action === "unblock" ? "unblocked and queued for rescan" : "marked as verified"}.`,
		});
	} catch (error) {
		console.error("Admin skills endpoint error:", error);
		return NextResponse.json(
			{ error: "Failed to update skill" },
			{ status: 500 },
		);
	}
}
