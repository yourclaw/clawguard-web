import { getDashboardStats } from "@/lib/queries";

// Revalidate every 60s — cached on Vercel CDN, refreshed in background
export const revalidate = 60;

export default async function DashboardPage() {
	const { total, byTrustLevel, byScanStatus } = await getDashboardStats();

	const scanned = total - (byTrustLevel.unscanned ?? 0);
	const passed = byScanStatus.passed ?? 0;
	const warning = byScanStatus.warning ?? 0;
	const failed = byScanStatus.failed ?? 0;
	const error = byScanStatus.error ?? 0;
	const blocked = byTrustLevel.blocked ?? 0;
	const unscanned = byTrustLevel.unscanned ?? 0;

	const passRate = scanned > 0 ? Math.round((passed / scanned) * 100) : 0;

	return (
		<div className="max-w-6xl mx-auto px-4 py-12">
			<h1 className="text-3xl font-bold text-gray-900 mb-2">
				Ecosystem Dashboard
			</h1>
			<p className="text-gray-500 mb-8">
				Security health of the OpenClaw/ClawHub skill ecosystem
			</p>

			{total === 0 ? (
				<div className="text-center py-16 text-gray-400">
					<p className="text-lg">No data yet.</p>
					<p className="text-sm mt-2">
						Run{" "}
						<code className="text-gray-600 bg-gray-100 px-1.5 py-0.5 rounded">
							make seed
						</code>{" "}
						to populate with test data.
					</p>
				</div>
			) : (
				<>
					<div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-12">
						{[
							{
								label: "Total Skills",
								value: total.toLocaleString(),
								color: "text-gray-900",
							},
							{
								label: "Scanned",
								value: scanned.toLocaleString(),
								color: "text-blue-600",
							},
							{
								label: "Passed",
								value: passed.toLocaleString(),
								color: "text-green-600",
							},
							{
								label: "Blocked",
								value: blocked.toLocaleString(),
								color: "text-red-600",
							},
						].map((s) => (
							<div
								key={s.label}
								className="p-5 rounded-xl border border-gray-200 bg-white"
							>
								<div className="text-sm text-gray-500">
									{s.label}
								</div>
								<div
									className={`text-3xl font-bold mt-1 ${s.color}`}
								>
									{s.value}
								</div>
							</div>
						))}
					</div>

					<h2 className="text-xl font-semibold text-gray-900 mb-4">
						Scan Breakdown
					</h2>
					<div className="rounded-xl border border-gray-200 bg-white p-6 space-y-4">
						{[
							{
								label: "Passed",
								count: passed,
								color: "bg-green-500",
							},
							{
								label: "Warning",
								count: warning,
								color: "bg-amber-500",
							},
							{
								label: "Failed",
								count: failed + error,
								color: "bg-red-500",
							},
							{
								label: "Blocked",
								count: blocked,
								color: "bg-red-700",
							},
						].map((item) => (
							<div key={item.label}>
								<div className="flex justify-between text-sm mb-1">
									<span className="text-gray-700">
										{item.label}
									</span>
									<span className="text-gray-500">
										{item.count}
										{scanned > 0
											? ` (${Math.round((item.count / scanned) * 100)}%)`
											: ""}
									</span>
								</div>
								<div className="w-full bg-gray-100 rounded-full h-2">
									<div
										className={`h-2 rounded-full ${item.color}`}
										style={{
											width:
												scanned > 0
													? `${(item.count / scanned) * 100}%`
													: "0%",
										}}
									/>
								</div>
							</div>
						))}
						<div className="mt-4 pt-4 border-t border-gray-200 text-sm text-gray-500">
							Pass rate:{" "}
							<span className="text-green-600 font-semibold">
								{passRate}%
							</span>{" "}
							| Unscanned:{" "}
							<span className="text-amber-600">
								{unscanned.toLocaleString()}
							</span>
						</div>
					</div>
				</>
			)}
		</div>
	);
}
