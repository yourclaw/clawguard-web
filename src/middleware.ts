import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const clerkEnabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

/**
 * Public routes that don't require authentication.
 * Everything else (including POST mutation endpoints) will be checked by Clerk.
 *
 * Note: POST endpoints also have their own `requireAuth()` check as a defense-in-depth measure.
 * The worker and cron endpoints use their own API key auth, so they're marked public here.
 */
const isPublicRoute = createRouteMatcher([
	// Pages — all readable without auth
	"/",
	"/skills(.*)",
	"/leaderboard",
	"/dashboard(.*)",
	"/scan",

	// Read-only API endpoints
	"/api/v1/check(.*)",
	"/api/v1/badge(.*)",
	"/api/v1/skills",

	// Machine-to-machine endpoints (use their own API key auth)
	"/api/v1/worker(.*)",
	"/api/v1/cron(.*)",

	// Clerk auth pages
	"/sign-in(.*)",
	"/sign-up(.*)",
]);

const clerkHandler = clerkMiddleware(async (auth, req) => {
	if (!isPublicRoute(req)) {
		await auth.protect();
	}
});

export default clerkEnabled
	? clerkHandler
	: function noopMiddleware() {
			return NextResponse.next();
		};

export const config = {
	matcher: [
		// Skip Next.js internals and all static files, unless found in search params
		"/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
		// Always run for API routes
		"/(api|trpc)(.*)",
	],
};
