import { NextRequest, NextResponse } from "next/server";
import { upvoteScanJob } from "@/lib/queries";
import { rateLimit, getClientIp } from "@/lib/security";
import { requireAuth } from "@/lib/auth";

/**
 * POST /api/v1/queue/upvote — Upvote a queued scan job to increase its priority.
 * Body: { jobId: string }
 *
 * Rate limited: 30 upvotes per minute per IP to prevent gaming.
 */
export async function POST(request: NextRequest) {
	try {
		// Auth check
		const authResult = await requireAuth();
		if ("error" in authResult) {
			return NextResponse.json({ error: authResult.error }, { status: 401 });
		}

		// Rate limit upvotes
		const ip = getClientIp(request);
		const rateLimited = rateLimit(`upvote:${ip}`, 30, 60_000);
		if (rateLimited) return rateLimited;

		const body = await request.json();
		const { jobId } = body;

		// Validate jobId is UUID format
		if (
			!jobId ||
			typeof jobId !== "string" ||
			!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobId)
		) {
			return NextResponse.json(
				{ error: "Invalid jobId" },
				{ status: 400 },
			);
		}

		const job = await upvoteScanJob(jobId);

		if (!job) {
			return NextResponse.json(
				{ error: "Job not found or no longer pending" },
				{ status: 404 },
			);
		}

		return NextResponse.json({
			id: job.id,
			priority: job.priority,
			status: job.status,
		});
	} catch (error) {
		console.error("Upvote endpoint error:", error);
		return NextResponse.json(
			{ error: "Upvote failed" },
			{ status: 500 },
		);
	}
}
