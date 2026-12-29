# Parts and reservations

Use branch codex/app-style-part-<slug> at /Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/<slug>. Each part starts from the latest approved integration SHA containing verified direct dependencies. Each owner also reserves their own tests and docs/app-style/parts/part-<slug>.md. Commit reviewed paths explicitly. No bulk staging, history rewriting, branch switching or merges by authors. Stop on unexpected changes. Integration owner verifies target, candidate, ancestry, status, diff, tests and independent review. Prefer fast-forward. Recheck the combined candidate for diverged work.

| Slug | Depends on | Author and exclusive area | Contract / cases |
| --- | --- | --- | --- |
| 00-baseline | Settings 293c71d | Orchestrator, central records | Baseline, recovery |
| 01-preference | 00 | Settings core, definitions and adapter capability | X03–08, persistence |
| 02-picker | 01 | Settings UI, preview | X01, X05–07 |
| 03-composition | 01 | Orchestrator, main, History routing | X02–03, X11–12 |
| 04-primitives | 03 | Shared view author, common UI and metrics | X07, X12–14 |
| 05-home | 02,03,04 | Home owner, pages/home | A01 B01 C01 |
| 06-catalogue | 03,04 | Catalogue owner, pages/movies, series and catalogue | A03–04 B03–04 C03–04 |
| 07-live | 03,04 | Live owner, pages/livetv | A02 B02, C02 fallback |
| 08-guide | 03 | Guide owner, GuideWindow | X09 X13–14, C02 |
| 09-timeline | 07,08 | Live owner, pages/livetv | C02 |
| 10-integration | 05,06,09 | Orchestrator, combined behavior and corrections | All 27 |
| 11-report | 10 | Documentation owner, central records | Evidence, limits, next action |

Parallelize disjoint work only. Serialize shared main, global tokens, translations and metrics. Read direct dependency handoffs before starting. The independent reviewer first verifies scope then code quality on exact candidate revisions, including handoffs. Track review disposition in progress. New corrections require fresh affected checks. No release with unresolved high/critical findings or missing required device evidence.

## Details extension

| Slug | Depends on | Author and exclusive area | Contract / cases |
| --- | --- | --- | --- |
| 19-details-core | 18 | Orchestrator, DetailsLayout | Logical movement and privacy-aware progress |
| 19a-details-art | 18 | art, DetailsArtwork | X09 X13 X14 |
| 19b-details-episodes | 18 | episodes, EpisodeWindow | X07 X12 X14 |
| 19c-details-combined | 19, 19a, 19b | Orchestrator, template, controller, base CSS, membership, denial route and translations | Shared mount, access and teardown |
| 20-details-sidebar | 19c | sidebar, sidebar.css | A05 A06 |
| 21-details-cinematic | 19c | cinema, cinematic.css | B05 B06 |
| 22-details-quick | 19c | quick, quick-browse.css | C05 C06 |
| 23-details-integration | 20, 21, 22 | Orchestrator, style imports, Settings, router and combined corrections | All 33 |
| 24-details-report | 23 | Orchestrator, shared documentation | Evidence and recovery |

## Independent layout extension

| Part | Depends on | Author and scope |
| --- | --- | --- |
| 25-preflight | Baseline and historical handoffs | Orchestrator, proposal and baseline |
| 26-style-core | 25 contract | style_core, Settings policy, persistence and bridge |
| 27-style-picker | 26 | picker, Settings, reset controls and screen miniatures |
| 28-style-routes | 27 and Part 18 admission | routes, composition root and route tests |
| 29-player-visual | 26 and playback contracts | player, shared VideoPlayer, Quick Settings, PlayerPage and fit help |
| 30-login-visual | 26 and public authentication contracts | login, form presentation and interaction |
| 31-combined | 25–30 | Orchestrator, exact local assembly and checks |
| 32-report | Reviewed 31 | Orchestrator, evidence and central records |

Use the exact SHA ledger in [progress](progress.md). Keep offline QA and proposal artifacts outside the application.
