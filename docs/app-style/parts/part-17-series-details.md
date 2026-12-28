# Part 17 · Series Details and episode switching

## Checkpoint

IMPLEMENTED. The Part 17 author owns the scoped code and regression tests. Independent re-review and end-to-end simulated browser verification are pending. The coordinator owns integration.

- Worktree `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/17-series-details`, branch `codex/app-style-part-17-series-details`.
- Baseline `9c32813b8e0211d17166647487cc1e43a84920a3` matched the clean integration baseline. Node 20.12.2 baseline verification passed all 816 tests.
- S17-01 covers the buffered Xtream catalogue reader's task-yield overhead and continued event-loop responsiveness. S17-02 covers opening a Home New Episodes card with immediate status, deduplication and cancellation. S17-03 covers intentional episode changes with fresh exact-series verification and uninterrupted tracking until admission.
- Fresh independent series and category reads, provider eligibility, family admission and exact episode validation remain required where already enforced. Part 10a and Part 12 define these contracts.
- Initial trace found a zero-delay timer per 96 KiB parser batch and replacement of live same-target requests on repeat activation. Focused tests reproduced all three before the source changes.

## Implementation and verification

| Case | Behavior | Evidence |
| --- | --- | --- |
| S17-01 | Full Xtream lists still parse in 96 KiB batches. An early task yield lets input paint, then fast batches share an 8 ms time slice. Aborted buffered reads release the reader. | AUTOMATED red showed three timers for a small buffered fixture. The candidate uses one. A synthetic clock drives the second yield and cancellation, and the existing real-timer test checks pending input and exact ordered output. |
| S17-02 | Home displays localized loading status for the active card. Repeated activation does one independent provider read. Moving focus, Back, hide, teardown and replacement invalidate the pending request. The status and listener are disposed when the request ends. Only verified and still permitted content opens Details, including after family proof. | AUTOMATED red showed two access requests per duplicate activation. The regression defers reads, changes focus, cancels with Back, accepts a new activation and verifies that stale responses never mount Details. Existing provider and family tests cover newly locked cards and fresh admission. |
| S17-03 | Covered episode switches share one pending verification for the same target and current episode. Cancellation propagates to series and exact-episode requests. Prior playback, index and progress stay active through admission. Native Back cancels verification before asynchronous Details restoration, and direct teardown aborts the transfer. Plain navigation submits the selected source directly to the decoder when the season is already loaded. | AUTOMATED red showed duplicate provider reads. The regression verifies a single fresh exact-episode lookup and one commit after admission. Hide and plain next tests check cancellation and the absence of provider requests, respectively. Follow-up tests confirm that closing a History overlay keeps the request active, and leaving Player cancels stale work without a source or progress commit. |

The focused four-file suite initially passed 182 tests. The final targeted pass selected 12 cases with zero failures. The red logs are `/private/tmp/series-part17-red.log` and `/private/tmp/series-part17-home-red.log`. The targeted log is `/private/tmp/series-part17-targeted.log`. The original candidate gate passed 820 tests and three isolated builds. Its logs are in `/private/tmp/aystyles.v2ZLLIGA/check-09f532e6.bNCZef`. Independent review requested cancellation on native Back and direct teardown. The follow-up regressions failed before the correction and pass after it. Their logs are `/private/tmp/series-part17-history-red.log` and `/private/tmp/series-part17-history-green.log`.

### Handoff

- Dependencies are the integration baseline, Part 10a fresh notification admission and Part 12 family playback admission. There are no dependencies on another in-progress part.
- Source changes are in `src/api/{readCatalogue,XtreamClient}.js`, `src/main.js`, `src/pages/home/home.{js,html,css}` and `src/pages/player/PlayerPage.js`. Tests are in `tests/{Catalogue,ContentAccess,EpisodePreferences,PlayerPage}.test.js`.
- The catalogue parsing format, provider eligibility and playback admission contracts are unchanged. No settings, storage migrations or package changes. The task does not require transfer or decoder policy changes.
- Rollback is a coordinated revert of the Part 17 commit on the authorized integration branch, followed by its test and build gate.
- Repeat exact-candidate review and the isolated gate after the lifecycle correction. Simulated browser timing evidence is recorded separately. The coordinator records the exact candidate SHA and QA artifacts in the shared Part 17 progress tracker. Physical LG timings remain unverified.
- The coordinator verifies the exact follow-up candidate and remaining QA before any authorized integration. No device, deployment or publishing activity is authorized.
