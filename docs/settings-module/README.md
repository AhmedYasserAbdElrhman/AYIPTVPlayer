# Settings module

## Entry points

- [Player Settings plan](../superpowers/plans/2026-12-21-player-settings.md) — product scope, cases and acceptance criteria.
- [Execution prompt](../superpowers/plans/2026-12-21-player-settings-execution-prompt.md) — authority, dependencies, handoffs and Git safety.
- [Architecture](architecture.md), [dependencies](dependencies.md), [decisions](decisions.md), and [progress](progress.md) — central records.
- [Base checkpoint handoff](parts/part-00g-base-records.md) — integration evidence and next step.

## Current scope

The integrated checkpoint now covers T0–T13b. T12 policy is approved; consumer inventory and implementation are next. The combined suite has 492 tests with zero failures or skips; default and scoped isolated builds passed. The software gate is verified in local integration, while physical LG behavior and direct MPEG-TS remain unproven. T2 remains opt-in for synthetic local use. T14 is owner-authorized after the stable Xtream prerequisite, assigned phase work and a fresh post-T12 focused regression.

## Writer and reviewer rules

One author owns each isolated part and handoff. Central records have one integration-owner writer on an assigned documentation branch. Follow the execution prompt's section 15 for scoped edits, explicit-path staging and local commits. Evidence must name its environment and limits; browser or simulated evidence does not prove physical LG behavior. Do not expose real account data or secrets.
