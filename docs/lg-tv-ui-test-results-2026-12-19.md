# LG TV UI test results · 19 December 2026

[Test plan](lg-tv-ui-test-plan.md) · AY IPTV Player 1.0.0 · LG 43UQ80006LD

**11 failed · 2 passed · 2 blocked or incomplete** across 15 cases on the original TV build.

[Local verification after fixes](#local-verification-after-fixes) is separate. See the [20 December TV retest](lg-tv-ui-test-results-2026-12-20.md) for the updated build.

The most reproducible problems were the blank end of every long list, lost focus after scrolling or returning from Details, and clipped card borders. Backgrounding a movie also triggered an error and the app returned to Home.

## Device and method

- A webOS Inspector session from the owner's terminal reached the installed TV app. The TV reported webOS SDK 7.6.0, firmware 04.60.92, Chromium 87 and a 1920 × 1080 viewport. The app version came from the installed `appinfo.json`.
- Home showed 10,980 channels, 32,742 movies, 16,000 series, 10 Last Watched cards, 16 Favourites, and one New Episodes card.
- The UI ran on the physical TV. The owner used the physical remote for Home and the resume prompt's Back check. The remote model was not recorded. Inspector dispatched key events and measured the rendered document. A scroll-position jump tests list behavior after scrolling. It cannot reproduce the physical remote's wheel acceleration, transmission delay, or key repeat. Browser history navigation was used to exercise Back routes.
- Test writes were kept in memory on the TV. The underlying favourites, history, playback progress, and notification entries matched their starting values at the last check in each session. The checks compare values within each page instance. No logout, app update, or deletion of a personal favourite was performed.
- **Pass** covers the listed controlled checks on this device. **Fail** means at least one check produced a visible-state or functional defect. **Blocked** means an essential check remained unobserved with no confirmed failure. A successful subtest is recorded separately from its case verdict.

## Results by case

| Case | Test | Verdict | Observations and limits |
| --- | --- | --- | --- |
| 01 | End of list | Fail | The scroll limit was blank on all three screens in 3/3 attempts each. Up moved to the preceding item or row in shorter categories with 45 channels, 40 movies, and 23 series. Full-length physical holds were not measured. |
| 02 | Focus and Back | Fail | After a jump of 42 rows, Down left no item focused in all 9 trials. Returning from Details kept the category, query, and offset but lost the selected card in both grids. |
| 03 | Row height and clipping | Fail | The focus box crossed the lower edge by 8 px in Live TV and 18 px in both grids in 3/3 runs each. Moving down into a partial row correctly clamped to the last column present. |
| 04 | Seasons and episodes | Fail | Play → Down highlighted episode 1, bypassing visible season focus. A second Down left no focus in 3/3 runs. Continue worked. Seasons 1 and 2 switched correctly, the eight-episode panel scrolled 96 px without moving the page, and episode 3 opened with the matching title. |
| 05 | Categories and search | Fail | Matching results returned within 500 ms on all nine list trials. With no category matches, the Live TV sidebar was blank in 3/3 runs. The physical LG keyboard handoff was not tested. |
| 06 | Posters and logos | Blocked | Poster boxes stayed fixed in 15 samples and hidden failed images retained a fallback icon. Repeat passes were smoother on all three Movies visits. A full app restart before each first visit and a matching image-free catalogue were unavailable. |
| 07 | Live TV mini-player | Pass | In three controlled trials, channel changes marked the intended channel and reached playable media. Three Fullscreen returns retained the selected channel. A separate return kept channel index 25 and the 943 px offset. See the slower initial sample below. |
| 08 | Home rows | Fail | The 10 Last Watched and 16 Favourites cards stayed in view. With 100 temporary cards, removing the focused last card from the displayed list left no focus in 3/3 runs. Moving up and down restored it. New Episodes was reachable. |
| 09 | CSS effects | Pass | All five baseline and override comparisons ran. Original styles were restored. A 1,076 ms gap occurred with movie row promotion disabled. The comparisons do not establish that disabling an effect improves performance. |
| 10 | Player controls and resume | Fail | Physical Back returned to Details with Play focused 2.7 seconds after the prompt appeared. Yes and No set the requested positions but also paused playback. Timeout dismissed the prompt after 7,966 ms while playback continued. Retry states were not forced. |
| 10A | Backgrounding and reopening | Fail | The TV reported a pause-related TypeError when the movie was hidden. The owner saw state loss on return and the replacement page opened at Home. Live variants were not repeated. |
| 11 | Viewing-distance clarity | Fail | The viewer reported that focus or text was hard to see from their usual seat. Distance and the specific element were not recorded. Physical pointer handoff remains unverified. |
| 12 | Long titles and content states | Fail | Arrow navigation left a long test description at the top in 3/3 runs despite 1,278 px of scrollable text. Seven long movie titles fit in Details. English and mixed-script labels extended past card edges. An empty season was not tested. |
| 13 | Unresponsive controls | Fail | Settings gave no response to 3/3 OK presses or a click. Up still worked. With the play button focused, OK toggled playback twice. Two simulated button clicks left it paused. Login and physical keyboard checks were excluded or unavailable. |
| 14 | Startup and compatibility | Blocked | The signed-in reload still showed “Loading series…” at 42.5 seconds. Home then appeared. The first tested Down moved to Last Watched in a 125 ms sample. A fresh process launch, another webOS version, and signed-out startup remain unverified. |

## Measurements and reproduction notes

Values below are milliseconds on the TV. For arrows, the probe sampled the second animation frame after dispatch. For scrolling, it tracked changes in scroll position over 26 Down presses spaced at least 88 ms apart. A pause is the largest gap between consecutive observed movements. Search timings include a 205 ms wait for the app's 200 ms delay, then two frames. These estimates include probe overhead. They are separate from end-to-end remote-to-screen timings.

| Probe | Run 1 | Run 2 | Run 3 | Worst | Over target |
| --- | ---: | ---: | ---: | ---: | ---: |
| Live TV, first Down | 24 | 21 | 23 | 24 | 0/3 |
| Live TV, scrolling gap | 110 | 106 | 103 | 110 | 0/3 |
| Live TV, no matches to matching channels | 336 | 236 | 231 | 336 | 0/3 |
| Live TV while playing, first Down | 224 | 18 | 14 | 224 | 0/3 |
| Live TV while playing, scrolling gap | 115 | 104 | 119 | 119 | 0/3 |
| Live TV, OK to channel marker sample | 159 | 99 | 160 | 160 | 0/3 |
| Movies, first 10-row pass after opening the list, maximum gap | 384 | 329 | 309 | 384 | 0/3 |
| Movies, same route on repeat, maximum gap | 326 | 195 | 254 | 326 | 0/3 |
| Movies, first Down | 76 | 13 | 26 | 76 | 0/3 |
| Movies, scrolling gap | 404 | 418 | 350 | 418 | 0/3 |
| Movies, no matches to matching titles | 480 | 360 | 358 | 480 | 0/3 |
| Live TV, Up from last channel in 45-item category | 33 | 33 | 33 | 33 | 0/3 |
| Movies, Up from four-card final row | 86 | 107 | 59 | 107 | 0/3 |
| Series, first Down | 161 | 37 | 51 | 161 | 0/3 |
| Series, scrolling gap | 397 | 474 | 380 | 474 | 0/3 |
| Series, no matches to matching titles | 440 | 363 | 482 | 482 | 0/3 |
| Series, Up from five-card final row | 160 | 29 | 29 | 160 | 0/3 |
| Last Watched, slowest Right | 55 | 35 | 43 | 55 | 0/3 |
| Favourites, slowest Right | 167 | 45 | 46 | 167 | 0/3 |
| Player, Right seek to second frame | 456 | 28 | 30 | 456 | 1/3 |
| Player, Left seek to second frame | 19 | 30 | 39 | 39 | 0/3 |

On the initial exploratory mini-player pass, the first Down took 305 ms to the second frame and the slowest key took 376 ms. All three controlled repeats above were faster. A second-frame sample cannot establish exactly when the picture first changed.

### Rendering comparisons

Each override was applied separately and removed. These are the largest scroll gaps per pass. Image loading varied between runs, so a faster pass cannot establish the cause of a stall.

| View and effect | Baseline in ms | Effect disabled in ms | Computed style check |
| --- | --- | --- | --- |
| Live TV row promotion | 110 / 106 / 103 | 135 / 194 / 213 | `transform` → `auto` → `transform` |
| Movie row promotion | 404 / 418 / 350 | 406 / 354 / 1076 | New rows used `auto`, then restored to `transform` |
| Movie border transition | 404 / 418 / 350 | 256 / 375 / 273 | 80 ms → 0 → 80 ms |
| Movie poster fade | 404 / 418 / 350 | 191 / 236 / 231 | 200 ms → 0 → 200 ms |
| Episode navigation with and without Details blur | 36 / 35 / 33 | 186 / 20 / 33 | Blur removed, brightness preserved and blur restored. These are the slowest Down samples per pass. |

The resume prompt's left/right focus samples were 53 / 19 / 19 ms with `blur(16px)` and 23 / 27 / 23 ms with the backdrop filter disabled. The override was removed between comparisons. Each pair was measured during a single prompt opening.

### Where the list goes blank

- On Live TV the row container measured 746,640 px, exactly 10,980 × 68. The scrollable area measured 1,493,280 px. The maximum scroll position showed zero visible rows on three of three runs.
- Movies had 5,457 rows at 380 px. The row container measured 2,073,660 px and the scrollable area measured 4,147,336 px. The maximum scroll position showed zero visible rows on three of three runs.
- Series had 2,667 rows at 380 px. The row container measured 1,013,460 px and the scrollable area measured 2,026,936 px. Again, zero visible rows at the bottom on three of three runs. Series cards extended 18 px below the grid.
- In the original build, both the viewport and spacer received the full list height in [VirtualList.js](../src/components/VirtualList/VirtualList.js). Their combined height is consistent with the extra scroll range. The channel card was 76 px tall on a 68 px step. A sampled movie card was 390 px tall on a 380 px step. In the focused position, the channel extended 8 px below its scroll box and the movie extended 18 px.
- In Movies, an Inspector wheel event moved the grid to 4,560 px. Down jumped back to 380 px and left no focused item. Returning from Details restored the category, query and 2,923 px offset, but the original card was no longer focused.

### Backgrounding

While a movie was playing, the owner left the app and reported losing its state on return. Inspector recorded a `TypeError` mentioning `pause` when the app was hidden. The original page disconnected. The replacement page had a different Inspector target and showed Home. This confirms a new page instance. The reason webOS replaced it is unknown.

In the original build, the [visibility handler](../src/main.js) called `this._currentPage._player.pause()`. The [VideoPlayer class](../src/components/VideoPlayer/VideoPlayer.js) lacked a public `pause()` method. This explains the exception in the reviewed code. Whether audio continued while hidden was not confirmed.

### Playback and resume

- The selected movie was 5,292 seconds long. The temporary saved position was 62 seconds. Right and Left each requested a 10-second change in all three pairs. This measures the requested time, not whether the decoder ultimately played that exact frame.
- Yes sought once to 1:02 and No stayed at the start. In three follow-up trials playback was running immediately before OK and paused 1.65 seconds afterward (two Yes and one No). No input kept the player open, with approximately seven seconds played when sampled.
- Both the simulated Back event and the owner's physical remote returned to Details. In the physical test the prompt appeared at 406,943 ms and the player disappeared at 409,636 ms on the page clock. The owner confirmed landing on Play.

### Home test data

For the removal check, the test supplied a temporary 100-card list and then 99 cards through the app's `fav:changed` event. It exercised Home's update and focus handling without using the red button on a saved item. The real 16-card list was restored. This test does not verify persistence of a physical red-button removal.

### Long descriptions and card text

Seven real movie titles with 41–49 characters opened in full on Details. In the grid their text boxes extended 145–191 px beyond the card edge. None of the sampled movie descriptions exceeded the panel height, so the test temporarily repeated the displayed plot in the running page. The panel had 1,408 px of content in 130 px of visible height. Six Down presses and two Up presses moved focus between Play and Back but left the scroll offset at 0 in three runs. Direct scrolling reached 1,278 px. The original plot was restored immediately. This isolates the remote navigation problem from the ability of the panel to scroll.

### Signed-in reload and cleanup

After removing the temporary test code, the app was reloaded to discard in-memory test history. The slowest of the first seven fetches took about 40.3 seconds. At 42.5 seconds the splash screen still showed “Loading series…”. The app reached Home shortly afterward. This was a page reload inside the installed app. It does not measure a full webOS process start or isolate server time from client processing.

The first tested Down moved from Live TV to Last Watched. Up returned to Live TV. A final check found no splash screen, video, temporary stylesheet, or test helper. Native storage writes were restored. Home again showed 10 Last Watched cards, 16 Favourites, and one New Episodes card, with the original catalogue counts. The test client was disconnected.

## Separate local checks

All eight tests in `tests/VideoPlayer.test.js` passed on the Mac using `node --test tests/VideoPlayer.test.js`. These tests use a simulated video element and do not contribute to the TV verdicts.

## Local verification after fixes

All 72 tests passed with `node --test tests/*.test.js`. The Vite production build and local webOS IPK packaging succeeded. An isolated Chrome profile exercised the bundle at 1920 × 1080 with generated catalogues and simulated media events. No personal account, real stream, remote or TV was used for this follow-up. There were no uncaught page errors. Broken-image checks deliberately returned HTTP 404.

| Case | Local observation | Remaining TV check |
| --- | --- | --- |
| 01 | The last channel, movie and series were visible at the scroll limit with 10,980, 32,742 and 16,000 items respectively. | Physical wheel and held Down |
| 02 | After a 42-row jump the next arrow restored visible focus. Both filtered grids returned to one selected card. | Physical Back and wheel handoff |
| 03 | Measured borders stayed inside the viewport and row after repeated Down presses. Unit tests covered a partial final row. | Real TV spacing and scrolling speed |
| 04 | Play led to seasons, then episodes. Back returned to episode 3. Empty seasons showed a message. | Repeat with real Continue history and long seasons |
| 05 | Mixed-case filtering, a pending search on keyboard dismissal, and Live TV no-match feedback passed. | LG keyboard handoff |
| 06 | Failed sample posters retained the fallback. Channels had a text fallback. | First versus repeat visits, real image decoding and memory |
| 07 | Simulated live playback restored Fullscreen and returned to the mini-player with channel focus. | Real channel changes, audio and timing |
| 08 | Removing card 100 focused card 99. The empty-row test returned focus to Favourites. | Physical red button on disposable data only |
| 09 | No new effect timing comparison was run. | Recheck rendering on device if performance changes |
| 10 | Simulated Yes, No, Back, timeout, held OK, seek, pointer and retry tests passed. Browser history Back dismissed only the prompt. | Physical Back and decoder behavior |
| 10A | A simulated hide paused playback. Reloading restored a paused movie at 91 seconds, with Back to Details and the original grid. Live Fullscreen also restored. | Actual suspension, process replacement, hidden audio and reconnect |
| 11 | Default focus colors and a High contrast option are implemented. The setting toggled in Chrome. | Viewer assessment from the usual seat |
| 12 | Mixed-script labels stayed inside cards. Long descriptions scrolled by arrow, and empty seasons remained navigable. | Long provider titles and screen edges on TV |
| 13 | Settings worked with OK and a click. Done and Back returned focus. Simulated controls acted once per press. | Pointer and physical keyboard behavior |
| 14 | Home was usable while Series was held pending. A separate empty profile reached Login and accepted Down, OK and Escape. | On-device timing and other webOS versions. Keep logout skipped on the owner's TV. |

Recovery uses a single-use record for up to 30 minutes. It requires a matching account and history entry. If the stored series history points to a different episode, the app falls back to Home to avoid playing the wrong episode. A normal return from suspension clears the record.
