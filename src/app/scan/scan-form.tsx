"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useUser, SignInButton } from "@clerk/nextjs";

const clerkEnabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

/**
 * Safe wrapper around Clerk's useUser — returns "signed in" when Clerk is disabled.
 * This component is always loaded client-side (via next/dynamic ssr:false in page.tsx),
 * so ClerkProvider is guaranteed to be mounted when Clerk is enabled.
 */
function useAuth(): { isSignedIn: boolean | undefined; isLoaded: boolean } {
  if (!clerkEnabled) {
    return { isSignedIn: true, isLoaded: true };
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { isSignedIn, isLoaded } = useUser();
  return { isSignedIn, isLoaded };
}

function detectSource(url: string): "clawhub" | "github" | null {
  try {
    const u = new URL(url);
    if (u.hostname === "clawhub.ai") return "clawhub";
    if (u.hostname === "github.com") return "github";
  } catch {
    // not a valid URL yet
  }
  return null;
}

export default function ScanForm() {
  const router = useRouter();
  const { isSignedIn, isLoaded } = useAuth();
  const [url, setUrl] = useState("");
  const [queueing, setQueueing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const source = detectSource(url);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setQueueing(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/scan/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          data.message ?? data.error ?? `Failed with status ${response.status}`,
        );
      }
      // Redirect to skill detail page (which shows queue banner + auto-refresh)
      router.push(`/skills/${data.slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to queue scan");
      setQueueing(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-12">
      <h1 className="text-3xl font-bold text-gray-900 mb-2">Scan a Skill</h1>
      <p className="text-gray-500 mb-8">
        Paste a <strong>ClawHub</strong> or <strong>GitHub</strong> URL to queue
        a security scan.
      </p>

      {/* Auth gate — show sign-in prompt if not authenticated */}
      {isLoaded && !isSignedIn ? (
        <div className="p-6 rounded-xl border border-gray-200 bg-white text-center mb-8">
          <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
            <svg className="w-6 h-6 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <h2 className="text-lg font-semibold text-gray-900 mb-2">
            Sign in to scan skills
          </h2>
          <p className="text-sm text-gray-500 mb-4">
            You need to be signed in to submit skills for scanning. This helps us track who imported each skill and prevents abuse.
          </p>
          <SignInButton mode="modal">
            <button className="px-6 py-2.5 bg-gray-900 text-white font-medium rounded-xl hover:bg-gray-800 transition-colors">
              Sign in to continue
            </button>
          </SignInButton>
        </div>
      ) : (
        <>
          <form onSubmit={handleSubmit} className="flex gap-3 mb-4">
            <div className="flex-1 relative">
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://clawhub.ai/owner/skill or https://github.com/user/repo"
                className="w-full px-4 py-3 rounded-xl bg-white border border-gray-300 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#e8654a] focus:ring-1 focus:ring-[#e8654a]/20"
                required
              />
              {source && (
                <span
                  className={`absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium px-2 py-0.5 rounded-full border ${
                    source === "clawhub"
                      ? "bg-purple-50 text-purple-700 border-purple-200"
                      : "bg-gray-100 text-gray-600 border-gray-200"
                  }`}
                >
                  {source === "clawhub" ? "ClawHub" : "GitHub"}
                </span>
              )}
            </div>
            <button
              type="submit"
              disabled={queueing}
              className="px-6 py-3 bg-[#e8654a] text-white font-medium rounded-xl hover:bg-[#d4553b] transition-colors disabled:opacity-50"
            >
              {queueing ? "Queueing\u2026" : "Scan"}
            </button>
          </form>

          <div className="flex gap-2 mb-8 text-xs text-gray-400">
            <span>Examples:</span>
            <button
              type="button"
              onClick={() => setUrl("https://clawhub.ai/lxgicstudios/backup-script-gen")}
              className="text-[#e8654a] hover:underline"
            >
              clawhub.ai/lxgicstudios/backup-script-gen
            </button>
            <span>&middot;</span>
            <button
              type="button"
              onClick={() => setUrl("https://github.com/user/skill-repo")}
              className="text-[#e8654a] hover:underline"
            >
              github.com/user/skill-repo
            </button>
          </div>

          {error && (
            <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-700 mb-6">
              {error}
            </div>
          )}

          <div className="p-5 rounded-xl border border-gray-200 bg-white">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center shrink-0 mt-0.5">
                <svg className="w-4 h-4 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div>
                <p className="text-sm text-gray-700">
                  Skills are queued and scanned by our worker. You&apos;ll be redirected to the skill page where you can track progress in real time.
                </p>
              </div>
            </div>
          </div>
        </>
      )}

      <div className="mt-12 p-6 rounded-xl border border-gray-200 bg-white">
        <h2 className="text-lg font-semibold text-gray-900 mb-3">
          Or scan locally
        </h2>
        <div className="bg-gray-50 rounded-lg px-4 py-3 border border-gray-200">
          <code className="text-sm text-gray-800 font-mono">
            npx @yourclaw/clawguard-cli scan ./my-skill
          </code>
        </div>
        <p className="text-sm text-gray-500 mt-3">
          The CLI runs the same scanners locally. No data is sent to our
          servers.
        </p>
      </div>
    </div>
  );
}
