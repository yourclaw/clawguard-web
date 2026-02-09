# clawguard-web — Makefile
SHELL := /bin/bash

.PHONY: install setup setup-check dev build start lint seed seed-force worker worker-build worker-local db-start db-stop db-reset db-migrate db-migrate-neon clean clean-all help

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[0;32m%-15s\033[0m %s\n", $$1, $$2}'

# ── Setup ──────────────────────────────────────────────────────────

setup: install setup-scanners db-start db-migrate seed ## Full setup: install deps, scanners, start DB, migrate, seed
	@echo ""
	@echo "\033[1;32m✓ Setup complete!\033[0m"
	@echo "  Run \033[0;36mmake dev\033[0m to start the dev server"
	@echo "  Run \033[0;36mmake worker\033[0m to start the background scan worker"
	@echo ""

install: ## Install Node.js dependencies
	npm install

setup-scanners: ## Install external scanner CLI tools
	@echo ""
	@echo "\033[1;36m═══ Installing Scanner Dependencies ═══\033[0m"
	@echo ""
	@# gitleaks — secret detection
	@if command -v gitleaks >/dev/null 2>&1; then \
		echo "  \033[0;32m✓\033[0m gitleaks $$(gitleaks version 2>&1) (already installed)"; \
	else \
		echo "  \033[0;36m⟳\033[0m Installing gitleaks..."; \
		if command -v brew >/dev/null 2>&1; then \
			brew install gitleaks 2>&1 | tail -1; \
		else \
			echo "  \033[0;33m⚠\033[0m Install manually: https://github.com/gitleaks/gitleaks#installing"; \
		fi; \
	fi
	@# semgrep — SAST scanner
	@if command -v semgrep >/dev/null 2>&1; then \
		echo "  \033[0;32m✓\033[0m semgrep $$(semgrep --version 2>&1) (already installed)"; \
	else \
		echo "  \033[0;36m⟳\033[0m Installing semgrep..."; \
		if command -v brew >/dev/null 2>&1; then \
			brew install semgrep 2>&1 | tail -1; \
		elif command -v pip3 >/dev/null 2>&1; then \
			pip3 install semgrep 2>&1 | tail -1; \
		else \
			echo "  \033[0;33m⚠\033[0m Install manually: https://semgrep.dev/docs/getting-started/"; \
		fi; \
	fi
	@# snyk — SCA + code analysis (optional, requires auth)
	@if command -v snyk >/dev/null 2>&1; then \
		echo "  \033[0;32m✓\033[0m snyk $$(snyk --version 2>&1) (already installed)"; \
	else \
		echo "  \033[0;33m⚠\033[0m snyk not installed (optional — requires account)"; \
		echo "    Install: npm install -g snyk && snyk auth"; \
	fi
	@echo ""

setup-check: ## Check which scanner tools are available
	@echo ""
	@echo "\033[1;36m═══ Scanner Tool Status ═══\033[0m"
	@echo ""
	@for tool in gitleaks semgrep snyk npm git; do \
		if command -v $$tool >/dev/null 2>&1; then \
			echo "  \033[0;32m✓\033[0m $$tool"; \
		else \
			echo "  \033[0;31m✗\033[0m $$tool (not installed)"; \
		fi; \
	done
	@echo ""

# ── Development ────────────────────────────────────────────────────

dev: ## Start Next.js dev server (http://localhost:3000)
	npx next dev --webpack

build: ## Production build
	npx next build --webpack

start: ## Start production server
	npm start

lint: ## Run ESLint
	npx next lint

# ── Database ───────────────────────────────────────────────────────

db-start: ## Start PostgreSQL (Docker)
	@if docker ps --format '{{.Names}}' | grep -q clawguard-db; then \
		echo "  \033[0;32m✓\033[0m clawguard-db already running"; \
	else \
		docker run -d --name clawguard-db \
			-e POSTGRES_USER=clawguard \
			-e POSTGRES_PASSWORD=clawguard \
			-e POSTGRES_DB=clawguard \
			-p 5432:5432 \
			postgres:16-alpine 2>/dev/null || docker start clawguard-db; \
		echo "  \033[0;36m⟳\033[0m Waiting for PostgreSQL..."; \
		sleep 3; \
		echo "  \033[0;32m✓\033[0m clawguard-db running on :5432"; \
	fi

db-stop: ## Stop PostgreSQL (Docker)
	docker stop clawguard-db 2>/dev/null || true

db-reset: ## Stop, remove PostgreSQL container + volume, then restart fresh
	@echo "  \033[0;36m⟳\033[0m Removing clawguard-db container and volume..."
	@docker stop clawguard-db 2>/dev/null || true
	@docker rm -v clawguard-db 2>/dev/null || true
	@echo "  \033[0;32m✓\033[0m Database wiped"
	@$(MAKE) db-start
	@$(MAKE) db-migrate
	@echo ""
	@echo "  \033[0;32m✓\033[0m Fresh database ready — run \033[0;36mmake seed\033[0m to populate"

db-migrate: ## Run Drizzle migrations
	@set -a && [ -f .env.local ] && . ./.env.local; npx drizzle-kit push

db-migrate-neon: ## Run Drizzle migrations against Neon dev DB
	@if [ -z "$$NEON_DATABASE_URL" ]; then \
		echo "  \033[0;31mError:\033[0m NEON_DATABASE_URL not set"; \
		echo "  Usage: NEON_DATABASE_URL=\"postgresql://...\" make db-migrate-neon"; \
		exit 1; \
	fi
	DATABASE_URL=$$NEON_DATABASE_URL npx drizzle-kit push

# ── Scanning ───────────────────────────────────────────────────────

seed: ## Seed DB (skips already-seeded fixtures, imports registry skills)
	@set -a && [ -f .env.local ] && . ./.env.local; npx tsx src/scripts/seed.ts

seed-force: ## Seed DB — rescan ALL fixtures (slow, use after rule changes)
	@set -a && [ -f .env.local ] && . ./.env.local; npx tsx src/scripts/seed.ts --force

WORKER_IMAGE := clawguard-worker

worker: worker-build ## Start scan worker via Docker (default — all scanner tools included)
	@set -a && [ -f .env.local ] && . ./.env.local; \
	docker run --rm \
		-e CLAWGUARD_URL=$${CLAWGUARD_URL:-http://host.docker.internal:3000} \
		$${WORKER_API_KEY:+-e WORKER_API_KEY=$$WORKER_API_KEY} \
		$${SCAN_INTERVAL_MS:+-e SCAN_INTERVAL_MS=$$SCAN_INTERVAL_MS} \
		$${SCAN_BATCH_SIZE:+-e SCAN_BATCH_SIZE=$$SCAN_BATCH_SIZE} \
		$${SCAN_SINGLE_CYCLE:+-e SCAN_SINGLE_CYCLE=$$SCAN_SINGLE_CYCLE} \
		$(WORKER_IMAGE)

worker-build: ## Build the scan worker Docker image
	@cd .. && docker build -f clawguard-web/Dockerfile.worker -t $(WORKER_IMAGE) .

worker-local: ## Start scan worker directly on host (requires gitleaks, semgrep, etc.)
	@set -a && [ -f .env.local ] && . ./.env.local; \
	CLAWGUARD_URL=$${CLAWGUARD_URL:-http://localhost:3000} \
	npx tsx src/scripts/scan-worker.ts

# ── Cleanup ────────────────────────────────────────────────────────

clean: ## Remove build artifacts (.next/)
	rm -rf .next

clean-all: clean ## Full reset: build artifacts + node_modules + Docker DB + volume
	@echo ""
	@echo "\033[1;36m═══ Full Clean ═══\033[0m"
	@echo ""
	rm -rf node_modules
	@echo "  \033[0;32m✓\033[0m Removed .next/ and node_modules/"
	@docker stop clawguard-db 2>/dev/null || true
	@docker rm -v clawguard-db 2>/dev/null || true
	@echo "  \033[0;32m✓\033[0m Removed clawguard-db container and volume"
	@echo ""
	@echo "  Run \033[0;36mmake setup\033[0m to start from scratch"
	@echo ""
