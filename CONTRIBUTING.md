# Contributing to OpenBFD

Thanks for your interest in contributing to OpenBFD! This guide will help you get started.

## Development Setup

### Prerequisites

- Node.js >= 22
- npm
- Docker (optional)
- Make (optional)

### Getting Started

```bash
# Clone the repo
git clone https://github.com/msp40445-bot/openbfd.git
cd openbfd

# Install dependencies
make setup

# Create your .env
make env

# Start developing
make dev
```

## Development Workflow

### Branch Naming

- `feature/<name>` - New features
- `fix/<name>` - Bug fixes
- `docs/<name>` - Documentation changes
- `refactor/<name>` - Code refactoring

### Making Changes

1. Create a branch from the main branch
2. Make your changes
3. Run all checks: `make check`
4. Commit with a clear message
5. Push and open a pull request

### Running Checks

Before submitting a PR, run:

```bash
# All checks at once
make check

# Or individually
make lint       # oxlint
make typecheck  # tsc --noEmit
make test       # vitest
```

### Commit Messages

Use conventional commit format:

```
feat: add new feature
fix: resolve bug in rate limiter
docs: update README setup instructions
refactor: simplify config loader
test: add tests for sanitize utilities
chore: update dependencies
```

## Code Guidelines

- TypeScript strict mode - no `any` types
- Use existing utilities (logger, sanitize, etc.)
- Follow the existing code style
- Add JSDoc comments for public APIs
- Keep security in mind - never expose secrets in logs or responses

## Architecture Notes

- **Backend** uses native Node.js HTTP + `ws` WebSocket library
- **Frontend** uses Lit web components (no heavy framework)
- **Config** is loaded from environment variables only (no config files at runtime)
- **Security** is enforced at every layer (network, auth, input validation)

## Testing

```bash
# Run tests
make test

# Run tests in watch mode
npx vitest
```

## Need Help?

Open an issue on GitHub if you have questions or run into problems.
