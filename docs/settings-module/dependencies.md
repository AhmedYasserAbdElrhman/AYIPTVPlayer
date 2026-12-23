# Settings dependencies and ownership

## Part order

The dependency order below is the execution prompt's section 8 order. Case ownership follows each part; downstream work consumes handoffs and verified integration revisions.

| Part | Scope | Required predecessor or gate |
|---|---|---|
| `00-baseline` | T0 baseline, plan corrections, capability evidence | Approved starting revision and accessible inputs |
| `01-core` | T1 core contracts and adapters | 00 |
| `06-account-isolation` | T6 identity, migration and playback references | 01 |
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
| `12-family` | T12 F01–F02 | Approved policy and integrated-consumer inventory |
| `14-playlists` | T14 S01–S03 | Stable Xtream, 06, 07a and access rules |

## Gates and ownership

The foundation gate requires T1 injected ports, T6 verified ownership and T11a lifecycle safety together. T2 remains opt-in with a local synthetic build and must not combine shared and scoped writes. The base gate reviews the combined first eleven rows through 13a against plan section 10. T12 is pending an owner policy decision. T14 is approved within the standing local authority and planned as a removable extension; implementation waits only for the stable Xtream prerequisite and its assigned phase work.

One author owns one part branch and its assigned handoff. Shared files—including app entry, settings definitions, authentication, routing, storage, player components, shared tests and central records—need a single reserved writer at a time. Parallel work requires explicit owner approval, separate workspaces and disjoint owned paths. Central records are written only by the integration owner as an assigned documentation author on a dedicated part branch.
