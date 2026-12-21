# LG TV retest · 20 December 2026

[Plan](lg-tv-ui-test-plan.md) · [Original run](lg-tv-ui-test-results-2026-12-19.md)

[UI work queue](lg-tv-ui-issues.md) · [Playback, startup and webOS lifecycle work queues](lg-tv-non-ui-issues.md)

The TV now reaches the end of all three lists. Focus returned to the original card and scroll position in all six filtered-grid trials. Physical Back dismissed the resume prompt and kept the movie open. The viewer-approved text and player changes are installed. The main playback concern is an intermittent stall near the beginning of Harry Potter.

Across 15 cases, **5 passed the sampled checks, 7 missed a timing target, 1 reproduced a playback stall and 2 had incomplete coverage**. These results combine the main run and targeted follow-up checks. Only the checks listed under the follow-up were repeated on the final installation.

## Test conditions

- The owner's LG 43UQ80006LD ran AY IPTV Player 1.0.0 at 1920 × 1080 on webOS 7.6.0. Two builds share this version. The main run used the first set of fixes. The [follow-up](#follow-up-build) used the second in-place installation with the approved styling and faster Favourites removal. The first 12 characters of the local JavaScript bundle hashes were `637bd6c06412` and `3fc08f22e504` respectively.
- Home reported 10,980 channels, 32,752 movies, 16,006 series, 10 Last Watched cards, 16 Favourites and two New Episodes cards.
- Inspector sent keys, clicks and scroll offsets to the real app. The viewer assessed readability and used the physical remote for the resume prompt and app switch. Scripted scrolling does not reproduce wheel acceleration, held-key repeat or the LG keyboard.
- Test writes stayed in memory. At the moment the app was hidden, all six underlying saved values matched their pre-test values, including history, progress and favourites. The new page showed 50 history entries and 16 favourites, matching the original counts. All 50 entries had timestamps. No history or progress timestamps fell within the retest window. No test player, injected styles, storage overrides or recovery marker remained. The restart cleared the comparison data in session storage, so a byte-for-byte comparison across sessions was unavailable. No logout or deletion of personal entries was needed.
- Times below are milliseconds. Key samples end at the second animation frame. Search includes polling and two frames. Scroll gaps measure time between sampled movements with input spaced by at least 88 ms. These estimates include probe overhead. Back measurements include a 100 ms observation delay and page loading, so they are reported separately.
- The verdicts apply to the tested variants. A timing miss counts as a failed timing check under the plan. The last column identifies untested variants. The proposed limits were 250 ms for a key, 500 ms for a search and under 500 ms between scrolling movements.

## Results by case

