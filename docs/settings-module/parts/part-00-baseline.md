# Part 00 — Player Settings baseline

## Status and provenance

**VERIFIED at initial review · 22 December 2026** — Author and baseline test runner `baseline_author`. Independent reviewer `independent_reviewer`. The owner authorized T0 evidence only on `codex/settings-part-00-baseline` at `/Users/ahmadyasser/Documents/AYIPTVPlayer-settings/parts/00-baseline`.

The approved `codex/settings-integration` revision `8686347f78bd99612d369d298568ff9cb40ceed9` contains the direct dependency [Part 00d](part-00d-documentation.md), the [plan](../../superpowers/plans/2026-12-21-player-settings.md#work) and the [execution rules](../../superpowers/plans/2026-12-21-player-settings-execution-prompt.md). The missing recommendations document remains outside scope.

## Scope and outcomes

T0 adds [docs/player-settings-qa.md](../../player-settings-qa.md) and this handoff at `docs/settings-module/parts/part-00-baseline.md`. The QA record separates the fresh suite from older device reports, rechecks the inventory against source and supplies runnable synthetic fixtures. No plan edits, baseline fixes, production or test file changes. T1–T14, all 74 feature/action cases and NAV1–NAV6 remain undelivered.

## Implementation and contracts

Current consumers, defaults and timing are unchanged. The fixtures provide colliding IDs, equal usernames across providers, an injected clock and one-shot read, write and delete errors. Each invocation owns its in-memory store. Discard it after the case. No app APIs, events, storage schema, migrations or recovery paths changed.

Preserve D1–D3. Keep Xtream output separate from playlist import. Plan for a full page from Home and a panel during playback. Confirmed sign-out must remove credentials immediately, retain isolated data for 336 hours and purge expired originals while preserving completed copies. Legacy login writes, origin-wide clearing, stale caches and stored stream URLs still require correction.

## Side effects and integration

No runtime wiring, activation or data rollback. Withhold the documentation candidate to roll back before integration. Coordinate future QA edits through one assigned writer. Keep migration inactive until T1, T6 and T11a pass together. The import casing mismatch remains a portability risk.

## Verification and review

- **AUTOMATED** — `pwd -P`, Git root, branch, HEAD, integration ref, status and diffs confirmed a clean assigned baseline. Before edits, `node --test tests/*.test.js` passed 127/127 with no failures or skips. Overlapping focused runs passed 33/33, 60/60 and 34/34. See the QA record for commands and environment.
- **SIMULATED** — The Markdown fixture ran independently in Node. Its assertions cover the clock boundary, failed operations and isolated fixture state. Application isolation and retention remain **UNVERIFIED**.
- **UNVERIFIED** — No build or new browser, performance or LG checks. Historical evidence on the LG 43UQ80006LD, webOS 7.6.0, cannot certify this revision. Direct TS, media track controls and physical pointer need separately authorized tests.

**Independent review** — `independent_reviewer` passed both staged additions with no findings. Checks covered the two-file scope, whitespace, 43 local links including five fragments, synthetic fixture safety and the limits of historical LG evidence. The Orchestrator independently reproduced 127/127 passing tests.

Only this handoff changed to record the review. Before requesting integration, re-review the final candidate and verify the local commit’s parent, paths and blobs against the reviewed diff. Confirm the part worktree is clean and the integration target unchanged. The Orchestrator reports the final review result and commit SHA separately.

## Next agent

After review and local delivery, obtain owner approval for the exact candidate and integration SHA. Only after verified integration and a separate T1 assignment, recheck both handoffs and start with the boundary and storage contract tests in plan §9. Keep owner binding in T6 and lifecycle enforcement in T11a. No implementation commits exist for T0.
