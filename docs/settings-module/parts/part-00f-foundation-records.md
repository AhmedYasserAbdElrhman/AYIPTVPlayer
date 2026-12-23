# Part 00f — Foundation records

## Status and provenance

**UNDER_REVIEW · 23 December 2026.** Author `foundation_docs_author` gpt-6-luna high; reviewer `foundation_docs_review` gpt-6-luna medium. Astra was not assigned; usage unavailable. Branch: `codex/settings-part-00f-foundation-records`. Approved baseline: `dd75a9805897b23c969b70fdd313d2e16c846b17`. This documentation part records the already integrated foundation; it does not change implementation or grant release authority.

Integrated commits reported by `git --no-optional-locks log --format='%H %s' 13a31f6..HEAD`:

- T1 core: `06ba04d2d2f12d15f11fde2158b8877aab60bf6e` — `feat(settings-core): add scoped preferences and persistence contracts`.
- T6 account isolation: `6955309af97f871bb23031fe0e29b7a8aef20969` — `feat(settings): isolate verified account data and playback`.
- T11a initial candidate: `9056e61c9c9557d0fa157a007d7a2d24c26338c3` — `feat(settings): retain signed-out account data and appearance safely`.
- T11a integrated fast-forward, including all subsequent fixes: `dd75a9805897b23c969b70fdd313d2e16c846b17`. Its constituent follow-up commits are `090e5d30e68556e8e6234f104bb56d8cc5e522eb` and `ee7e5d95aba4f7fbf0b12f0aaffb8d66104ce62b`.

Direct references: [T6 account isolation](part-06-account-isolation.md), [T11a retention](part-11a-retention.md), [execution prompt](../../superpowers/plans/2026-12-21-player-settings-execution-prompt.md). The T1 handoff is `part-01-core.md`.

## Scope and outcomes

Create six central Markdown records: `README.md`, `architecture.md`, `dependencies.md`, `decisions.md`, `progress.md`, and this handoff. Summarize the approved dependency map, foundation contracts, current gate, recorded test evidence and unresolved boundaries. No source, tests, builds, device operations or integration operations are in scope.

## Implementation and contracts

The records follow execution prompt sections 8, 12, 13 and 15. All 22 part slugs and dependency prerequisites from section 8 are captured. Central progress has one row per part and distinguishes integrated foundation from pending, blocked and deferred work. Handoff provenance records integrated SHAs and test counts: T0 127, T1 177, T6 197, T11a 217. Retention is gate-off pending LG evidence. T2 remains opt-in for local synthetic build only; no mixed storage. T12 is unresolved. T14 requires stable Xtream. Owner's standing local authority extends through planned parts, including T14 after prerequisites, with local integration merges by the Orchestrator only; main, push, deployment, hardware and real-account actions are outside that authority.

## Side effects and integration

Only the six assigned Markdown files are owned by this part. No implementation behavior changes. Central records are maintained by the integration owner through an assigned documentation part on its dedicated branch. No integration report is created here; the execution prompt specifies a separate file and later integration evidence.

## Verification and review

Required documentation checks: links resolve relative to repository paths, all section-8 part IDs/slugs are present, dependency ordering matches the source, scope and gates match T6/T11a handoffs, and whitespace is clean. No tests or builds are appropriate for this documentation-only assignment. Independent review and final SHA are pending until commit.

## Next agent

Review the six-file diff against execution prompt §§8, 12, 13 and 15 and the T6/T11a handoffs. Confirm links and scope, then record the exact candidate SHA and review result in `progress.md` only if the assigned documentation owner authorizes the update in this part. Integration report and any later integration status belong to a subsequent authorized documentation assignment.
