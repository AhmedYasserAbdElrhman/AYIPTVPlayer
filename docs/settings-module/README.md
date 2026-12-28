# Settings module

## Entry points

- [Player Settings plan](../superpowers/plans/2026-12-21-player-settings.md) — product scope, cases and acceptance criteria.
- [Execution prompt](../superpowers/plans/2026-12-21-player-settings-execution-prompt.md) — authority, dependencies, handoffs and Git safety.
- [Architecture](architecture.md), [dependencies](dependencies.md), [decisions](decisions.md), and [progress](progress.md) — central records.
- [Integration report](integration-report.md) — final software evidence and 80-row case traceability.
- [Integration report handoff](parts/part-00z-integration-report.md) — documentation checkpoint and provenance.

## Current scope

Settings and Playlist Sources are included in the standard build. Xtream remains the initial source. Importing or switching to a playlist requires an explicit user action. Use a compatible reader or a forward fix when updating devices that already use scoped storage.

The [integration report](integration-report.md) preserves the original candidate, test evidence and rollout configuration. For subsequent UI and device capability evidence, see the [Settings UI and Live output handoff](settings-ui-live-output-pr-handoff.md).

## Writer and reviewer rules

One author owns each isolated part and handoff. Central records have one integration-owner writer on an assigned documentation branch. Follow the execution prompt's section 15 for scoped edits, explicit-path staging and local commits. Evidence must name its environment and limits; browser or simulated evidence does not prove physical LG behavior. Do not expose real account data or secrets.
