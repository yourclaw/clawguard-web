"use client";

import { useState } from "react";
import Link from "next/link";

interface MobileNavProps {
	isAdmin: boolean;
}

export function MobileNav({ isAdmin }: MobileNavProps) {
	const [open, setOpen] = useState(false);

	return (
		<div className="sm:hidden">
			<button
				type="button"
				onClick={() => setOpen(!open)}
				className="p-2 -mr-2 text-gray-500 hover:text-gray-900 transition-colors"
				aria-label="Toggle menu"
			>
				{open ? (
					<svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
						<path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
					</svg>
				) : (
					<svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
						<path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
					</svg>
				)}
			</button>

			{open && (
				<div className="absolute top-14 left-0 right-0 bg-white border-b border-gray-200 shadow-lg z-50">
					<div className="flex flex-col px-4 py-3 gap-1">
						<Link
							href="/skills"
							onClick={() => setOpen(false)}
							className="py-2 px-3 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-lg transition-colors"
						>
							Skills
						</Link>
						<Link
							href="/leaderboard"
							onClick={() => setOpen(false)}
							className="py-2 px-3 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-lg transition-colors"
						>
							Leaderboard
						</Link>
						<Link
							href="/scan"
							onClick={() => setOpen(false)}
							className="py-2 px-3 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-lg transition-colors"
						>
							Scan
						</Link>
						{isAdmin && (
							<Link
								href="/queue"
								onClick={() => setOpen(false)}
								className="py-2 px-3 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-lg transition-colors"
							>
								Queue
							</Link>
						)}
					</div>
				</div>
			)}
		</div>
	);
}
