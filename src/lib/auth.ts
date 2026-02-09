import { auth } from "@clerk/nextjs/server";
import { getUserByClerkId, upsertUser } from "./queries";

const clerkEnabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

/** Parse ADMIN_USER_IDS env var (comma-separated Clerk user IDs) */
function getAdminIds(): Set<string> {
	const raw = process.env.ADMIN_USER_IDS ?? "";
	return new Set(raw.split(",").map((s) => s.trim()).filter(Boolean));
}

/**
 * Require authentication for a server-side handler.
 * Returns the userId and role if authenticated, or an error object if not.
 *
 * When Clerk is not configured (no NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY),
 * all requests are allowed with a placeholder userId "anonymous" and role "admin"
 * so local dev has full access.
 *
 * Admin status is determined by the ADMIN_USER_IDS environment variable
 * (comma-separated Clerk user IDs). No DB seeding required.
 *
 * On first auth, auto-creates a user record in the DB (for display name, etc.).
 *
 * Usage:
 *   const authResult = await requireAuth();
 *   if ("error" in authResult) {
 *     return NextResponse.json({ error: authResult.error }, { status: 401 });
 *   }
 *   const { userId, role } = authResult;
 */
export async function requireAuth(): Promise<
	{ userId: string; role: "admin" | "user" } | { error: string; status: 401 }
> {
	if (!clerkEnabled) {
		// Clerk not configured — allow all requests (dev mode = admin access)
		return { userId: "anonymous", role: "admin" };
	}

	const { userId } = await auth();
	if (!userId) {
		return { error: "Authentication required", status: 401 };
	}

	// Auto-create user record on first auth (for display name, etc.)
	const user = await getUserByClerkId(userId);
	if (!user) {
		await upsertUser(userId);
	}

	// Admin status from env var — no DB role lookup needed
	const role = getAdminIds().has(userId) ? "admin" : "user";
	return { userId, role };
}

/**
 * Require admin access. Returns userId if admin, or an error object.
 *
 * Usage:
 *   const adminResult = await requireAdmin();
 *   if ("error" in adminResult) {
 *     return NextResponse.json({ error: adminResult.error }, { status: adminResult.status });
 *   }
 *   const { userId } = adminResult;
 */
export async function requireAdmin(): Promise<
	{ userId: string } | { error: string; status: 401 | 403 }
> {
	const authResult = await requireAuth();
	if ("error" in authResult) return authResult;

	if (authResult.role !== "admin") {
		return { error: "Admin access required", status: 403 };
	}

	return { userId: authResult.userId };
}
