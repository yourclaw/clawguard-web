# ClawGuard Web

Next.js web application for the ClawGuard security platform. Provides a public
trust registry UI, dashboard, on-demand scanning, and REST API for the fortified
OpenClaw fork.

**Live:** [https://clawguard.sh](https://clawguard.sh)

---

## Quick Start

```bash
cp .env.example .env.local   # configure environment
make setup                    # install deps, scanners, start DB, migrate, seed
make dev                      # http://localhost:3000
```

That's it. `make setup` handles everything: installs Node dependencies, installs
scanner CLI tools (gitleaks, semgrep), starts a Docker Postgres, applies the
schema, and seeds the database with test fixtures + registry skills.

### Prerequisites

- **Node.js** 18+
- **Docker** (for local PostgreSQL)
- **Git**

Optional (installed automatically by `make setup-scanners`):
- [gitleaks](https://github.com/gitleaks/gitleaks) — secret detection
- [semgrep](https://semgrep.dev/) — SAST scanning

---

## Make Targets

Run `make help` to see all targets. Key ones:

### Setup & Development

| Target | Description |
| ------ | ----------- |
| `make setup` | Full setup: install deps, scanners, start DB, migrate, seed |
| `make dev` | Start Next.js dev server on http://localhost:3000 |
| `make build` | Production build |
| `make lint` | Run ESLint |
| `make setup-check` | Check which scanner tools are available |

### Database

| Target | Description |
| ------ | ----------- |
| `make db-start` | Start PostgreSQL via Docker (port 5432) |
| `make db-stop` | Stop PostgreSQL container |
| `make db-reset` | Wipe DB completely (remove container + volume), restart fresh, re-migrate |
| `make db-migrate` | Apply Drizzle schema to local DB |
| `make db-migrate-neon` | Apply schema to Neon dev DB (`NEON_DATABASE_URL=... make db-migrate-neon`) |

### Seeding & Scanning

| Target | Description |
| ------ | ----------- |
| `make seed` | Seed DB — scans test fixtures, imports registry skills (skips already-seeded) |
| `make seed-force` | Seed DB — rescan ALL fixtures (slow, use after rule changes) |
| `make worker` | Start scan worker via Docker (all scanner tools included) |
| `make worker-local` | Start scan worker directly on host (requires scanner CLI tools) |

### Cleanup

| Target | Description |
| ------ | ----------- |
| `make clean` | Remove `.next/` build cache |
| `make clean-all` | Full reset: `.next/` + `node_modules/` + Docker DB container + volume |

After `make clean-all`, run `make setup` to rebuild everything from scratch.

> **Note:** These targets are also available in the parent `clawguard` Makefile
> (where you typically work from). The parent targets delegate to `clawguard-web`
> automatically. Both `make db-reset && make seed` and `make clean-all && make setup`
> work from either directory.

---

## Registry & Ban List

### `registry.yaml`

A YAML file at the repo root listing default skills that get imported during
`make seed`. Anyone can submit a PR to add a skill:

```yaml
skills:
  - url: https://clawhub.ai/author/skill-slug
    name: "Display Name"
```

Registry skills are enqueued for scanning (not scanned inline during seed).
They appear on the platform once a worker processes the scan.

### `banlist.yaml`

A YAML file at the repo root for blocking known-bad skills. Matches are checked
when skills are submitted via the scan or queue API endpoints.

Three matching strategies:

```yaml
# Block by exact URL
urls:
  - https://github.com/evil-org/malware-skill

# Block by author (case-insensitive, applies to all their skills)
authors:
  - known-bad-actor

# Block by slug pattern (glob-style: * matches any chars, ? matches one char)
slugs:
  - "*/crypto-miner-*"
```

---

## Admin System

### Configuring admins

Instance admins are configured via the `ADMIN_USER_IDS` environment variable — a
comma-separated list of Clerk user IDs:

```env
ADMIN_USER_IDS=user_39RaoJP9CyG715rxbL3Gw77XzQ5,user_abc123
```

Admin status is checked at **runtime** — no seeding or database changes required.
Just set the env var and restart.

To find your Clerk user ID:

1. Sign in to your ClawGuard instance
2. Go to [dashboard.clerk.com](https://dashboard.clerk.com) > Users > click your user
3. Copy the "User ID" (starts with `user_`)

### Admin capabilities

Admins see a toolbar on skill detail pages with actions:

- **Mark Verified** — sets trust level to `verified`
- **Block Skill** — sets trust level to `blocked` (skill hidden from registry)
- **Unblock & Rescan** — resets to `unscanned` and enqueues a fresh scan

These actions call `PATCH /api/v1/admin/skills` which requires the `admin` role.

### Local development without Clerk

When Clerk keys are not set (the default for local dev), **all users get admin
access automatically**. No auth configuration needed. Just run `make dev` and
you'll have full admin capabilities.

---

## Authentication (Clerk)

Clerk provides optional user authentication. It is **not required** for local
development.

| Setup | Auth Behavior |
| ----- | ------------- |
| No Clerk keys (default) | Auth bypassed, all users are admin, userId = "anonymous" |
| Clerk dev keys | Full auth, admin status from `ADMIN_USER_IDS` env var |
| Clerk production keys | Same as dev, set in Vercel dashboard |

To enable Clerk locally:

1. Create a free app at [dashboard.clerk.com](https://dashboard.clerk.com) (free tier = 10K MAU)
2. Add keys to `.env.local`:
   ```env
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ADMIN_USER_IDS=user_your_clerk_id_here
   ```

---

## Database

### Options

| Option | Use Case | Config |
| ------ | -------- | ------ |
| Local Docker (default) | Day-to-day development | `make db-start` — no config needed |
| Shared Neon dev | Testing auth + admin with team | Ask maintainer for credentials |
| Production Neon | Deployed instance | Set `DATABASE_URL` in Vercel |

The app auto-detects localhost vs remote and enables SSL accordingly. Just swap
`DATABASE_URL` — no code changes needed.

### Migrating Neon without touching `.env.local`

```bash
NEON_DATABASE_URL="postgresql://..." make db-migrate-neon
```

### Resetting local DB

```bash
make db-reset   # wipes container + volume, restarts, re-migrates
make seed       # re-populate
```

Or for a full project reset:

```bash
make clean-all  # wipes .next, node_modules, and Docker DB
make setup      # reinstalls everything from scratch
```

---

## Scan Worker

The worker is a **pure API client** — no direct database access. It polls a
ClawGuard instance for queued scans, runs them locally using scanner CLI tools,
and POSTs results back.

```bash
# Via Docker (recommended — all tools included):
make worker

# Directly on host (requires gitleaks, semgrep, etc.):
make worker-local
```

Configuration via environment variables:

| Variable | Default | Description |
| -------- | ------- | ----------- |
| `CLAWGUARD_URL` | `http://localhost:3000` | ClawGuard instance to connect to |
| `WORKER_API_KEY` | — | Auth key (must match instance config) |
| `SCAN_INTERVAL_MS` | `300000` (5 min) | Polling interval |
| `SCAN_BATCH_SIZE` | `10` | Scans per cycle |
| `SCAN_SINGLE_CYCLE` | `false` | Run once and exit (for CI) |

---

## Pages

| Route | Description |
| ----- | ----------- |
| `/` | Landing page with hero, defence layers, quickstart |
| `/skills` | Skills registry — browse & filter scanned skills |
| `/skills/[author]/[name]` | Skill detail — score, findings, version history, admin toolbar |
| `/dashboard` | Ecosystem dashboard — stats & charts |
| `/scan` | On-demand scan — submit a ClawHub or GitHub URL |

---

## API Endpoints

All routes under `/api/v1/`:

### `GET /api/v1/check?name=<skill>&version=<version>`

Fast trust lookup for the fortified fork's pre-install gate (< 200ms).

### `GET /api/v1/skills`

List all scanned skills in the registry.

### `POST /api/v1/scan`

Submit a URL for on-demand scanning. Supports ClawHub and GitHub URLs.
Checks the ban list before scanning.

### `POST /api/v1/scan/queue`

Queue a skill for async scanning (used by the UI). Creates a placeholder
skill and enqueues a scan job. Checks the ban list before enqueuing.

### `PATCH /api/v1/admin/skills`

Admin-only endpoint. Actions: `block`, `unblock`, `verify`.

### `POST /api/v1/worker`

Worker endpoint for scan job lifecycle: `ping`, `claim`, `complete`, `fail`, `stale`.

### `GET /api/v1/badge/<slug>`

Returns an SVG trust badge for embedding in READMEs:

```markdown
![ClawGuard](https://clawguard.sh/api/v1/badge/memory-manager)
```

---

## Tech Stack

| Layer | Technology |
| ----- | ---------- |
| Framework | Next.js 16 (App Router) |
| Styling | Tailwind CSS |
| Database | Drizzle ORM + PostgreSQL (Neon in production) |
| Auth | Clerk (optional) |
| Scanner | `@yourclaw/clawguard-scanner` + `@yourclaw/clawguard-rules` (local links) |
| Worker | Docker-based scan worker |

---

## Database Schema

Defined in `src/lib/schema.ts`:

| Table | Purpose |
| ----- | ------- |
| `skills` | Skill registry (name, author, trust level, score, source URL) |
| `skill_versions` | Version history with per-version scan results |
| `findings` | Individual scan findings linked to versions |
| `scan_queue` | Async scan job queue for the worker |
| `users` | User records with roles (admin/user), linked to Clerk IDs |

---

## Environment Variables

See [`.env.example`](./.env.example) for the full template with documentation.

Key variables:

| Variable | Required | Description |
| -------- | -------- | ----------- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (default: local Docker) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | No | Clerk publishable key (auth disabled without it) |
| `CLERK_SECRET_KEY` | No | Clerk secret key |
| `ADMIN_USER_IDS` | No | Comma-separated Clerk user IDs with admin access |
| `WORKER_API_KEY` | No | Authenticates scan workers |
| `CRON_SECRET` | No | Vercel cron endpoint protection |
| `ANTHROPIC_API_KEY` | No | For AI-assisted review |

---

## Project Structure

```
clawguard-web/
  registry.yaml          # Default skills for seeding
  banlist.yaml           # Blocked skills/authors/patterns
  Makefile               # All dev commands
  src/
    app/                 # Next.js App Router pages + API routes
    components/          # React components (admin toolbar, badges, etc.)
    lib/
      schema.ts          # Drizzle ORM schema
      queries.ts         # Database queries
      auth.ts            # Auth helpers (requireAuth, requireAdmin)
      registry.ts        # YAML loader for registry + ban list
      security.ts        # Rate limiting, URL validation, HMAC
      scanner-client.ts  # Scanner integration
      db.ts              # Database connection (auto-SSL)
    scripts/
      seed.ts            # Seed script (fixtures + registry skills)
      scan-worker.ts     # Background scan worker
```

---

## Deployment

Designed for [Vercel](https://vercel.com):

1. Connect the repo to Vercel
2. Set environment variables (`DATABASE_URL`, Clerk keys, etc.)
3. Custom domain `clawguard.sh` points to Vercel
4. Pushes to `main` trigger automatic deployments

**Important:** Use `--webpack` for builds (Turbopack can't resolve `file:`
symlinked packages). This is configured in the Makefile and `package.json`.

---

## Contributing

See the main [CONTRIBUTING.md](https://github.com/yourclaw/clawguard/blob/main/CONTRIBUTING.md)
for full project guidelines.

To work on the web app:

1. Fork the repo
2. `make setup` to get running locally
3. Make your changes
4. `make build` to verify the build passes
5. Submit a PR

**Other ways to contribute:**

- **Add a skill to the default registry** — edit `registry.yaml` and submit a PR.
- **Report a malicious skill** — edit `banlist.yaml` and submit a PR.
- **Improve the UI/UX** — the dashboard, skill detail pages, and scan flow are
  all great targets for enhancement.

---

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
