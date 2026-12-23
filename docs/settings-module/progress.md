# Settings module progress

## Phase and gate

Base gate through T13a is integrated at `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d`. The combined suite passed 337 tests with zero skips; isolated code builds passed for each candidate and the combined gate. A simulated App A → B appearance copy → A and HLS admission/retry run passed. Physical LG validation and direct MPEG-TS proof remain outstanding, so release is blocked. T12 is blocked on policy. T14 waits for stable Xtream and its assigned phase work.

## Integrated parts

All rows below reached INTEGRATED after independent exact review and integration retest. Baseline is the previous integrated SHA; the first row starts at `13a31f6993f423d41e40085fcb9948fda903d78f`. Final candidate SHAs are included in the integration history at the current integration SHA `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d`.

| Part | Author | Branch | Baseline SHA | Final integrated SHA | Verification, risk and next step |
|---|---|---|---|---|---|
| 00d documentation bootstrap | documentation author | `codex/settings-part-00d-documentation` | `13a31f6993f423d41e40085fcb9948fda903d78f` | `8686347f78bd99612d369d298568ff9cb40ceed9` | Planning inputs available; use as records baseline. |
| 00 baseline | `baseline_author` | `codex/settings-part-00-baseline` | `8686347f78bd99612d369d298568ff9cb40ceed9` | `8b75d245c7b955e6860a9b38a4f6b008085cef13` | 127 tests; capability evidence in T0 handoff. Physical device evidence is limited. |
| 01 core | `core_author_sol` | `codex/settings-part-01-core` | `8b75d245c7b955e6860a9b38a4f6b008085cef13` | `06ba04d2d2f12d15f11fde2158b8877aab60bf6e` | 177 tests; isolated Vite 6.4.1 build. Foundation gate later combined with T6 and T11a. |
| 06 account isolation | `account_author_sol` | `codex/settings-part-06-account-isolation` | `06ba04d2d2f12d15f11fde2158b8877aab60bf6e` | `6955309af97f871bb23031fe0e29b7a8aef20969` | 197 full tests, review and isolated build; cross-document races and device behavior remain unverified. |
| 11a retention | `retention_author` | `codex/settings-part-11a-retention` | `6955309af97f871bb23031fe0e29b7a8aef20969` | `dd75a9805897b23c969b70fdd313d2e16c846b17` | 97 focused / 217 full, zero skips, isolated build; device evidence remains open. |
| 00f foundation records | `foundation_docs_author` | `codex/settings-part-00f-foundation-records` | `dd75a9805897b23c969b70fdd313d2e16c846b17` | `4441122d6d612b0e9979880b33587a0f5115e768` | 217 full; documentation checkpoint integrated. |
| 02 navigation | `nav_author` | `codex/settings-part-02-navigation` | `4441122d6d612b0e9979880b33587a0f5115e768` | `d15cd7093330c6190d0f78a78d874bc5156707ec` | 229 full, zero skips/cancellations; base integrated. |
| 03a appearance | `appearance_author` | `codex/settings-part-03a-appearance` | `d15cd7093330c6190d0f78a78d874bc5156707ec` | `08d93be6af8a5712cb27cfe65e6a887cb6583b0a` | 243 full; base integrated. |
| 05a playback | `play_author` | `codex/settings-part-05a-playback` | `08d93be6af8a5712cb27cfe65e6a887cb6583b0a` | `808b893242aa44088011c78369e25e361e0196b9` | 269 full; playback and resume contracts integrated. |
| 07a live output | `live_author` | `codex/settings-part-07a-live-output` | `808b893242aa44088011c78369e25e361e0196b9` | `7cf4a8dc20d392404bb695f52b11a909c4821cbf` | 311 full; actual sustained HLS and direct TS remain unverified. |
| 08a Quick Settings | `quick_author` | `codex/settings-part-08a-quick-settings` | `7cf4a8dc20d392404bb695f52b11a909c4821cbf` | `e7ab8cc76a18de1dcc0c8b3f97348e497ece374e` | 327 full; browser and device limits remain. |
| 11b account UI | `account_ui_author` | `codex/settings-part-11b-account-ui` | `e7ab8cc76a18de1dcc0c8b3f97348e497ece374e` | `ae9b493b57ad58b8634ae0992999ecadf0cf508f` | 335 full reruns. Initial Node-parent run stalled; cause unknown. Later full ordinary/concurrency-4 and combined reruns were clean. |
| 13a account summary | `summary_author` | `codex/settings-part-13a-account-summary` | `ae9b493b57ad58b8634ae0992999ecadf0cf508f` | `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d` | 337 full, zero skips; current base gate. |

Each code candidate and the combined gate had an isolated build. Browser evidence used the real SettingsPage and adapter in isolated headless Chrome, memory storage and forced layout: one cold plus ten warm open/navigation/save runs. English cold/median/worst warm ms: open 11.1/0.15/0.4, navigation 2.8/0.05/0.3, save 1.1/0.3/0.5. Arabic at 130% text and high contrast: open 23.3/0.2/0.3, navigation 0.1/0/0.1, save 0.1/0.3/1.7. No sample exceeded 250 ms; 10 DOM nodes remained after each language's first and final teardown. These measurements do not claim paint or device timing.

## Remaining parts

| Part | State | Dependencies / blocker | Next step |
|---|---|---|---|
| 03b appearance options | NOT_STARTED | Base review, 03a, 11b | Begin after base checkpoint. |
| 04 localization | NOT_STARTED | Base review, 02, 08a | Begin when dependency contracts are reviewed. |
| 05b player automation | NOT_STARTED | Base review, 05a, 08a | Begin when dependency contracts are reviewed. |
| 07b live options | NOT_STARTED | Base review, 07a; applicable hardware evidence | Keep unsupported controls hidden until capability is proven. |
| 08b media tracks | NOT_STARTED | Base review, 08a, 04; verified capabilities | Require real action capability before exposing controls. |
| 11c privacy | NOT_STARTED | Base review, 11b, 05a | Begin when direct dependencies are reviewed. |
| 09 library | NOT_STARTED | Base review, 03b, 11c | Begin after dependencies integrate. |
| 10 guide | NOT_STARTED | Base review, 04, 11c | Begin after dependencies integrate. |
| 13b diagnostics | NOT_STARTED | Base review, 13a, 06 | Begin after dependencies integrate. |
| 12 family | BLOCKED | Family policy unresolved | Obtain approved policy and consumer inventory. |
| 14 playlists | PLANNED | Stable Xtream, 06, 07a and access rules | Start assigned phase work after stable Xtream; keep unsupported/direct TS options hidden until verified. |

## Current documentation assignment

Branch `codex/settings-part-00g-base-records`, baseline `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d`. Owned files: README, architecture, dependencies, decisions, progress and part-00g handoff. Current documentation commit is recorded separately by the author; no integration merge is implied.
