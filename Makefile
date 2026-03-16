.PHONY: setup dev build test lint typecheck clean docker-build docker-up docker-down help

# Default target
help: ## Show this help message
	@echo "OpenBFD - Secure AI Assistant Gateway"
	@echo ""
	@echo "Usage: make [target]"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}'

setup: ## Install all dependencies and build frontend
	npm install
	cd frontend && npm install
	cd frontend && npm run build
	@echo ""
	@echo "Setup complete! Run 'make env' then 'make dev' to start developing."

dev: ## Start backend dev server (hot-reload)
	@if [ ! -d frontend/dist ]; then echo "Building frontend first..."; cd frontend && npm run build; fi
	npm run dev

dev-frontend: ## Start frontend dev server (Vite, hot-reload)
	cd frontend && npm run dev

dev-all: ## Start both backend and frontend dev servers
	@echo "Starting backend on :18789 and frontend on :5173..."
	@echo "Backend: http://127.0.0.1:18789"
	@echo "Frontend (Vite dev): http://localhost:5173"
	@$(MAKE) -j2 dev dev-frontend

build: ## Build backend and frontend for production
	npm run build
	cd frontend && npm run build

build-backend: ## Build backend only
	npm run build

build-frontend: ## Build frontend only
	cd frontend && npm run build

test: ## Run tests
	npm run test

lint: ## Run linter (oxlint)
	npm run lint

typecheck: ## Run TypeScript type checking
	npm run typecheck

check: lint typecheck test ## Run all checks (lint + typecheck + test)

clean: ## Remove build artifacts
	rm -rf dist
	rm -rf frontend/dist
	rm -rf node_modules/.cache

clean-all: clean ## Remove all generated files including node_modules
	rm -rf node_modules
	rm -rf frontend/node_modules

docker-build: ## Build Docker image
	docker build -t openbfd:local .

docker-up: ## Start with Docker Compose
	docker compose up -d

docker-down: ## Stop Docker Compose
	docker compose down

docker-logs: ## View Docker container logs
	docker compose logs -f

security-audit: ## Run security audit
	npm run security:audit

env: ## Create .env from example (won't overwrite existing)
	@if [ -f .env ]; then echo ".env already exists, skipping."; else cp .env.example .env && echo "Created .env from .env.example - edit it with your settings."; fi
