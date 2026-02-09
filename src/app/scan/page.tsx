"use client";

import nextDynamic from "next/dynamic";

// Load ScanForm client-side only — Clerk's useUser hook requires
// ClerkProvider to be mounted in the DOM, which isn't available during SSR.
const ScanForm = nextDynamic(() => import("./scan-form"), {
	ssr: false,
	loading: () => <ScanPageSkeleton />,
});

export default function ScanPage() {
	return <ScanForm />;
}

function ScanPageSkeleton() {
	return (
		<div className="max-w-4xl mx-auto px-4 py-12">
			<div className="h-9 w-48 bg-gray-200 rounded-lg animate-pulse mb-2" />
			<div className="h-5 w-96 bg-gray-100 rounded-lg animate-pulse mb-8" />
			<div className="h-14 bg-gray-100 rounded-xl animate-pulse" />
		</div>
	);
}
