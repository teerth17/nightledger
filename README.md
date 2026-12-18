# NightLedger

An AI night crew that fixes SonarQube issues overnight and proves every fix.

## Agents

Four Omega agents, specified as JSON in `omega/`:

- **Scout** — pulls open SonarQube issues for the target project, filters to the safe allowlist (code smells, minor bugs, unused code, complexity, missing tests), ranks by safety, and writes the night queue. Auth/payment/dependency issues are classified `needs-human` and never queued.
- **Fixer** — takes one queued issue at a time, creates a branch in the target repo, and calls Tirion headless with a scoped prompt (issue key, rule, file, max files/lines changed, no auth/payment/dependency changes, max 2 attempts per issue).
- **Gatekeeper** — runs the target repo's tests and checks the SonarQube quality gate for the PR targeting main. The PR opens only if tests pass and the gate stays green; otherwise the branch is discarded.
- **Reporter** — writes the Morning Report (Markdown) from the ledger: fixed, failed, skipped, needs-human, each with its evidence.

## How to run

- Install: `npm install`
- Typecheck: `npm run typecheck`
- Tests: `npm test`
- Build: `npm run build`

Secrets come from environment variables only: `SONAR_TOKEN`, `GITHUB_TOKEN`, `OPENROUTER_API_KEY` (see `.env.example`). Nothing is committed.
