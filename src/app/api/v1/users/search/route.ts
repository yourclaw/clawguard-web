import { NextRequest, NextResponse } from "next/server";
import { searchUsers } from "@/lib/queries";
import { rateLimit, getClientIp } from "@/lib/security";

/**
 * GET /api/v1/users/search?q=xxx
 * Public — returns up to 5 users matching the query (for @mention autocomplete).
 */
export async function GET(request: NextRequest) {
	try {
		const ip = getClientIp(request);
		const rateLimited = rateLimit(`user-search:${ip}`, 30, 60_000);
		if (rateLimited) {
			return NextResponse.json(
				{ error: "Too many requests. Please wait a moment." },
				{ status: 429 },
			);
		}

		const { searchParams } = new URL(request.url);
		const q = searchParams.get("q")?.trim();

		if (!q || q.length < 1) {
			return NextResponse.json({ users: [] });
		}

		const users = await searchUsers(q, 5);
		return NextResponse.json({ users });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return NextResponse.json({ error: "Failed to search users", message }, { status: 500 });
	}
}
