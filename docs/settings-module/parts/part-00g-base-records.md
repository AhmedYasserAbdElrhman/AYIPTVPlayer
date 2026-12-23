# Part 00g — Base records

## Status and provenance

Documentation-only checkpoint, owner: integration owner. Branch `codex/settings-part-00g-base-records`; approved baseline and final integration checkpoint: `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d`. Dependencies: integrated parts through 13a. Candidate revisions are listed in [progress](../progress.md). Exact part refs were verified as ancestors of the baseline. Integration and candidate checks were recorded by the integration owner; this documentation work ran no builds, tests, network access or merges.

## Scope and outcomes

Reconciles README, architecture, dependencies, decisions and progress with the actual combined base state. Captures T0–13a verification, performance method and limits, remaining blockers and next eligible work. No product behavior changed.

## Implementation and contracts

The combined scope retains the T1 injected settings contracts, T6 verified owner scope, T11a retention/copy contracts and integrated navigation, appearance, playback, Live, Quick Settings, account UI and account summary consumers. Production lifecycle/release gate remains blocked on device evidence. T12 remains blocked on family policy; T14 follows stable Xtream and assigned phase work.

## Side effects and integration

Owned paths: `docs/settings-module/README.md`, `architecture.md`, `dependencies.md`, `decisions.md`, `progress.md`, and this handoff. No source, tests, configuration or shared app files changed. Combined scenario was simulated: App A → B appearance copy → A, including HLS admission/retries. No sustained HLS or direct TS proof.

## Verification and review

Recorded combined suite: 337 full tests, zero skips. Each code candidate and combined gate had isolated builds. Browser evidence used headless Chrome at 1920×1080 with real SettingsPage and adapter, memory storage and forced layout; one cold and ten warm open/navigation/save samples. English cold/median-warm/worst-warm ms: open 11.1/0.15/0.4, navigation 2.8/0.05/0.3, save 1.1/0.3/0.5. Arabic at 130% text and high contrast: open 23.3/0.2/0.3, navigation 0.1/0/0.1, save 0.1/0.3/1.7. No reported sample exceeded 250 ms. Ten DOM nodes remained after each language's first and final teardown.

This browser run measures scripted DOM/layout work, not paint or hardware. Light/custom font, real track actions, LG key durability, remote and decoder behavior remain unverified. No physical device test was run. 11b initially stalled in its Node parent; that run was ended, a 159-test subset ran, then ordinary and concurrency-4 full runs and combined 335-test reruns were clean; cause unknown. Combined final test count is 337 with zero skips.

## Next agent

Proceed to 03b after consuming the integrated base and relevant direct handoffs. Keep T12 blocked on policy and T14 behind stable Xtream/assigned phase work. Preserve the release block until physical LG and direct-TS requirements are satisfied. No code changes or verification reruns were needed for this docs-only checkpoint.
