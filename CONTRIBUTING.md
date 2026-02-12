# Contributing to ClawGuard Web

The web app powers [clawguard.sh](https://clawguard.sh) — the public trust
registry, dashboard, and REST API for ClawGuard.

For full contributing guidelines (setup, coding standards, PR process), see the
main [CONTRIBUTING.md](https://github.com/yourclaw/clawguard/blob/main/CONTRIBUTING.md).

---

## Working on the Web App

- **Framework:** Next.js 16 (App Router)
- **Styling:** Tailwind CSS
- **Database:** Drizzle ORM + PostgreSQL (local Docker or Neon)
- **Auth:** Clerk (optional — bypassed in local dev)

### Quick start

```bash
make setup    # install deps, start DB, migrate, seed
make dev      # http://localhost:3000
```

Local development does **not** require a database — the app ships with mock
data. Only set up the DB if you're working on database features.

### Ways to contribute

- **UI/UX improvements** — dashboard, skill detail pages, scan flow
- **API features** — new endpoints, pagination, filtering
- **Registry curation** — edit `registry.yaml` to add skills, `banlist.yaml`
  to report malicious ones
- **Documentation** — improve this README or inline code comments
