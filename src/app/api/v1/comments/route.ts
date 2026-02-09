import { NextRequest, NextResponse } from "next/server";
import { getSkillComments, getCommentReplies, createComment, deleteComment, getUserByClerkId } from "@/lib/queries";
import { requireAuth } from "@/lib/auth";
import { rateLimit, getClientIp } from "@/lib/security";

/**
 * GET /api/v1/comments?skillId=xxx&page=1
 * GET /api/v1/comments?parentId=xxx          — returns all replies for a comment
 * Public — returns paginated comments for a skill or replies for a comment.
 */
export async function GET(request: NextRequest) {
	try {
		const { searchParams } = new URL(request.url);
		const parentId = searchParams.get("parentId");

		// If parentId is provided, return replies (no pagination)
		if (parentId) {
			const replies = await getCommentReplies(parentId);
			return NextResponse.json({ replies });
		}

		const skillId = searchParams.get("skillId");
		const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10) || 1);

		if (!skillId) {
			return NextResponse.json(
				{ error: "skillId is required" },
				{ status: 400 },
			);
		}

		const result = await getSkillComments(skillId, page);
		return NextResponse.json(result);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return NextResponse.json({ error: "Failed to fetch comments", message }, { status: 500 });
	}
}

/**
 * POST /api/v1/comments
 * Requires auth. Body: { skillId, body, parentId? }
 */
export async function POST(request: NextRequest) {
	try {
		// Auth check
		const authResult = await requireAuth();
		if ("error" in authResult) {
			return NextResponse.json({ error: authResult.error }, { status: 401 });
		}
		const { userId } = authResult;

		// Rate limit: 20 comments per minute
		const ip = getClientIp(request);
		const rateLimited = rateLimit(`comment:${ip}`, 20, 60_000);
		if (rateLimited) {
			return NextResponse.json(
				{ error: "Too many requests. Please wait a moment." },
				{ status: 429 },
			);
		}

		const body = await request.json();
		const { skillId, body: commentBody, parentId } = body;

		if (!skillId || typeof skillId !== "string") {
			return NextResponse.json(
				{ error: "skillId is required" },
				{ status: 400 },
			);
		}

		if (!commentBody || typeof commentBody !== "string") {
			return NextResponse.json(
				{ error: "Comment body is required" },
				{ status: 400 },
			);
		}

		const trimmed = commentBody.trim();
		if (trimmed.length === 0) {
			return NextResponse.json(
				{ error: "Comment body cannot be empty" },
				{ status: 400 },
			);
		}

		if (trimmed.length > 2000) {
			return NextResponse.json(
				{ error: "Comment must be 2000 characters or less" },
				{ status: 400 },
			);
		}

		// Validate parentId if provided
		if (parentId !== undefined && parentId !== null && typeof parentId !== "string") {
			return NextResponse.json(
				{ error: "parentId must be a string" },
				{ status: 400 },
			);
		}

		// Get display name from users table
		let userName: string | null = null;
		if (userId !== "anonymous") {
			const user = await getUserByClerkId(userId);
			userName = user?.name ?? null;
		} else {
			userName = "Anonymous";
		}

		const comment = await createComment(skillId, userId, userName, trimmed, parentId || undefined);
		return NextResponse.json({ comment }, { status: 201 });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		// Surface validation errors from createComment (parent not found, nesting limit, etc.)
		if (error instanceof Error && (
			message.includes("Parent comment") ||
			message.includes("Cannot reply")
		)) {
			return NextResponse.json({ error: message }, { status: 400 });
		}
		return NextResponse.json({ error: "Failed to create comment", message }, { status: 500 });
	}
}

/**
 * DELETE /api/v1/comments?id=xxx
 * Requires auth. Only comment owner or admin can delete.
 */
export async function DELETE(request: NextRequest) {
	try {
		const authResult = await requireAuth();
		if ("error" in authResult) {
			return NextResponse.json({ error: authResult.error }, { status: 401 });
		}
		const { userId, role } = authResult;

		const { searchParams } = new URL(request.url);
		const commentId = searchParams.get("id");

		if (!commentId) {
			return NextResponse.json(
				{ error: "Comment id is required" },
				{ status: 400 },
			);
		}

		const result = await deleteComment(commentId, userId, role === "admin");

		if (!result) {
			return NextResponse.json(
				{ error: "Comment not found" },
				{ status: 404 },
			);
		}

		if ("error" in result) {
			return NextResponse.json(
				{ error: result.error },
				{ status: 403 },
			);
		}

		return NextResponse.json({ success: true });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return NextResponse.json({ error: "Failed to delete comment", message }, { status: 500 });
	}
}
