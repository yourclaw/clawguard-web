import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	serverExternalPackages: [
		"postgres",
		"@yourclaw/clawguard-scanner",
		"@yourclaw/clawguard-rules",
	],
	turbopack: {},
};

export default nextConfig;
