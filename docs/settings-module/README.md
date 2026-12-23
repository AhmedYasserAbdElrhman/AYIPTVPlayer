# Settings module

## Entry points

- [Player Settings plan](../superpowers/plans/2026-12-21-player-settings.md) — product scope, cases and acceptance criteria.
- [Execution prompt](../superpowers/plans/2026-12-21-player-settings-execution-prompt.md) — authority, dependencies, handoffs and Git safety.
- [Architecture](architecture.md), [dependencies](dependencies.md), [decisions](decisions.md), and [progress](progress.md) — central records.
- [Base checkpoint handoff](parts/part-00g-base-records.md) — integration evidence and next step.

## Current scope

Base review covers the integrated T0–T13a foundation and first UI slices. The combined gate is software-verified in the approved local integration; production release remains blocked on physical LG evidence. Direct MPEG-TS is not proven. T2 remains opt-in for synthetic local use. T12 is blocked on policy. T14 is owner-authorized after a stable Xtream prerequisite and its assigned phase work.

## Writer and reviewer rules

One author owns each isolated part and handoff. Central records have one integration-owner writer on an assigned documentation branch. Follow the execution prompt's section 15 for scoped edits, explicit-path staging and local commits. Evidence must name its environment and limits; browser or simulated evidence does not prove physical LG behavior. Do not expose real account data or secrets.
