# One entry point for all three languages. `make help` lists the targets.
.PHONY: help dev down test test-integration lint fmt contracts test-go test-py test-web lint-go lint-py lint-web

help:
	@echo "make dev    start infra + fleet server + simulator + web (Ctrl-C stops)"
	@echo "make down   stop the Docker containers"
	@echo "make test   run Go, Python and web tests (database tests skip)"
	@echo "make test-integration  start TimescaleDB in Docker and run the Go tests against it"
	@echo "make lint   run every linter and type checker"
	@echo "make fmt    format all code"
	@echo "make contracts  regenerate TypeScript types from contracts/schemas"

dev:
	./scripts/dev.sh

down:
	docker compose -f deploy/compose.dev.yaml down

test: test-go test-py test-web

test-go:
	cd services/fleet && go test -race ./...

# Each integration test creates (and drops) its own database on this server.
TEST_DB_URL = postgres://fleet:$(or $(POSTGRES_PASSWORD),fleet-dev)@127.0.0.1:5434/fleet
test-integration:
	docker compose -f deploy/compose.dev.yaml up -d --wait db
	@# Silent (@) so the URL, which holds the password, is never echoed.
	@echo "go test -race against TimescaleDB on 127.0.0.1:5434"
	@cd services/fleet && FLEET_TEST_DATABASE_URL="$(TEST_DB_URL)" go test -race -count=1 ./...

test-py:
	cd sim && uv run pytest -q

test-web:
	pnpm test

lint: lint-go lint-py lint-web

lint-go:
	@cd services/fleet && test -z "$$(gofmt -l .)" || (echo "gofmt needed:"; gofmt -l .; exit 1)
	cd services/fleet && go vet ./... && go tool staticcheck ./...

lint-py:
	cd sim && uv run ruff check . && uv run ruff format --check . && uv run mypy src tests

lint-web:
	pnpm lint && pnpm typecheck && pnpm format:check
	@# Generated TypeScript types must match contracts/schemas.
	pnpm --filter web gen:contracts >/dev/null && git diff --exit-code -- apps/web/src/contracts

contracts:
	pnpm --filter web gen:contracts

fmt:
	cd services/fleet && gofmt -w .
	cd sim && uv run ruff check --fix . && uv run ruff format .
	pnpm format
