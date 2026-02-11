import Link from "next/link";
import { listSkillsWithLatestScan } from "@/lib/queries";
import { SkillCard } from "@/components/skill-card";

// Revalidate every 60s — cached on Vercel CDN, refreshed in background
export const revalidate = 60;

export default async function Home() {
  const allSkills = await listSkillsWithLatestScan();
  const verifiedSkills = allSkills.filter(
    (s) => s.trustLevel === "scanned" || s.trustLevel === "verified"
  );
  const recentSkills = allSkills.slice(0, 8);

  return (
    <div className="max-w-6xl mx-auto px-4">
      {/* Hero — ClawHub style two-column */}
      <section className="py-16 md:py-24 flex flex-col md:flex-row items-start gap-12">
        <div className="flex-1">
          <span className="inline-block px-3 py-1 rounded-full text-xs font-medium bg-[#e8654a]/10 text-[#e8654a] border border-[#e8654a]/20 mb-6">
            Security-first. Agent-right.
          </span>
          <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-gray-900 leading-tight">
            ClawGuard, the security layer for sharp agents.
          </h1>
          <p className="mt-6 text-lg text-gray-500 max-w-lg">
            Scan AI agent skills for prompt injections, malware, secrets, and
            more. No gatekeeping, just signal.
          </p>
          <div className="mt-8 flex items-center gap-3">
            <Link
              href="/scan"
              className="px-5 py-2.5 bg-[#e8654a] text-white font-medium rounded-full hover:bg-[#d4553b] transition-colors"
            >
              Scan a skill
            </Link>
            <Link
              href="/skills"
              className="px-5 py-2.5 border border-gray-300 text-gray-700 font-medium rounded-full hover:border-gray-400 transition-colors"
            >
              Browse skills
            </Link>
          </div>
        </div>
        <div className="flex-1 w-full">
          <div className="rounded-xl border border-gray-200 bg-white p-6">
            <p className="text-sm text-gray-500 mb-3">
              Scan any skill. Versioned, auditable, open.
            </p>
            <p className="text-sm text-gray-500 mb-4">
              Check any skill from the command line:
            </p>
            <div className="bg-gray-50 rounded-lg border border-gray-200 px-4 py-3">
              <code className="text-sm text-gray-800 font-mono">
                npx @yourclaw/clawguard-cli scan ./my-skill
              </code>
            </div>
            <p className="text-sm text-gray-500 mt-4 mb-2">
              Or check against the registry:
            </p>
            <div className="bg-gray-50 rounded-lg border border-gray-200 px-4 py-3">
              <code className="text-sm text-gray-800 font-mono">
                npx @yourclaw/clawguard-cli check memory-manager
              </code>
            </div>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="py-8 grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { value: "36.8%", label: "of ClawHub skills have flaws" },
          { value: "76", label: "confirmed malicious payloads" },
          { value: "80+", label: "detection patterns" },
          { value: "4", label: "layers of defense" },
        ].map((stat) => (
          <div
            key={stat.label}
            className="text-center p-5 rounded-xl border border-gray-200 bg-white"
          >
            <div className="text-2xl font-bold text-gray-900">
              {stat.value}
            </div>
            <div className="text-sm text-gray-500 mt-1">{stat.label}</div>
          </div>
        ))}
      </section>

      {/* Verified / Safe Skills */}
      {verifiedSkills.length > 0 && (
        <section className="py-12">
          <h2 className="text-2xl font-bold text-gray-900">
            Verified skills
          </h2>
          <p className="text-gray-500 mt-1 mb-6">
            Scanned and passed — safe to install.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {verifiedSkills.slice(0, 4).map((skill) => (
              <SkillCard
                key={skill.slug}
                id={skill.id}
                slug={skill.slug}
                name={skill.name}
                description={skill.description ?? undefined}
                author={skill.author ?? undefined}
                trustLevel={skill.trustLevel}
                severityScore={skill.severityScore ?? undefined}
                scanStatus={skill.scanStatus ?? undefined}
                lastScannedAt={skill.scannedAt ? new Date(skill.scannedAt).toISOString() : undefined}
                findingsCount={
                  skill.findingsCount as
                    | Record<string, number>
                    | undefined
                }
                stars={skill.stars}
              />
            ))}
          </div>
        </section>
      )}

      {/* Latest Scans */}
      {recentSkills.length > 0 && (
        <section className="py-12">
          <h2 className="text-2xl font-bold text-gray-900">Latest scans</h2>
          <p className="text-gray-500 mt-1 mb-6">
            Newest scans across the registry.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {recentSkills.map((skill) => (
              <SkillCard
                key={skill.slug}
                id={skill.id}
                slug={skill.slug}
                name={skill.name}
                description={skill.description ?? undefined}
                author={skill.author ?? undefined}
                trustLevel={skill.trustLevel}
                severityScore={skill.severityScore ?? undefined}
                scanStatus={skill.scanStatus ?? undefined}
                lastScannedAt={skill.scannedAt ? new Date(skill.scannedAt).toISOString() : undefined}
                findingsCount={
                  skill.findingsCount as
                    | Record<string, number>
                    | undefined
                }
                stars={skill.stars}
              />
            ))}
          </div>
        </section>
      )}

      {/* Defense Layers */}
      <section className="py-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-8">
          Four layers of defense
        </h2>
        <div className="grid md:grid-cols-2 gap-4">
          {[
            {
              num: "1",
              title: "Pre-install Scanning",
              desc: "Catch bad skills before they run. Scanner + CLI + registry detect prompt injections, secrets, malware, and excessive permissions.",
              border: "border-l-green-500",
            },
            {
              num: "2",
              title: "Runtime Monitoring",
              desc: "Catch injections at execution time. Lasso hooks detect prompt injection in tool outputs. mcp-scan proxy guards MCP traffic.",
              border: "border-l-blue-500",
            },
            {
              num: "3",
              title: "Behavioral Sandboxing",
              desc: "Limit blast radius if injection succeeds. Network allowlists, filesystem jails, permission prompts, rate limiting.",
              border: "border-l-amber-500",
            },
            {
              num: "4",
              title: "Community Reporting",
              desc: "Human review catches what automation misses. Report vulnerabilities, contribute fixes, build the safe skills ecosystem.",
              border: "border-l-purple-500",
            },
          ].map((layer) => (
            <div
              key={layer.num}
              className={`p-5 rounded-xl border border-gray-200 bg-white border-l-4 ${layer.border}`}
            >
              <div className="flex items-center gap-3 mb-2">
                <span className="text-lg font-bold text-gray-300">
                  {layer.num}
                </span>
                <h3 className="text-base font-semibold text-gray-900">
                  {layer.title}
                </h3>
              </div>
              <p className="text-sm text-gray-500">{layer.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="py-12 text-center border-t border-gray-200">
        <h2 className="text-2xl font-bold text-gray-900">
          Get started in seconds
        </h2>
        <div className="mt-6 bg-white rounded-xl border border-gray-200 p-6 max-w-lg mx-auto text-left">
          <code className="text-sm text-gray-400 block font-mono">
            # Scan a local skill
          </code>
          <code className="text-sm text-gray-800 block mt-1 font-mono">
            npx @yourclaw/clawguard-cli scan ./my-skill
          </code>
          <code className="text-sm text-gray-400 block mt-4 font-mono">
            # Check which tools are available
          </code>
          <code className="text-sm text-gray-800 block mt-1 font-mono">
            npx @yourclaw/clawguard-cli doctor
          </code>
          <code className="text-sm text-gray-400 block mt-4 font-mono">
            # Check a skill against the registry
          </code>
          <code className="text-sm text-gray-800 block mt-1 font-mono">
            npx @yourclaw/clawguard-cli check memory-manager
          </code>
        </div>
      </section>
    </div>
  );
}
