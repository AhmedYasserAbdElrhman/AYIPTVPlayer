# Settings module progress

## Phase and gate

The prior base gate through T13a is preserved in the history below. Historical integration checkpoint `20fc8890a61d086e24fcffb84c8b32e9cf015344` covered T0–T13b before T12 and T14. The combined full suite passed 492 tests with zero failures or skips; default and scoped isolated builds passed. Synthetic local Xtream verification passed 331/331 focused admission, account, restore and network regressions. Twelve templates passed both builds; default/scoped JS bundle sizes were 502080/502040 bytes. Physical LG validation and direct MPEG-TS proof remain outstanding.

## Integrated parts

The historical rows through 13a were recorded at the prior base checkpoint `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d`. The appended extension rows record the exact approved candidate refs, sequential baselines and verification at their historical checkpoint `20fc8890a61d086e24fcffb84c8b32e9cf015344`.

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
| 13a account summary | `summary_author` | `codex/settings-part-13a-account-summary` | `ae9b493b57ad58b8634ae0992999ecadf0cf508f` | `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d` | 337 full, zero skips; historical base gate before T12 and T14. |
| 00g base records | `base_records` | `codex/settings-part-00g-base-records` | `2cf119994ad04a9d9390f2b2d04de2ea5e0c3d8d` | `581762931c4eecd7cef9a841582a115c3f167e8a` | 337 full, zero skips; docs checkpoint integrated. |
| 03b appearance options | `options_author` | `codex/settings-part-03b-appearance-options` | `581762931c4eecd7cef9a841582a115c3f167e8a` | `59b0582ad5fdd8d03f2aab8c658df949e45464f9` | 341 full, zero skips; integrated. |
| 04 localization | `locale_author` | `codex/settings-part-04-localization` | `59b0582ad5fdd8d03f2aab8c658df949e45464f9` | `75863b49b2fa96bc0df8ca366e5f9a1fc576b977` | 358 full, zero skips; integrated. |
| 05b player automation | `automation_author` | `codex/settings-part-05b-player-automation` | `75863b49b2fa96bc0df8ca366e5f9a1fc576b977` | `5d3e440869282716ae9c8c16a4eaa1dfed60608a` | 380 full, zero skips; integrated. |
| 07b live options | `live_options_author` | `codex/settings-part-07b-live-options` | `5d3e440869282716ae9c8c16a4eaa1dfed60608a` | `7abb156b62f20009da78c9bea9600ea43a20c8c9` | 395 full, zero skips; applicable physical behavior remains unverified. |
| 08b media tracks | `tracks_author` | `codex/settings-part-08b-media-tracks` | `7abb156b62f20009da78c9bea9600ea43a20c8c9` | `419d26ce1fdafe62d41226572232195da53e9ccb` | 413 full, zero skips; real track actions remain unverified. |
| 11c privacy | `privacy_author` | `codex/settings-part-11c-privacy` | `419d26ce1fdafe62d41226572232195da53e9ccb` | `38871a0914ad816d351a4ca725e112118f5c1c38` | 432 full, zero skips; integrated. |
| 09 library | `library_author` | `codex/settings-part-09-library` | `38871a0914ad816d351a4ca725e112118f5c1c38` | `0e73fa6331bbc94387093a8b66d517bb84c8847c` | 450 full, zero skips; integrated. |
| 10 guide | `guide_author` | `codex/settings-part-10-guide` | `0e73fa6331bbc94387093a8b66d517bb84c8847c` | `f0e8c5564e1c61ae931758fcbbe1d774e0436824` | 473 full, zero skips; integrated. |
| 13b diagnostics | `diagnostics_author` | `codex/settings-part-13b-diagnostics` | `f0e8c5564e1c61ae931758fcbbe1d774e0436824` | `20fc8890a61d086e24fcffb84c8b32e9cf015344` | 492 full, zero skips; historical pre-T12 and pre-T14 checkpoint. |

All listed earlier candidate refs were verified as ancestors of historical checkpoint `20fc8890a61d086e24fcffb84c8b32e9cf015344`; each row’s baseline is the prior integrated checkpoint. The combined full reruns had zero failures/skips; default and scoped isolated builds passed.

