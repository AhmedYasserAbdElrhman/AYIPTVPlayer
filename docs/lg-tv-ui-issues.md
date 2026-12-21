# LG TV UI issues

20 December 2026 · LG 43UQ80006LD · 1920 × 1080

[Original TV results](lg-tv-ui-test-results-2026-12-20.md) · [Test plan](lg-tv-ui-test-plan.md) · [Agent handover and open issues](lg-tv-non-ui-issues.md) · [Inspector link and reconnect steps](lg-tv-non-ui-issues.md#last-inspector-session)

**UI-01 is closed on this TV.** The installed update returned from Favourites to Last Watched in 105 / 84 / 95 ms across three separate page loads. All three met the 250 ms target and restored focus. The installed JavaScript and CSS matched the package byte for byte (SHA-256 prefixes `1c0cf7c30214` and `191b059ba8e0`).

| ID and cases | Status | Result |
| --- | --- | --- |
| **UI-01 · Home and Settings** (08, 13) | Passed on the installed update | Worst first return was 105 ms. Repeat visits, 100 temporary favourites, row navigation, removal and Settings also passed. |
| **UI-02 · Search** (05) | Passed | Movies search peaked at 359 ms. All 6 Movies and Series handoffs retained one visible matching result. |
| **UI-03 · Movie grid and Details** (01, 02) | Passed | Up peaked at 206 ms. The Details title appeared within 221 ms. Back restored the selected item and offset in all 3 trials. |
| **UI-04 · Live TV feedback** (07) | Passed with simulated media readiness | The marker appeared within 167 ms. Down peaked at 34 ms. Fullscreen Back preserved the channel and offset in all 6 trials. Real stream startup remains under **MEDIA-02**. |

Times are milliseconds in trial order. The LG Inspector dispatched input and measured elapsed time through two animation frame callbacks as a proxy for visible feedback. This excludes physical remote latency and cannot establish the exact panel presentation time. The targets are 250 ms for input and 500 ms for search. UI-02 through UI-04 retain their previous on-device results. The latest changes only affect Home.

## UI-01 · Home and Settings

### First return to Last Watched

**Reproduction.** From Home, open Favourites, move to the last card, then press Up, Left and OK. Verify that Last Watched is active with exactly one focus, the Favourites row is hidden and the thumbnails fit. Measure the first return on three separate page loads. Keep repeat visits separate.

**Diagnosis.** The original test missed the 250 ms target once (91 / 292 / 69 ms). With only four thumbnails loaded, the follow-up took 118 / 87 / 91 ms. Once all ten were available, the first measured return took 302 ms. The handler finished in 1 ms. The trace recorded 238 ms of compositing and 127 ms of image decoding, which can overlap. Six source images were 1,240 × 1,269 px. A temporary comparison on the same TV using smaller copies of those six took 81 / 73 / 110 / 91 ms.

**Fix.** [Home](../src/pages/home/home.js) limits this optimization to the Last Watched row (up to ten cards). [RecentCard](../src/components/RecentCard/RecentCard.js) prepares oversized images once at the card’s display size, keeps the aspect ratio and reuses the result when the row reappears. The original poster stays visible if resizing is unavailable or fails. Details continues using the original artwork.

**Installed retest.** The first trial used the in-place deployment launch. Two page reloads supplied the other first visits. All ten original thumbnails were loaded before each switch. The TV reused all six resized images, kept them within their cards and returned to one focused, active Last Watched tab. No temporary styles or image replacements were applied in these trials.

| Installed update | Three trials (ms) | Worst | Misses |
| --- | --- | ---: | ---: |
| First visit to Favourites (16 saved entries) | 212 / 53 / 58 | 212 | 0/3 |
| **First return to Last Watched** | **105 / 84 / 95** | **105** | **0/3** |
| Open Settings after first return | 103 / 92 / 79 | 103 | 0/3 |
| Repeat visit to Favourites | 22 / 98 / 75 | 98 | 0/3 |
| Repeat return to Last Watched | 95 / 75 / 66 | 95 | 0/3 |
| Open 100 temporary favourites | 93 / 166 / 123 | 166 | 0/3 |
| Return to Last Watched from 100 entries | 100 / 70 / 67 | 100 | 0/3 |
| Worst Right in Last Watched | 92 / 74 / 74 | 92 | 0/3 |
| Worst Right in Favourites | 202 / 92 / 103 | 202 | 0/3 |
| Remove last temporary favourite | 102 / 93 / 134 | 134 | 0/3 |
| Settings OK after the long row | 71 / 73 / 129 | 129 | 0/3 |
| Settings click after the long row | 76 / 81 / 74 | 81 | 0/3 |

**Supporting checks before deployment.** A live preview using the saved row took 131 / 78 / 78 ms. With ten large sample posters in an isolated LG test page, the first return took 371 / 119 / 123 ms on the previous bundle and 128 / 120 / 76 ms on the update. Opening Favourites and Settings occasionally exceeded 250 ms in that isolated page. Both met the target on the installed app with the saved row.

### Earlier Home checks before the thumbnail fix

| Earlier installed build | Three trials | Worst | Misses |
| --- | --- | ---: | ---: |
| First visit to Favourites, 16 saved entries | 89 / 57 / 55 | 89 | 0/3 |
| First return to Last Watched | 91 / **292** / 69 | 292 | **1/3** |
| Repeat visit to Favourites, 16 saved entries | 23 / 101 / 146 | 146 | 0/3 |
| Repeat return to Last Watched | 74 / 75 / 76 | 76 | 0/3 |
| Open 100 temporary favourites | 89 / 116 / 155 | 155 | 0/3 |
| Return to Last Watched from 100 entries | 69 / 82 / 78 | 82 | 0/3 |

The earlier first-visit trials used the deployment launch and two page reloads. The later trials used the loaded catalogue. The 100 temporary entries had no artwork. Before the final [Home stylesheet](../src/pages/home/home.css) change, opening that row took 353 / 316 / 325 ms. The updated CSS lets the TV skip rendering offscreen card contents and gives the active row its own compositing hint.

[Home](../src/pages/home/home.js) now changes focus immediately for OK and measures only the final selection per frame. A trace of 99 Right presses went from 99 layouts taking 3,238 ms to one 38 ms layout on the following frame. [Thumbnails](../src/components/RecentCard/RecentCard.js) request asynchronous decoding.

| Same Home workload | Original build | Before thumbnail fix |
| --- | --- | --- |
| Worst Right in Last Watched | 235 / 78 / 89 | 89 / 84 / 89 |
| Worst Right in Favourites | 141 / 186 / 162 | 108 / 117 / 98 |
| Idle Settings OK | 204 / 19 / 16 | 20 / 21 / 20 |
| Idle Settings click | 23 / 17 / 17 | 16 / 17 / 16 |
| Settings OK after the long-row sequence | 272 / 73 / 285 | 77 / 67 / 70 |
| Settings click after the same sequence | 284 / 267 / 309 | 74 / 74 / 72 |
| 99 Right presses, synchronous handler time only | 3515 / 3538 / 3576 | 13 / 16 / 12 |
| Remove the last temporary favourite | 127 / 108 / 109 | 92 / 115 / 113 |

Two extra runs kept the temporary list in place until Settings closed. Opening Settings directly took 52–78 ms. Switching to Last Watched and opening Settings within the same frame took 91–118 ms. Back restored focus in all 12 trials. The first input after splash remains under **START-01**.

## UI-02 · Movies and Series search

On the previous build, sending input without a DOM focus event and pressing Down and Right immediately could let a pending filter replace the selected card. In an isolated comparison on the same TV, the old bundle lost focus in 3/3 trials. The updated bundle retained it in 3/3. [Movies](../src/pages/movies/MoviesPage.js) and [Series](../src/pages/series/SeriesPage.js) now enter editing on input and apply the pending search once when leaving the field, even when blur never fires.

With the installed catalogue, all three trials in each section retained a single visible selection and matching header 450 ms after immediate Down and Right. The original 509 ms Movies timing miss did not recur. The retest started with an empty result, then entered a matching query against 32,752 movies.

| Movies search stage | Previous build | Updated build |
| --- | --- | --- |
| Timer delay | 209 / 204 / 204 | 210 / 204 / 206 |
| Filter the category | 32 / 32 / 47 | 38 / 36 / 45 |
| Rebuild the grid | 23 / 22 / 18 | 19 / 22 / 18 |
| Wait for the measured frame | 80 / 81 / 77 | 81 / 83 / 90 |
| **Total** | **344 / 339 / 346** | **348 / 345 / 359** |

## UI-03 · Movie grid and Details

Movies and Series measure the viewport before collapsing the previous title. [VirtualList](../src/components/VirtualList/VirtualList.js) yields between offscreen rows when idle time runs low. [ImageCache](../src/utils/ImageCache.js) avoids decoding and discarding a separate bitmap before displaying the same blob. [Details](../src/pages/details/MediaDetailsPage.js) shows the title immediately and applies the blurred background when the poster loads.

| Operation | Previous build | Updated build |
| --- | --- | --- |
| Up from the final row of a 38-movie category | 215 / 422 / 129 | 206 / 167 / 123 |
| OK to Details title after scrolling a filtered grid | 383 / 103 / 168 | 221 / 129 / 154 |
| OK to full metadata, measured separately | 1818 / 831 / 814 | 1178 / 861 / 803 |

All three trials opened the selected item and focused Play when ready. Back restored the same item, search, category, scroll offset and single visible focus. The 250 ms target applies to the first visible response.

## UI-04 · Live TV feedback

The original real-stream run recorded 569 ms to the first marker and 296 ms for Down. The controlled retest used the installed [Live TV page](../src/pages/livetv/LiveTVPage.js) and the same channel for six trials. A test double signalled media readiness immediately or after 1,500 ms. No native stream was requested.

| Updated build | OK to marker | Down |
| --- | --- | --- |
| Immediate readiness | 26 / 27 / 26 | 33 / 33 / 33 |
| Delayed readiness | 167 / 27 / 29 | 33 / 32 / 34 |

The spinner appeared in every delayed trial. Fullscreen Back restored the channel and offset in 6/6 trials. The UI can respond before media is ready. **MEDIA-02** owns real-stream startup, including any synchronous cost of assigning a native source.

## Regression checks and coverage

- All 85 automated tests passed, including large poster resizing, small images, fallback and cleanup after leaving Home. The production build and webOS package succeeded. Local 1080p checks covered large cross-origin posters, long titles, broken posters, grid boundaries, quick search exits and Back navigation.
- On the installed TV, all 18 sampled items fit. The 28 px sidebar, 24 px two-line labels, expanded focused titles, full title header, cyan browsing focus and round white player ring on purple remain in place.
- Test writes stayed in memory. After reload, history (50 entries), progress, favourites and episode notifications matched their pre-test values. The TV was left on Home with the player closed and test overrides removed. Logout was skipped.
- Physical wheel acceleration, held keys, pointer handoff, the LG keyboard and comparable cold visits with and without artwork remain coverage gaps. Physical Back during the resume prompt passed in the earlier retest.
