# Settings dependencies and ownership

## Part order

| Part | Scope | Required predecessor or gate |
|---|---|---|
| `00-baseline` | T0 baseline and capability evidence | Approved inputs |
| `01-core` | T1 core contracts and adapters | 00 |
| `06-account-isolation` | T6 identity and scoped persistence | 01 |
| `11a-retention` | T11 lifecycle and copy contracts | 06 |
| `02-navigation` | T2 page, navigation and controls | 11a |
| `03a-appearance` | T3 A01–A07 | 02 |
| `05a-playback` | T5 P01–P06, P09 | 02 |
| `07a-live-output` | T7 L01, L04, L06 | 05a |
| `08a-quick-settings` | T8 NAV5 and supported M07 | 03a, 07a |
| `11b-account-ui` | T11 U02–U05 | 11a, 02, 03a |
| `13a-account-summary` | T13 U01 | 02, 06 |
| `03b-appearance-options` | T3 A08–A09, B03 | Base review, 03a, 11b |
| `04-localization` | T4 I01–I03 | Base review, 02, 08a |
| `05b-player-automation` | T5 P07–P08 | Base review, 05a, 08a |
| `07b-live-options` | T7 L02–L03, L05, L07–L08 | Base review, 07a, applicable hardware evidence |
| `08b-media-tracks` | T8 M01–M06 | Base review, 08a, 04, verified capabilities |
| `11c-privacy` | T11 U06, H01–H05 | Base review, 11b, 05a |
| `09-library` | T9 B01–B02, B04–B08 | Base review, 03b, 11c |
| `10-guide` | T10 G01–G04, N01–N03 | Base review, 04, 11c |
| `13b-diagnostics` | T13 C01–C07 | Base review, 13a, 06 |
| `12-family` | T12 F01–F02 | Approved policy and consumer inventory |
| `14-playlists` | T14 S01–S03 | Stable Xtream, 06, 07a, assigned phase work and applicable access rules |

## Family protection constraints

T12 is integrated. F01 and F02 apply across integrated consumers. F01 is owner-selected manual locking for channels, movies, series and groups. The app performs no adult-content classification. T14 uses the same access enforcement.

## Gates and ownership

The foundation gate combines T1, T6 and T11a. Historical checkpoint T0–T13b at `20fc8890a61d086e24fcffb84c8b32e9cf015344` preceded T12 and T14. The final candidate is `ef1d0101ccacc86c17e8afe748465e6a59146e56`. Physical LG validation remains open.

Each part has one author, branch and handoff. Shared application, authentication, routing, storage, player, shared-test and central-documentation paths require one reserved writer at a time. Parallel work needs owner approval, separate workspaces and disjoint paths. Only the integration owner updates central records on an assigned docs branch.


## Final integration checkpoint

All planned parts are integrated at `ef1d0101ccacc86c17e8afe748465e6a59146e56`, including correction 06a on top of 14 and correction 06b on top of 06a. The exact final part refs are in `progress.md`; each was checked as an ancestor of the candidate. Final combined review approved the exact candidate after corrections to same-ID watch preservation, journal proof and Home Settings focus. All 599 Node tests and three isolated builds passed. Synthetic stable-Xtream regressions passed 331/331 after T12, 358/358 after 06a, 331/331 after T14, and 365/365 after 06b.

T12 is no longer pending. F01–F02 apply across integrated consumer paths. F01 is manual user-selected locking and the app does no adult classification. T14 follows the stable Xtream gate and is removable by omitting `VITE_SETTINGS_PLAYLISTS`. Do not disable `VITE_SETTINGS_MODULE` after scoped retention creates a marker. Hardware gates remain: direct TS, L08 HLS rate effect, M01–M07 actual track behavior, physical navigation, lifecycle and performance. No case row means provider or device evidence. See the [integration report](integration-report.md) for scope, consumer paths and limits.
