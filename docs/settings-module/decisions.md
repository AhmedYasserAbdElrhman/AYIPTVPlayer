# Settings decisions and open questions

## Confirmed product constraints

- D1/D2: Provide full Settings from Home and Quick Settings during playback, sharing definitions and committed values. Preserve active playback state during panel use. Keep current-item overrides temporary unless an eligible default is explicitly saved. Support Auto, HLS and verified direct MPEG-TS for Xtream Live; do not rewrite VOD or catch-up links. Offer track controls only when source, player and device support them.
- D3: Use owner-scoped retention and appearance transfer. Confirmed sign-out starts a 336-hour absolute local deadline, defaults to Cancel, immediately removes reusable credentials and blocks stale work. Restore matching owners only before expiry; check and resume expiry cleanup on launch, foreground and affected access. Copy only validated visual allowlist values after donor and recipient rechecks. Preview alone creates no copy.
- Reference device: LG 43UQ80006LD, webOS 7.6.0, 1920 × 1080. Preserve existing build targets.

## Recorded implementation facts

T0 baseline: 127 tests. T1: 177. T6: 197. T11a: 217. Orchestrator reported exact independent approvals, local fast-forwards and passing test suites; isolated Vite 6.4.1 builds passed for T1, T6 and T11a. T11a reports 97 focused and 217 full tests with no skips. The retention gate remains off pending LG evidence. These are recorded handoff claims, not a new verification run in this documentation assignment.

Integrated revision history since `13a31f6` is recorded in the foundation handoff. T1 integrated at `06ba04d2d2f12d15f11fde2158b8877aab60bf6e`; T6 at `6955309af97f871bb23031fe0e29b7a8aef20969`; T11a initial candidate at `9056e61c9c9557d0fa157a007d7a2d24c26338c3`, integrated by fast-forward at `dd75a9805897b23c969b70fdd313d2e16c846b17` including all subsequent retention fixes. Subsequent retention fixes are listed in the handoff and remain part of the current integration history.

## Open boundaries

- T12 family policy is unresolved; obtain an owner decision before implementation.
- T14 playlist support requires a stable Xtream baseline and its assigned phase work.
- Physical LG lifecycle, performance and playback behavior remain unverified. Do not claim device support from synthetic tests or browser/build evidence.
- Cross-document races, actual power-loss durability and hardware-backed protection remain unverified per T6 handoff.

## Execution authority

The owner provided standing local authority through the planned parts, including T14 after its stable-Xtream prerequisite, with Orchestrator-only automatic local integration merges. This does not authorize writes to main, pushes, deployment, hardware testing or use of real accounts. T12 remains blocked on its unresolved policy.
