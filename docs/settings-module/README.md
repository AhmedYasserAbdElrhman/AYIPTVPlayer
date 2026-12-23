# Settings module

## Entry points

- [Player Settings plan](../superpowers/plans/2026-12-21-player-settings.md) — product scope, cases and acceptance criteria.
- [Execution prompt](../superpowers/plans/2026-12-21-player-settings-execution-prompt.md) — authority, dependency order, handoffs and safety rules.
- [Architecture](architecture.md), [dependencies](dependencies.md), [decisions](decisions.md), and [progress](progress.md) — maintained central records.
- [Foundation handoff](parts/part-00f-foundation-records.md) — this documentation assignment.

## Current scope

The foundation establishes injected settings contracts (T1), verified account ownership and scoped persistence (T6), and retention/appearance transfer contracts (T11a). The gate remains off pending LG validation. T2 is opt-in and must use a local synthetic build without mixing shared and scoped storage. T12 remains unresolved; T14 waits for a stable Xtream baseline. No release is authorized by these records.

## Writer and reviewer rules

Each part has one author, one isolated branch, explicitly owned paths and one handoff. Read the relevant plan rows, direct dependency handoffs and repository guidance before editing. Keep user data synthetic. For behavior changes, write a focused failing test first, implement the smallest fix, then run focused and full checks. A reviewer checks the exact diff, contracts, failure handling and side effects independently. Record tests and device evidence as distinct kinds of evidence; never claim physical LG validation from simulation. Stage explicit owned file paths only and use ordinary local commits on the assigned part branch. The integration owner alone updates central records in an assigned documentation part. Do not edit or commit on main or the integration branch.

## File handoffs

Part authors maintain `parts/part-<ID>-<slug>.md` with status/provenance, scope/outcomes, implementation/contracts, side effects/integration, verification/review and next-agent instructions. Include dependencies, exact baseline and candidate revisions, results, limitations and outstanding work. Keep later integration status in `progress.md`, not in the handoff. A candidate SHA is reported after commit; do not amend a commit to add its own SHA.
