"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Invisible client component that calls `router.refresh()` on an interval.
 * Re-runs the server component tree without a full page reload.
 * Stops polling automatically when unmounted (e.g. when queue status clears).
 */
export function AutoRefresh({ intervalMs = 8000 }: { intervalMs?: number }) {
	const router = useRouter();
	useEffect(() => {
		const interval = setInterval(() => router.refresh(), intervalMs);
		return () => clearInterval(interval);
	}, [router, intervalMs]);
	return null;
}