| Case | Result | Evidence and limits |
| --- | --- | --- |
| 01 · End of list | Timing miss | The last row was visible in 9/9 trials. Scroll heights exactly matched the content. Up worked in shorter lists of 34 channels, 38 movies and 45 series. One movie Up took 252 ms. Full-length physical holds remain unmeasured. |
| 02 · Focus and Back | Timing miss | The next Down after large jumps gave visible focus in 9/9 trials. Reverse navigation worked. All six filtered returns kept one focus, the same ID, category, query and exact offset. One movie Details opening sampled at 260 ms. |
| 03 · Row height | Pass | No clipped focus borders during the repeated 16-key runs. Both long grids ended in four cards and navigation clamped to the available column in the short categories. |
| 04 · Seasons and episodes | Pass | Play → season → episode worked in 3/3 trials. A ten-episode panel scrolled 140 px with no page movement. A two-season series switched correctly. After waiting for the player label to populate, the chosen episode ID, index and displayed title matched for episode 5 and episode 3. Back returned to the correct episode. |
| 05 · Search | Timing miss | No-match feedback, replacement searches and immediate keyboard dismissal followed by arrows worked in 9/9 trials, including Live TV category search. One movie query took 509 ms. The physical LG keyboard was not tested. |
| 06 · Images | Partial | Posters and logos loaded progressively without overflowing sampled cards. Comparable image-free data and full cold visits were unavailable on the TV. |
| 07 · Live mini-player | Timing miss | The channel marker, Fullscreen return, selected channel, offset and adjacent-channel change worked 3/3. The first OK took 569 ms and first Down took 296 ms. Only the first stream reached playable media within the initial observation window. Two were still loading after 7.6 seconds. |
| 08 · Home rows | Timing miss | No focus loss across the 10 recent and 16 favourite cards. New Episodes was reachable. Removing card 100 from a temporary list moved focus to card 99 in all six trials. The new build brought all three removal times under 150 ms. Some Right presses still exceeded 250 ms. No personal favourite was removed. |
| 09 · Rendering effects | Pass | Five temporary style comparisons ran. Baseline focus stayed visible and measured scroll gaps stayed below 500 ms. See the comparisons below. |
| 10 · Player and resume | Fail | All three seek pairs requested ±10 seconds. Two OK presses and two pointer clicks toggled once each. Yes sought to the saved position and No stayed at the start. Neither paused playback. Physical Back closed only the prompt after 4.13 seconds. Timeout closed after 7.99 seconds. Playback stalled near the beginning, including under the prompt. Retry exhaustion was not forced on the TV. |
| 10A · Background and return | Pause passed, physical recovery blocked | The player paused at 35.2 seconds and the viewer heard no audio in the other app. The TV opened a new page at Home. The in-memory recovery record disappeared with the old page. An isolated webOS simulation restored the position. Real process recovery, a same-process return and live backgrounding remain unverified. |
| 11 · Readability | Pass on reviewed screens | The viewer approved the cyan browsing focus, larger text and expanding titles, plus a white ring with purple controls in the player. The installed styles matched the preview. Physical pointer handoff remains unverified. |
| 12 · Long text | Pass on sampled titles | All six long test plots reached the end, scrolled back up and returned to Play. Six first-row and eight subsequent focused movie titles fit in the preview. All twelve sampled Movies and Series titles matched their headers after installation. Empty seasons were checked locally. |
| 13 · Controls | Timing miss | Settings, High contrast, Done, Back, simulated clicks, playback and seek controls worked. Settings retained the contrast choice when reopened. The original choice was restored. Three OK presses after the 100-card test exceeded the target on the final build. Physical pointer and Login keyboard remain unverified. |
| 14 · Startup | Timing miss | Home accepted Down before the catalogue counts finished. Three first-key samples during the splash fade and one after it exceeded 250 ms. The actual app switch also reached signed-in Home, with no precise launch time. Login was checked in a separate empty profile. Logout was skipped. No older webOS hardware was available. |

## Three trials per measurement

| Measurement | Live TV | Movies | Series |
| --- | --- | --- | --- |
| First Down | 35 / 24 / 23 | 200 / 129 / 55 | 99 / 120 / 68 |
| Largest scrolling gap | 101 / 103 / 114 | 308 / 397 / 285 | 234 / 154 / 200 |
| Down after a jump of at least 42 rows | 25 / 38 / 39 | 155 / 51 / 49 | 162 / 42 / 52 |
| Up from the last short-list row | 29 / 28 / 31 | 252 / 203 / 150 | 115 / 154 / 132 |
| Search after no matches | 419 / 287 / 304 | 509 / 386 / 400 | 337 / 279 / 368 |
| Open Details | — | 260 / 141 / 166 | 250 / 143 / 157 |
| Back until grid focus was observed | — | 420 / 277 / 453 | 553 / 355 / 319 |

The first opening of each list took 829 ms for Live TV, 641 ms for Movies and 592 ms for Series to show a card and reach the second frame. These are list loading measurements. During live playback, channel markers appeared in 569/62/62 ms and Down took 296/32/25 ms. Scrolling gaps peaked at 157/140/120 ms.

## Harry Potter startup stall

The first exploratory opening took about 6.2 seconds through the ready check and an additional 800 ms observation period combined. The player clock still read zero. In a separate trace, the TV signalled `canplay` at 1.35 seconds and `playing` at 1.38 seconds. At 2.91 seconds it signalled `waiting` with the playback clock at 0.26 seconds. The clock was still there at 6.39 seconds. The spinner returned and the app produced 309 animation frames, with a largest observed gap of 232 ms. No media error was reported. In a later trial the clock advanced normally again.

This reproduces a media stall. The evidence cannot distinguish server throughput, network buffering and the native TV decoder. Successful seek requests and a responsive overlay do not establish smooth playback.

## Rendering comparisons

Each value is the maximum observed movement gap for one run, except for the prompt, which uses Right to change the selection. CSS changes were temporary. Image and stream loading varied.

