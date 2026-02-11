import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	serverExternalPackages: [
		"postgres",
		"@yourclaw/clawguard-scanner",
		"@yourclaw/clawguard-rules",
	],
	outputFileTracingIncludes: {
		"/api/**": ["./node_modules/@yourclaw/clawguard-rules/src/*.yaml"],
	},
	turbopack: {},
};

export default nextConfig;