Each code candidate and the combined gate had an isolated build. Browser evidence used the real SettingsPage and adapter in isolated headless Chrome, memory storage and forced layout: one cold plus ten warm open/navigation/save runs. English cold/median/worst warm ms: open 11.1/0.15/0.4, navigation 2.8/0.05/0.3, save 1.1/0.3/0.5. Arabic at 130% text and high contrast: open 23.3/0.2/0.3, navigation 0.1/0/0.1, save 0.1/0.3/1.7. No sample exceeded 250 ms; 10 DOM nodes remained after each language's first and final teardown. These measurements do not claim paint or device timing.

## Final integrated parts

The following additions and corrections completed the earlier tracking table. Exact candidate refs were verified in the integration ancestry.

| Part | Author | Branch | Baseline / prerequisite | Final integrated SHA | Result and outstanding evidence |
|---|---|---|---|---|---|
| 00h extension records | `extension_records` | `codex/settings-part-00h-extension-records` | `20fc8890a61d086e24fcffb84c8b32e9cf015344` | `654a3f0eb5311551560faca5b48a8b2c60cd7e4c` | Documentation checkpoint; tests and build unchanged. |
| 12 family | `family_author` | `codex/settings-part-12-family` | `654a3f0eb5311551560faca5b48a8b2c60cd7e4c` | `a70c1ff7e43f1318d58cb210020458086d632831` | 528 full tests; policy-enforced consumer coverage. F01 applies owner-selected manual locks. The app does no adult-content classification. |
| 14 playlists | `playlist_author` | `codex/settings-part-14-playlists` | `a70c1ff7e43f1318d58cb210020458086d632831` | `ff87a87ba730c7effa4542b81372fc48548b6789` | 564 full tests after the post-T12 Xtream 331 check; source activation requires both feature flags. |
| 06a legacy recovery | `legacy_author` | `codex/settings-part-06a-legacy-recovery` | `ff87a87ba730c7effa4542b81372fc48548b6789` | `469eff111f6fae2480ff8874b542fe0dba298e13` | 591 full tests and 358 Xtream checks; ambiguous legacy records stay quarantined. |
| 06b integration corrections | `legacy_author` | `codex/settings-part-06b-integration-corrections` | `469eff111f6fae2480ff8874b542fe0dba298e13` | `ef1d0101ccacc86c17e8afe748465e6a59146e56` | 599 full tests and 365 Xtream checks; same-ID watch, journal proof and focus regressions fixed. |
| 00z integration report | `report_author` | `codex/settings-part-00z-integration-report` | `ef1d0101ccacc86c17e8afe748465e6a59146e56` | Final documentation SHA and review reported separately to the owner. | Documentation-only report and central record reconciliation. |

The Xtream regression sequence was post-T12 331/331, post-T14 331/331, post-06a 358/358, then post-06b 365/365. The combined review approved exact candidate `ef1d0101ccacc86c17e8afe748465e6a59146e56`. All final test runs passed 599/599 with zero failures, skips, cancellations or TODOs on Node v20.12.2. Default, Settings-only and combined isolated builds passed. Isolated build sizes and browser/synthetic QA are in [integration report](integration-report.md). No physical TV or real account test is claimed.

## Remaining gates and next action

Software integration is complete and ready for owner review. Physical LG 43UQ80006LD / webOS 7.6.0 validation remains open for D-pad, pointer, wheel, keyboard, Back/focus, playback preservation, lifecycle, actual Live transports, direct TS, L08, M01–M07 and measured device performance. Real provider behavior, cross-document atomicity and power-loss durability also remain unverified. Do not call those cases device-verified or recommend a TV release until evidence is collected. The owner retains `main`, push, install, deployment and release control.

## Current documentation assignment

Part 00z owns this file, `README.md`, `architecture.md`, `dependencies.md`, `decisions.md`, `integration-report.md` and its handoff on `codex/settings-part-00z-integration-report`, based on `ef1d0101ccacc86c17e8afe748465e6a59146e56`. Final documentation SHA and review status are reported separately to the owner. Final merge reference belongs in the owner report and must not be followed by a self-referential commit.
