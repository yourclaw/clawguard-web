/**
 * Security utilities for ClawGuard API routes.
 *
 * Provides:
 *  - API key authentication for worker/cron endpoints
 *  - In-memory rate limiting for public endpoints
 *  - URL validation for scan submissions
 *  - Request origin verification
 */

import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";

// ── API Key Authentication ──

const WORKER_API_KEY = process.env.WORKER_API_KEY;
const CRON_SECRET = process.env.CRON_SECRET;

/**
 * Verify Bearer token in Authorization header.
 * Uses timing-safe comparison to prevent timing attacks.
 */
function timingSafeCompare(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	try {
		return timingSafeEqual(Buffer.from(a), Buffer.from(b));
	} catch {
		return false;
	}
}

/**
 * Authenticate requests from the scan worker (GitHub Actions / Docker).
 * Checks for WORKER_API_KEY or CRON_SECRET in the Authorization header.
 */
export function authenticateWorker(request: NextRequest): NextResponse | null {
	// In development without keys configured, allow all requests
	if (!WORKER_API_KEY && !CRON_SECRET) return null;

	const authHeader = request.headers.get("authorization");
	if (!authHeader?.startsWith("Bearer ")) {
		return NextResponse.json(
			{ error: "Unauthorized — missing Bearer token" },
			{ status: 401 },
		);
	}

	const token = authHeader.slice(7);
	const isValidWorkerKey = WORKER_API_KEY && timingSafeCompare(token, WORKER_API_KEY);
	const isValidCronKey = CRON_SECRET && timingSafeCompare(token, CRON_SECRET);

	if (!isValidWorkerKey && !isValidCronKey) {
		return NextResponse.json(
			{ error: "Unauthorized — invalid token" },
			{ status: 401 },
		);
	}

	return null; // Authenticated
}

/**
 * Authenticate Vercel Cron requests specifically.
 * Vercel sends CRON_SECRET as Bearer token automatically.
 */
export function authenticateCron(request: NextRequest): NextResponse | null {
	if (!CRON_SECRET) return null; // No secret configured (dev mode)

	const authHeader = request.headers.get("authorization");
	if (!authHeader?.startsWith("Bearer ")) {
		return NextResponse.json(
			{ error: "Unauthorized" },
			{ status: 401 },
		);
	}

	const token = authHeader.slice(7);
	if (!timingSafeCompare(token, CRON_SECRET)) {
		return NextResponse.json(
			{ error: "Unauthorized" },
			{ status: 401 },
		);
	}

	return null;
}

// ── Rate Limiting ──

interface RateLimitEntry {
	count: number;
	resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

// Clean up expired entries every 5 minutes
setInterval(() => {
	const now = Date.now();
	for (const [key, entry] of rateLimitStore) {
		if (entry.resetAt <= now) {
			rateLimitStore.delete(key);
		}
	}
}, 5 * 60 * 1000);

/**
 * Simple in-memory rate limiter.
 * Returns null if allowed, or a 429 response if rate limited.
 *
 * @param key - Unique identifier (e.g., IP + endpoint)
 * @param maxRequests - Max requests per window
 * @param windowMs - Time window in milliseconds
 */
export function rateLimit(
	key: string,
	maxRequests: number,
	windowMs: number,
): NextResponse | null {
	const now = Date.now();
	const entry = rateLimitStore.get(key);

	if (!entry || entry.resetAt <= now) {
		rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
		return null;
	}

	if (entry.count >= maxRequests) {
		const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
		return NextResponse.json(
			{
				error: "Too many requests",
				retryAfter,
			},
			{
				status: 429,
				headers: {
					"Retry-After": String(retryAfter),
				},
			},
		);
	}

	entry.count++;
	return null;
}

/**
 * Extract client IP from request for rate limiting.
 * Uses Vercel's forwarded headers, falls back to a default.
 */
export function getClientIp(request: NextRequest): string {
	return (
		request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
		request.headers.get("x-real-ip") ??
		"unknown"
	);
}

// ── Input Validation ──

/**
 * Validate and sanitize a scan URL. Only allows:
 *  - https://github.com/{owner}/{repo}
 *  - https://github.com/{owner}/{repo}/tree/{branch}/{path...}
 *  - https://github.com/{owner}/{repo}/blob/{branch}/{path...}
 *  - https://clawhub.ai/{owner}/{slug}
 *
 * Returns the cleaned URL or null if invalid.
 */
export function validateScanUrl(url: unknown): string | null {
	if (typeof url !== "string") return null;

	const trimmed = url.trim();

	// Must be HTTPS
	if (!trimmed.startsWith("https://")) return null;

	// Reject URLs with suspicious characters
	if (/[<>"'`{}|\\^~\[\]]/.test(trimmed)) return null;

	// Reject excessively long URLs
	if (trimmed.length > 500) return null;

	// GitHub: https://github.com/{owner}/{repo} (with optional /tree|blob/{branch}/{path})
	const githubMatch = trimmed.match(
		/^https:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)(\/(?:tree|blob)\/[a-zA-Z0-9_.-]+\/(.+?))?\/?$/,
	);
	if (githubMatch) {
		const owner = githubMatch[1];
		const repo = githubMatch[2];
		const subpath = githubMatch[4];
		if (subpath) {
			// Normalize: strip trailing SKILL.md filename if present
			const dir = subpath.replace(/\/SKILL\.md$/i, "");
			return `https://github.com/${owner}/${repo}/tree/main/${dir}`;
		}
		return `https://github.com/${owner}/${repo}`;
	}

	// ClawHub: https://clawhub.ai/{owner}/{slug} (with optional trailing path segments)
	const clawhubMatch = trimmed.match(
		/^https:\/\/clawhub\.ai\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)\/?$/,
	);
	if (clawhubMatch) return `https://clawhub.ai/${clawhubMatch[1]}/${clawhubMatch[2]}`;

	return null;
}

/**
 * Parse a GitHub URL into its components.
 * Returns { owner, repo, subpath? } or null if not a GitHub URL.
 */
export function parseGitHubUrl(url: string): {
	owner: string;
	repo: string;
	subpath?: string;
} | null {
	const match = url.match(
		/^https:\/\/github\.com\/([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)(?:\/tree\/[a-zA-Z0-9_.-]+\/(.+?))?$/,
	);
	if (!match) return null;
	return {
		owner: match[1],
		repo: match[2],
		subpath: match[3],
	};
}

// ── HMAC Webhook Verification ──

/**
 * Generate HMAC-SHA256 signature for webhook payloads.
 * Used by the worker to sign requests when posting results back.
 */
export function generateHmac(payload: string, secret: string): string {
	return createHmac("sha256", secret).update(payload).digest("hex");
}

/**
 * Verify HMAC-SHA256 signature on incoming webhook payloads.
 */
export function verifyHmac(
	payload: string,
	signature: string,
	secret: string,
): boolean {
	const expected = generateHmac(payload, secret);
	return timingSafeCompare(signature, expected);
}
