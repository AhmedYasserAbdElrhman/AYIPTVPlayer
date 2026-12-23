# Settings module progress

## Phase and gate

Base gate through T13a is integrated at `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d`. Recorded combined checks: 337 full tests, zero skips; isolated code builds; simulated App A → B copy → A and HLS admission/retries. Release remains blocked on physical LG evidence. Direct MPEG-TS is unverified. T12 is blocked on policy; T14 awaits stable Xtream and assigned phase work.

## Integrated parts

| Part | Author | Dependencies | Candidate / integrated revision | Verification and next step |
|---|---|---|---|---|
| 00f foundation records | `foundation_docs_author` | T0, 01, 06, 11a | `4441122d6d612b0e9979880b33587a0f5115e768` | 217 full; docs checkpoint |
| 02 navigation | author candidate | 11a | `d15cd7093330c6190d0f78a78d874bc5156707ec` | 229 full; base integrated |
| 03a appearance | author candidate | 02 | `08d93be6af8a5712cb27cfe65e6a887cb6583b0a` | 243 full; base integrated |
| 05a playback | author candidate | 02 | `808b893242aa44088011c78369e25e361e0196b9` | 269 full; base integrated |
| 07a live output | author candidate | 05a | `7cf4a8dc20d392404bb695f52b11a909c4821cbf` | 311 full; base integrated |
| 08a Quick Settings | `quick_author` | 03a, 07a | `e7ab8cc76a18de1dcc0c8b3f97348e497ece374e` | 327 full; base integrated |
| 11b account UI | author candidate | 11a, 02, 03a | `ae9b493b57ad58b8634ae0992999ecadf0cf508f` | 335 full rerun; base integrated |
| 13a account summary | author candidate | 02, 06, 11b | `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d` | 337 full, zero skips; current gate |

Each code candidate and combined integration had an isolated build. The exact candidate refs above were verified as ancestors of the clean integration baseline. 11b's initial Node-parent stall was followed by a 159-test subset, then clean full ordinary/concurrency-4 runs and combined 335-test reruns; cause unknown.

## Current checkpoint and next action

Base checkpoint documentation is assigned to `codex/settings-part-00g-base-records`, baseline `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d`. The base handoff records browser method, results and limits. Next eligible part is 03b appearance options after this checkpoint; continue with 04, 05b and other graph-ready work per the dependency table. Hardware-dependent claims remain blocked pending authorized LG evidence.
