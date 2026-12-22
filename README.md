# NightLedger

An AI night crew that fixes SonarQube issues overnight and proves every fix with before/after evidence, nothing auto-merges.

## The four Omega agents

Four Omega agents, specified as JSON in `omega/`:

- **Scout** — pulls open SonarQube issues for the target project, filters them to the safe allowlist (code smells, minor bugs, unused code, complexity, missing tests), ranks by safety, and writes the night queue. Auth/payment/dependency issues are classified `needs-human` and never queued.
- **Fixer** — takes one queued issue at a time, creates a branch in the target repo, and calls Tirion headless with a scoped prompt (issue key, rule, file, max files/lines changed, no auth/payment/dependency changes, max 2 attempts per issue).
- **Gatekeeper** — the tests green on the fix branch means `pr-ready`. The target-main gate is recorded as evidence. The PR's SonarQube analysis is the real gate check; failures are ledgered honestly and the branch is discarded.
- **Reporter** — writes the Morning Report (Markdown) from the ledger: fixed, failed, skipped, needs-human, each with its evidence.

## How Tirion, SonarQube and Omega work together

Omega agents read SonarQube issues, hand each fix to Tirion headless, and a PR opens only on green tests.

## Guardrails

- Safe allowlist only (code smells, minor bugs, unused code, complexity, missing tests).
- Changes are limited to 1 file / 50 lines.
- No auth/payment/dependency changes.
- Max 2 attempts per issue.
- Issues that cannot be safely fixed are routed to `needs-human`.

## Evidence ledger and Morning Report

Every decision is appended to the evidence ledger as an entry with its claim, branch, diff stats, tests and duration. Retry attempts of a failed issue append a superseding entry (the idempotency key gets a retry suffix), and counts/report use the latest entry per issue only. The Morning Report summarizes fixed, failed, skipped and needs-human with their evidence.

## Pull-the-plug resume

The run resumes where it stopped: already completed issues are not redone.

## Verified results

- night-2 run, Dec 19-20: 6h15m continuous untouched, 33 SonarQube issues queued, 9 fixed with PRs #11-#19 in teerth17/nightledger-target, 0 failed, 24 skipped.
- [runs/night-2/morning-report.md](runs/night-2/morning-report.md)

## How to run

- Install: `npm install`
- Env vars: `SONAR_TOKEN`, `SONAR_PROJECT_KEY`, `TARGET_REPO`, `RUN_DIR`, `NIGHTLEDGER_RUN_MINUTES`, `MAX_ISSUES`
- Start: `npm start`
- Checks: `npm run typecheck`, `npm test`, `npm run build`

Tirion was the main build tool and Muse was used for guidance and review.