| Effect | Original | Disabled |
| --- | --- | --- |
| Live row `will-change` | 101 / 136 / 209 | 114 / 103 / 100 |
| Movie border transition | 258 / 320 / 220 | 240 / 236 / 221 |
| Movie poster fade | 357 / 227 / 234 | 209 / 245 / 246 |
| Details blur with brightness preserved | 180 / 121 / 163 | 314 / 132 / 142 |
| Resume backdrop blur | 82 / 163 / 62 | 88 / 119 / 65 |

The measured styles changed as expected. No single comparison establishes causation. The focused selection stayed visible in all runs.

## Follow-up build

The revised styling uses 28 px category labels, 24 px card titles, two lines on unfocused cards and extra space for the focused name. The selected title also appears above the Movies and Series grids. Browsing retains cyan focus. Player buttons use a round white ring and purple fill. High contrast uses yellow focus. Removing one favourite now reuses the remaining cards and posters.

The local deployment files matched the tested production bundle byte for byte. Without preview overrides, the TV reported the expected sizes on all three lists. Six sampled cards on each screen fit inside their containers. The two grids still had six columns. The header cleared on leaving the grid. All nine final-row checks and all nine jump-and-reverse checks passed again. The slowest Down after a jump took 249 ms.

| Home measurement in ms | First build | Follow-up build |
| --- | --- | --- |
| Slowest Right in Last Watched | 255 / 128 / 82 | 208 / 118 / 257 |
| Slowest Right in Favourites | 417 / 124 / 139 | 270 / 123 / 127 |
| Remove the last of 100 temporary favourites | 377 / 444 / 400 | 132 / 146 / 109 |
| Open Settings with OK after the long row | 201 / 139 / 83 | 333 / 319 / 279 |

An independent series of simulated Settings clicks from idle Home took 21/22/19 ms. The input method and preceding workload differed, so these samples cannot identify the source of the slower OK presses.

### Signed-in startup

Inspector reloaded the installed page three times per build. Times start at page navigation, excluding webOS process startup. Both builds showed Initializing, then Authenticating, then Home. The Down probe ran two animation frames after Home gained focus in the first build and two frames after the splash disappeared in the final build. This tests different points in startup, so the two sets of Down timings cannot be used to attribute a speedup to the style changes.

| Measurement in ms | First build | Follow-up build |
| --- | --- | --- |
| Home gained focus | 1,985 / 1,070 / 690 | 918 / 699 / 627 |
| Splash removed | 2,809 / 1,884 / 1,417 | 1,641 / 1,525 / 1,342 |
| First Down to second frame | 805 / 566 / 625 | 295 / 98 / 81 |
| Live TV count ready | 3,258 / 2,176 / 1,713 | 2,074 / 1,522 / 1,526 |
| Movies count ready | 8,492 / 5,673 / 7,744 | 5,329 / 5,084 / 5,461 |
| Series count ready | 6,425 / 4,168 / 4,337 | 3,946 / 3,744 / 4,689 |

Down moved to Last Watched on all six attempts. Three separate sandboxed copies of the final build with empty storage showed Login focus at 227/118/137 ms. Down and Up worked in all three. This checks the Login UI in the TV browser, independently of the owner's signed-in app. A full signed-out device launch and physical keyboard remain untested.

### Background recovery with isolated data

The webOS browser ran two sandboxed copies of the final bundle with a fictitious account, simulated media, simulated browser history and network access disabled. The first copy paused and saved the test movie at 35.2 seconds. A fresh copy received only the generated history, progress and recovery values. It opened the movie paused at 35.2 seconds, consumed the record once and showed no resume prompt. One OK resumed playback. Two Back actions returned to Details and the selected movie card. No errors were observed. The main app's stored history, progress, favourites and recovery state were unchanged.

### Local checks

All 73 automated tests passed. The production bundle and webOS IPK built successfully. A separate 1920 × 1080 Chrome run with generated data and simulated media events checked the larger labels, six-column grids, player focus, removal from 100 favourites and signed-out navigation. In that environment, a fresh page restored a paused movie at 91 seconds, Back returned to Details and the original grid, and a live channel reopened in Fullscreen. Those recovery checks used an isolated writable profile. They do not settle how the TV handles a real process restart.
