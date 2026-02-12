import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import {
  ClerkProvider,
  SignInButton,
  SignedIn,
  SignedOut,
  UserButton,
} from "@clerk/nextjs";
import { ClawGuardLogo } from "@/components/logo";
import { MobileNav } from "@/components/mobile-nav";
import { requireAuth } from "@/lib/auth";
import { Analytics } from "@vercel/analytics/react";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ClawGuard — Security scanning for AI agent skills",
  description:
    "Open-source security scanning platform for OpenClaw/Claude AI agent skills. Detect prompt injections, secrets, malware, and more.",
  openGraph: {
    title: "ClawGuard",
    description: "Security scanning for the skills that power your AI",
    url: "https://clawguard.sh",
  },
};

const clerkEnabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

async function Nav() {
  const authResult = await requireAuth().catch(() => null);
  const isAdmin = authResult && !("error" in authResult) && authResult.role === "admin";

  return (
    <nav className="border-b border-gray-200 bg-white/80 backdrop-blur-sm sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="font-bold text-lg text-gray-900 flex items-center gap-2"
          >
            <ClawGuardLogo size={24} /> ClawGuard
          </Link>
          <div className="hidden sm:flex items-center gap-4 text-sm text-gray-500">
            <Link
              href="/skills"
              className="hover:text-gray-900 transition-colors"
            >
              Skills
            </Link>
            <Link
              href="/leaderboard"
              className="hover:text-gray-900 transition-colors"
            >
              Leaderboard
            </Link>
            <Link
              href="/scan"
              className="hover:text-gray-900 transition-colors"
            >
              Scan
            </Link>
            {isAdmin && (
              <Link
                href="/queue"
                className="hover:text-gray-900 transition-colors"
              >
                Queue
              </Link>
            )}
          </div>
          <MobileNav isAdmin={!!isAdmin} />
        </div>
        <div className="flex items-center gap-3 text-sm">
          <a
            href="https://github.com/yourclaw/clawguard"
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-1.5 rounded-full border border-[#e8654a] text-[#e8654a] font-medium hover:bg-[#e8654a] hover:text-white transition-colors"
          >
            GitHub
          </a>
          {clerkEnabled && (
            <>
              <SignedOut>
                <SignInButton mode="modal">
                  <button className="px-4 py-1.5 rounded-full bg-gray-900 text-white font-medium hover:bg-gray-800 transition-colors">
                    Sign in
                  </button>
                </SignInButton>
              </SignedOut>
              <SignedIn>
                <UserButton
                  afterSignOutUrl="/"
                  appearance={{
                    elements: {
                      avatarBox: "w-8 h-8",
                    },
                  }}
                />
              </SignedIn>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}

function Footer() {
  return (
    <footer className="border-t border-gray-200 mt-auto">
      <div className="max-w-6xl mx-auto px-4 py-8 text-center text-sm text-gray-400">
        <p>
          ClawGuard is open source.{" "}
          <a
            href="https://github.com/yourclaw/clawguard"
            target="_blank"
            rel="noopener noreferrer"
            className="text-gray-500 hover:text-gray-900"
          >
            Contribute on GitHub
          </a>
        </p>
        <p className="mt-1">
          Security scanning for the skills that power your AI
        </p>
      </div>
    </footer>
  );
}

function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-[#fffbf5] text-gray-900 min-h-screen flex flex-col`}
      >
        <Nav />
        <main className="flex-1">{children}</main>
        <Footer />
        <Analytics />
      </body>
    </html>
  );
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (clerkEnabled) {
    return (
      <ClerkProvider>
        <AppShell>{children}</AppShell>
      </ClerkProvider>
    );
  }

  // Clerk not configured — render without auth
  return <AppShell>{children}</AppShell>;
}
