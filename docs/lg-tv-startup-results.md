# START-01 · First Down on signed-in Home

20 December 2026 · LG 43UQ80006LD · webOS 7.6.0 · 1920 × 1080 · AY IPTV Player 1.0.0

[Handover](lg-tv-non-ui-issues.md#startup-and-catalogue-agent) · [Case 14 and timing rules](lg-tv-ui-test-plan.md) · [Previous startup trials](lg-tv-ui-test-results-2026-12-20.md#signed-in-startup) · [UI-01 through UI-04](lg-tv-ui-issues.md)

**START-01 passed on both installed builds.** Down reached Last Watched in **29 / 58 / 43 ms** on the [21 December release](#21-december-installed-release) and **61 / 45 / 87 ms** on the [20 December release](#installed-retest). All six signed-in reloads met the 250 ms target before any catalogue finished. The latest scrolling and focus checks passed. One Movies search exceeded 500 ms by 12 ms. All three more precise search repeats passed.

## Reproduction

The [earlier follow-up](lg-tv-ui-test-results-2026-12-20.md#signed-in-startup) recorded **295 / 98 / 81 ms** (one miss). Inspector confirmed that the later UI-01 installation matched the local bundle, with SHA-256 prefixes `1c0cf7c30214` for JavaScript and `191b059ba8e0` for CSS. This installation passed the first three comparable trials but reproduced the stall during a separate instrumented reload.

Times below are milliseconds from page navigation unless the row gives a duration. Inspector reloaded the signed-in page with normal caching and no recovery record. A mutation observer detected splash removal and positive counts. Two animation frames later the probe dispatched Down from Live TV, checked for a single focused Last Watched tab through two more frames and returned Up. The **250 ms** limit applies from dispatch to that second callback. This is a proxy for visible feedback. It excludes physical remote latency, panel presentation and the webOS process launch.

| Initial installed build | Trial 1 | Trial 2 | Trial 3 |
| --- | ---: | ---: | ---: |
| Authentication request → parsed session data | 267 → 526 | 224 → 430 | 224 → 409 |
| Home focused | 630 | 531 | 522 |
| Splash removed | 2184 | 2001 | 2009 |
| Down dispatched → focus handler returned | 2360 → 2363 | 2144 → 2146 | 2160 → 2161 |
| Second frame | 2532 | 2184 | 2190 |
| **Down duration** | **172** | **40** | **30** |
| Live TV count | 2394 | 2162 | 2159 |
| Movies count | 10690 | 6045 | 5766 |
| Series count | 4952 | 4690 | 4882 |

All three moved focus, worst 172 ms, 0/3 misses. Three earlier exploratory Down values were 120 / 39 / 218 ms. Their count observer matched the initial zero placeholders, so those count times were discarded and the table uses a corrected rerun. The counts were 10,980 channels, 32,753 movies and 16,007 series.

## What blocked the TV

- **395 ms reproduction on the installed build.** Home focused at 939, splash disappeared at 1711 and Down ran at 1964. Focus changed in 2 ms. Frames arrived at 2171 and 2359. Two calls to prepare oversized Last Watched artwork occupied 179 and 148 ms starting at 1988 and 2207. The first catalogue count appeared at 3173. This establishes overlap with thumbnail work on this trial. It cannot identify what happened in the historical 295 ms sample.
- **Rendering.** A separate native trace recorded six main-thread image decodes totalling 810 ms before Down. In the same pre-key window layout took 59 ms, paint 43 ms and compositing 350 ms. These trace categories can overlap. All six oversized images used one source in a separate comparison. Drawing directly to the existing card-size canvases yielded one 110 ms main-thread decode in the comparison trace. Waiting for image decoding before creating bitmaps grouped six expensive calls into one 957 ms task. Disabling resizing alone still yielded a 420 ms Down. The retained small canvases are also needed for the UI-01 tab return.
- **Authentication.** Each baseline reload showed Initializing, Authenticating, then Home. A restore made one server request. It also ran both settings setters, causing two encrypted saves of unchanged values. In the 395 ms run the two extra key-derivation operations took 106 and 201 ms elapsed, overlapping one another. They were already finished by Down. They were redundant work, with no demonstrated causal link to this miss.
- **Catalogue parsing.** The native trace had frame gaps of 585 and 927 ms near later catalogue completions. In a separate diagnostic run, reading text and explicitly timing JSON.parse on the TV took 108 / 764 / 819 ms for Live TV / Movies / Series, approximately 3.36 / 12.99 / 23.87 million characters. Download time is excluded from these explicit parse times. The native response.json path combines delivery, decoding and parsing.
- **Concurrency.** Each timed baseline issued one request per list, with all three starting within 7–12 ms of one another. Authentication completed first. Three episode checks began after dismissal. No duplicate full-list request, HTTP error, stale count or lost focus was observed. The full lists use separate five-minute in-memory caches. A list page and Home share the same pending load. Cache invalidation and superseding refreshes are covered by tests. No evidence warrants serializing requests or changing playback or lifecycle handling.

### Controlled response timing on the original installation

These are individual diagnostics with real responses, separate from the three scored reloads. In the last two runs the probe buffered the text and controlled when parsing could start. Holding entire bodies changes memory pressure. These experiments establish that large completions can block later navigation even when the first key succeeds.

| Condition | Down | Counts in observed order (ms) | Longest sampled frame gap |
| --- | ---: | --- | ---: |
| Hold catalogue requests until Down completes | 33 | Live 3435, Series 6300, Movies 7600 | 888 |
| Release buffered bodies separately | 54 | Movies 6657, Series 7880, Live 8166 | 2467 |
| Release all three buffered bodies together | 169 | Live 12452, Movies 12454, Series 12456 | 1439 |

## Changes and verification

[RecentCard](../src/components/RecentCard/RecentCard.js) draws the loaded image directly into the bounded canvas for large Last Watched thumbnails. Small images, other rows and the original poster on draw failure retain the native image. [Session restore](../src/api/XtreamAuth.js) reuses the loaded settings and the same server validation as login. The startup decryption helper no longer prints credentials. Explicit login still saves settings.

[The API client](../src/api/XtreamClient.js) uses a [streaming reader](../src/api/readCatalogue.js) only for full catalogues. UTF-8 decoding spans read boundaries. Each list yields to the event loop between batches, validates JSON and publishes only a finished list to its existing cache. TVs without the stream APIs use native JSON loading. No UI styles, navigation handlers, splash timer, player or recovery behavior were changed by START-01.

The first Inspector preview used a 128 KiB character scan and recorded **318 / 294 / 242 ms** (two misses). Two timer tasks each took 104 ms during the second press. That version was rejected. The next version uses 96 KiB batches and native string search for compact objects. It validates the prefix and falls back to scanning nesting and quotes when needed.

### Revised physical TV preview

Inspector ran the packaged START-01 JavaScript (`6465efa55727`) in the TV app on three signed-in reloads in place of the installed startup handler. CSS was unchanged. Real authentication, saved artwork and provider responses were used. A temporary storage guard redirected writes to memory. **All three preview trials passed.** The installed measurements below use a later combined build.

| Revised preview | Trial 1 | Trial 2 | Trial 3 |
| --- | ---: | ---: | ---: |
| Authentication request → parsed session data | 341 → 1051 | 241 → 496 | 275 → 646 |
| Home focused | 1173 | 609 | 746 |
| Splash removed | 2075 | 1384 | 1495 |
| Down dispatched → focus handler returned | 2269 → 2272 | 1476 → 1480 | 1557 → 1560 |
| Second frame | 2343 | 1604 | 1656 |
| **Down duration** | **74** | **128** | **99** |
| Live TV count | 3011 | 1952 | 2290 |
| Movies count | 5406 | 6426 | 5743 |
| Series count | 6274 | 5323 | 5828 |
| Slowest observed JSON array parse over 10,000 characters | 18 | 21 | 16 |
| Additional Down presses during loading | 20 | 25 | 22 |
| Slowest additional Down | 80 | 54 | 54 |
| Favourites → Last Watched | 103 | 93 | 87 |
| Open Settings | 105 | 76 | 73 |

Worst first Down **128 ms**, 0/3 misses. Each press reached Last Watched with one focus before any count was ready. All 67 additional Down probes passed while waiting for counts, with Up between attempts. Each list was requested once and the final counts matched the baseline. Movies and Series finished in different orders. Some counts took longer in the preview. Network conditions varied, so the reader’s effect on total time to each count is uncertain. Timing a JSON.parse call omits byte decoding, separator search and time between batches.

All ten images were loaded for each return from Favourites. All six bounded canvases were reused, the tab was active and the other row was hidden. No script errors were observed. The revised preview made no settings writes. Existing encrypted accounts skip persistence on restore, while legacy plaintext settings still migrate once.

### Validation and handoff

- All 92 tests passed on the isolated START-01 source based on the installed UI build. The IPK packaged successfully. It contains no instrumentation.
- A separate 1920 × 1080 headless Chrome run with synthetic catalogues covered delayed Series, Home navigation, the first return with six large cross-origin posters, 100 temporary favourites, search handoff and filtered Back in Movies and Series, and list ends and jump-and-reverse focus on all three screens. Each full list was fetched once. Deliberately broken images exercised the fallback.
- The original TV build was reloaded after the preview, with Home focused, no player and no test overrides. Settings, history, progress, favourites, notifications and recovery matched the initial saved values by local digest comparison. No stream was started, no cache was cleared and there was no logout or uninstall.

## Installed retest

The owner supplied a new Inspector target later in the day. The TV already had the updated application installed. Its JavaScript (`269a039713d0`) and CSS (`191b059ba8e0`) matched a fresh local production build and the project deployment files. I did not issue a second install. This version includes the startup changes plus concurrent work, including category prefetch and session-long caching of unfiltered catalogues. The saved row and provider contents differed from the earlier session. The measured result applies to this complete build and workload. It does not isolate a speedup attributable to any one change.

| Installed combined build | Trial 1 | Trial 2 | Trial 3 |
| --- | ---: | ---: | ---: |
| Authentication request → parsed session data | 267 → 570 | 265 → 653 | 242 → 493 |
| First → last full-list request started | 677 → 685 | 778 → 786 | 645 → 667 |
| Live TV request → headers | 677 → 1101 | 778 → 1218 | 645 → 1103 |
| Movies request → headers | 681 → 2592 | 782 → 2628 | 657 → 2641 |
| Series request → headers | 685 → 1437 | 786 → 1576 | 667 → 1445 |
| Home focused | 688 | 788 | 672 |
| Splash removed | 1407 | 1539 | 1385 |
| Down dispatched → focus handler returned | 1440 → 1443 | 1672 → 1676 | 1421 → 1426 |
| First frame → second frame | 1468 → 1501 | 1693 → 1717 | 1468 → 1508 |
| **Down duration** | **61** | **45** | **87** |
| Live TV count | 1956 | 1972 | 1965 |
| Movies count | 10380 | 4653 | 4692 |
| Series count | 7077 | 27487 | 21270 |

Every trial showed Initializing, Authenticating and a single focused Last Watched tab after Down. Each issued one authentication request, three category requests, one request per full catalogue and three episode checks. All returned HTTP 200. Each list independently showed its own count, with 10,980 channels, 32,757 movies and 16,009 series. In trial 2, Series completed over 22 seconds after Movies. Header receipt and count timing alone cannot distinguish delivery delays from processing time. There was no playback or pending recovery.

The longest tasks reported by PerformanceObserver in the three trials lasted 235 / 186 / 189 ms. All finished before splash removal. The observer reported no long tasks starting between splash removal and the last count. This API does not account for every type of browser work. The temporary storage guard intercepted one notification update per reload and no settings writes.

The extra UI-01 probe after trial 1 timed out waiting for ten successful artwork loads. The evening row had ten image elements and zero resized canvases at the initial check. This was a separate artwork precondition, after the first Down and all counts had been recorded. The earlier large-artwork comparison is reported separately above.

### Navigation during loading

A separate instrumented reload of the installed build produced a **118 ms** first Down. All **24** additional Down presses reached the correct focus in **12–76 ms**, alternating with Up while catalogues loaded. The longest frame gap after dismissal was **80 ms**. Live TV, Series and Movies updated at 1,821, 6,165 and 6,303 ms respectively. All three lists were fetched once. Across 412 observed JSON.parse calls on array strings of at least 10,000 characters, the longest took **20 ms**. This measurement can include other arrays read by the app.

### Browsing after loading

On the installed TV build, each trial jumped to the end of a list, jumped back into the list, pressed Down then Up, and sent ten Down presses at least 88 ms apart. Movement gaps are the longest intervals observed between scroll position changes sampled after two animation frames. The test then replaced an empty-result search with a matching prefix, cleared the query and immediately moved focus back to the list. The limits are under 500 ms for scrolling and at most 500 ms for search.

| Screen | Longest movement gaps (ms) | Search results appeared (ms) | Observations |
| --- | --- | --- | --- |
| Movies | **1,139 / 399 / 1,189** | 390 / 364 / 327 | Two gaps exceeded the limit. All three searches matched. |
| Series | 335 / 365 / 204 | 307 / 361 / 323 | All three searches matched. |
| Live TV | Insufficient movement | 319 / 265 / 273 | Only 1 / 1 / 0 scroll changes. The initial literal-prefix check failed in all three trials. |

All 90 repeated Down samples had a single visible focused item and all nine clear-and-navigate checks passed. The Movies and Series end, jump and reverse checks passed. Live TV had one unsuccessful end check and one unsuccessful reverse check. These probes ran after all catalogues were ready. They do not establish that START-01 caused the Movies pauses or the Live TV observations.

In a separate 1080p local Chrome comparison, the original and updated bundles used the same synthetic catalogue sizes and poster workload. Three runs of 18 Down presses from the top of each list gave Movies maxima of 405 / 101 / 100 ms before and 101 / 100 / 100 ms after. Live TV gave 101 / 101 / 100 ms on each build. Both builds passed the end, jump, reverse, search and focus checks with one full request per catalogue. This comparison cannot rule out device-specific issues.

A second local comparison repeated the Movies sequence immediately after each jump and reversal. Maxima were 101 / 100 / 100 ms before and 100 / 100 / 100 ms after. It also reproduced a limitation of the first search probe. The app trims the query before matching, while the probe compared the literal first three characters. With a trailing space, the literal comparison failed and the trimmed comparison passed on both builds. No real channel names were captured.

For a local memory check, the same Chrome harness used generated responses of 3.29 / 12.91 / 23.37 million characters for Live TV / Movies / Series. Immediately after loading, the sampled JavaScript heap was 43.92 MiB before and 67.16 MiB after. Following explicit garbage collection those values were 43.79 and 44.04 MiB. After browsing and returning to Home, the collected heaps were 43.93 and 44.18 MiB. This single comparison shows a larger transient sample with the new build. It cannot establish peak memory, LG memory use or the cause of the TV scrolling pauses.

## 21 December installed release

After the playback handoff, Inspector confirmed the clean installed JavaScript `e7ea1e88b1df` and CSS `191b059ba8e0`. This release retained the same START-01 source. Compared with the previous installed source snapshot, only VideoPlayer and Live TV playback handling changed. The TV was on signed-in Home with no player or recovery record. The tests used the same splash-removal and two-frame timing protocol described above.

| Latest installed build (ms) | Trial 1 | Trial 2 | Trial 3 |
| --- | ---: | ---: | ---: |
| Authentication request → parsed session data | 287 → 547 | 368 → 548 | 285 → 460 |
| First → last full-list request started | 662 → 669 | 656 → 665 | 591 → 600 |
| Home focused | 672 | 668 | 603 |
| Splash removed | 1396 | 1427 | 1334 |
| Down dispatched → focus handler returned | 1480 → 1482 | 1502 → 1504 | 1484 → 1487 |
| First frame → second frame | 1496 → 1509 | 1547 → 1560 | 1516 → 1527 |
| **Down duration** | **29** | **58** | **43** |
| Live TV count | 1841 | 1809 | 1818 |
| Movies count | 4548 | 4994 | 4535 |
| Series count | 4331 | 4793 | 4601 |

Worst first Down **58 ms**, **0/3 misses**. Each trial moved to a single focused Last Watched tab. Each made one successful authentication request and one successful request per full list. The provider returned 10,980 channels, 32,771 movies and 16,012 series. Series finished first among the two larger lists twice, and Movies finished first once. The only reported long task starting after splash removal lasted 69 ms in trial 2. There were no script errors.

### Scrolling, search and focus on 21 December

The longer check sent 18 Down presses from the top per screen per trial. It identified the final row by index, checked its last item and the full scroll height, jumped into the list and reversed direction. Movies also repeated the earlier ten-key sequence after the jump and reversal. The app made no further full-list requests while browsing.

| Screen | Longest gaps from top (ms) | Longest gaps after jump (ms) | Empty → matching search (ms) |
| --- | --- | --- | --- |
| Movies | 316 / 221 / 253 | 249 / 302 / 252 | **512** / 381 / 358 |
| Live TV | 100 / 101 / 102 | — | 298 / 297 / 264 |

All scrolling samples stayed under 500 ms. The earlier Movies pauses did not recur. All **138** repeated Down samples had one visible focused item. All six end, height, jump, reverse and clear-and-navigate checks passed. Live TV had ten scroll movements per trial. The three-character Live TV query ended in a space. All three literal comparisons failed and all three comparisons with the app’s trimmed query passed, confirming the probe mismatch for this run.

**One Movies search missed the timing limit.** The 512 ms observation includes polling and two frames. The [earlier UI report](lg-tv-ui-test-results-2026-12-20.md) also recorded a 509 ms Movies search. A separate repeat used a mutation observer after the same jump, reversal and ten Down presses. Matching cards appeared in the DOM at 252 / 258 / 256 ms. The next frame arrived at 285 / 294 / 290 ms and the second at **333 / 344 / 339 ms**. All 18 rendered titles matched in each trial and immediate navigation worked. These repeats do not erase the 512 ms sample or establish its cause. No search or list code was changed by START-01.

### Saved data

At both reconnects, on the evening of 20 December and the morning of 21 December, the first read preceded any START-01 input. Compared with the preceding session, the digests for settings, history, progress and episode notifications differed. Favourites and recovery matched. The cause of the changes between sessions is unknown. I used the existing values as each session’s baseline and did not overwrite them. All six values matched their respective baselines at the end of each START-01 test session. At the final handoff the TV was on signed-in Home with no player, pending recovery or test override. No logout, uninstall or playback was performed by START-01.

## Automated regression tests

On 21 December the shared workspace passed **25/25** focused tests and **125/125** tests overall. The six START-01 production files matched the source snapshot used for the installed retest. The focused suite covers immediate Home input, independent counts, destroyed Home instances, cache request sharing and refreshes, encrypted settings restoration, artwork reuse and fallback, ordered streaming JSON, split UTF-8, oversized records, malformed tails and native JSON handling for other endpoints.

```sh
node --test tests/{Startup,HomePage,RecentCard,HomeCatalogue,Catalogue}.test.js
node --test tests/*.test.js
```
