# LG TV playback results · 20–21 December 2026

LG 43UQ80006LD · webOS 7.6.0 · 1920 × 1080 · AY IPTV Player 1.0.0

[Handover](lg-tv-non-ui-issues.md) · [Test plan](lg-tv-ui-test-plan.md) · [Previous playback observations](lg-tv-ui-test-results-2026-12-20.md) · [UI results](lg-tv-ui-issues.md)

## Verdict

| Physical TV check | Before | After | Conclusion |
| --- | --- | --- | --- |
| MEDIA-01 · Harry Potter advanced through the opening | 0/3 | 3/3 | The app recovered from a controlled 0.26 s freeze. Real starts still buffered for up to 8.02 s and recovered on their own. |
| MEDIA-02 · Live starts with measured motion | 6/9 | 9/9 | Three real code 4 failures recovered automatically on the installed update. |
| MEDIA-02 · No live `canplay` by 7.6 s | 4/9 | 5/9 | The wait for initial media remains unresolved. |

The update bounds retries and gives the viewer a working OK action after failure. The TV tests verify those changes. They do not establish that movie buffering has disappeared or that live channels open faster.

## Scope and build identification

Both symptoms recurred on the physical TV. Inspector verified installed JavaScript **`269a039713d0`** before playback. This superseded the handover version `1c0cf7c30214`. A separate local build reproduced the installed JavaScript byte for byte. The playback candidate **`e7ea1e88b1df`** was built from that snapshot with changes only to [VideoPlayer](../src/components/VideoPlayer/VideoPlayer.js) and [LiveTVPage](../src/pages/livetv/LiveTVPage.js). Both packages use CSS `191b059ba8e0`. All identifiers are SHA-256 prefixes.

The baseline ran on 20 December. On 21 December the owner ran the in-place install and launch from the Mac after the agent's LG CLI returned `EHOSTUNREACH`. Inspector read back the running JavaScript and confirmed an exact byte match with the clean candidate. CSS was checked in the packages. Inspector did not expose it for a second direct comparison. The test guard and media fixtures ran only through Inspector and were absent from the package.

## How to read the measurements

- Real provider media ran through the installed app and native LG video element. Inspector sent OK from focused Play on Details or a focused channel in All Channels. Each result starts at OK. Source times include navigation and player setup. Each slash separates events in one trial. A dash indicates an unobserved event. Error times below refer to native code 4 unless specified.
- **Feedback** measures two animation frames after OK, with the player page or channel marker present. It includes main-thread work and excludes physical remote and exact panel latency. **Up** checks focus on the progress bar. **Down** checks the next channel after Fullscreen Back. The 250 ms target applies to visible UI feedback. The historical 7.6 s point serves as a comparison.
- Media time, buffered ranges, ready and network state, seek/pause flags, spinner, errors and frame counters were sampled about every 200 ms and at media events. **Moving** means at least 1.5 seconds of forward media time across four or more advancing samples, excluding large position jumps. This establishes short-term movement only. The final column with two units gives observation time in milliseconds followed by media time in seconds. A live clock can begin near the live edge.
- Trials alternate the two movies and repeat the same three live entries. Each movie starts at the beginning, choosing No when prompted. The Control is a separate seekable movie. The exact Harry Potter variant in the historical trace was unspecified. The matching entry in this run reported 3840 × 1600 and duration 7,826 s. The Control reported 1920 × 800 and 9,430 s. Both used MKV. The live entries A, B and C are zero-based catalogue positions 20, 23 and 26 for this run, all native HLS. Names, stream IDs, accounts and URLs are omitted.
- Times are in milliseconds unless specified. Trials stop on a terminal error or after a short observation of movement. We allowed more time for reconnects on the candidate, up to 41 s for movies and 31 s for live, versus 22.5 s and 22 s on the baseline. Actual end times vary as shown. These small samples on different days cannot establish a change in provider speed. The 7.6 s check uses the first `canplay` event from OK in both runs.

## MEDIA-01 · Movie opening

### Before · installed 269a039713d0

| Trial | Feedback | Source | Metadata | Can play | Playing | Waiting | Stalled | Error | Moving | End ms / clock s | Up |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- | ---: | --- | ---: |
| HP1 | 641 | 107/5056/7824 | – | – | – | 491/5086/7844 | – | 3022/5820/8530 | – | 8564 / 0 | 25 |
| HP2 | 196 | 44 | 1833 | 1839/8315 | 1884/8316 | 97/2442/8650 | 9882 | – | – | 18151 / 0.291 | 46 |
| HP3 | 297 | 30/3146 | – | – | – | 79/3165 | 6304 | 1126 | – | 22690 / 0 | 22 |
| Control 1 | 162 | 30/3284 | – | – | – | 69/3302 | 6441 | 1275 | – | 22538 / 0 | 24 |
| Control 2 | 243 | 58 | 1298 | 1321/4528 | 1351/4529 | 162/1783 | – | – | 6188 | 11423 / 6.814 | 27 |
| Control 3 | 146 | 22 | 1234 | 1238/8258 | 1284/8258 | 62/1608 | 7400 | – | 9890 | 11305 / 2.976 | 19 |

**HP2 reproduced the freeze.** The play promise fulfilled at 1,890 ms. After two `playing` events the clock stopped at 0.291 s, close to the earlier 0.26 s. At 8,650 ms the TV returned to ready state 2, network state 2 and a reported buffer of 0–2 seconds. The spinner returned. The clock and range remained unchanged through 18,151 ms with no error, pause or seek. Up still focused the track. A single history Back returned to Details, then Home. The two control starts that reached metadata also waited after the first `playing` and recovered without a reload.

The movie reached sustained motion in **0/3** openings, the control in **2/3**. HP1 exhausted the two app retries after native errors. HP3 and Control 1 each retried once, then remained at zero without metadata until the observation ended. No further retry was scheduled without a native error. Movie feedback peaked at 641 ms (2/3 misses) and control feedback at 243 ms (0/3). The slowest Up was 46 ms (0/6 misses). All six returned to Details. No reset or saved-position seek was selected.

### After · installed e7ea1e88b1df

| Trial | Feedback | Source | Metadata | Can play | Playing | Waiting | Stalled | Error | Moving | End ms / clock s | Up |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- | ---: | --- | ---: |
| HP1 | 616 | 180 | 2178 | 2190/15880 | 2249/15881 | 464/10222 | 13881 | – | 9266 | 16932 / 3.51 | 227 |
| HP2 | 177 | 28 | 979 | 984/10310/14241 | 1020/10313/14241 | 78/3171/11418 | 14417 | – | 10644 | 15278 / 3.501 | 24 |
| HP3 | 107 | 20 | 1074 | 1082/1698/11310/15604 | 1101/1701/11312/15604 | 89/1618/3293/12347 | 6719 | – | 3319 | 16271 / 3.2 | 27 |
| Control 1 | 368 | 44 | 1361 | 1375/4732 | 1431/4734 | 140/1973 | – | – | 6385 | 11443 / 6.635 | 34 |
| Control 2 | 298 | 28 | 1063 | 1066/3041 | 1079/3042 | 78/1478 | – | – | 4713 | 11192 / 8.034 | 20 |
| Control 3 | 252 | 20 | 1038 | 1045/4473 | 1059/4474 | 48/1658 | – | – | 6044 | 11092 / 6.736 | 22 |

**Both movies advanced in 3/3 starts.** All six used one source assignment. None required a retry, so the difference in successful openings cannot be attributed to the new retry logic. All three Harry Potter starts passed 0.26 s and reached at least 3.2 s. They still buffered. HP1 waited 5.659 s at 2.542 s, HP2 waited 7.142 s at 1.211 s and HP3 waited 8.019 s at 1.619 s. Each resumed on its own. HP1 also had a 4,553 ms gap between animation callbacks. The trace cannot assign that gap to a particular thread or operation.

The slowest visible movie response was 616 ms (1/3 misses) and the control peaked at 368 ms (3/3 misses). Up reached the progress track in all six trials, worst 227 ms (0/6 misses). The resume prompts dismissed with No, and Back returned to focused Play on Details in all six. Inspector used synthetic keys and browser history on the TV. The earlier physical remote Back result stands separately. This run did not repeat a physical button press.

## MEDIA-02 · Live startup

### Before · installed 269a039713d0

| Trial | Marker | Source | Metadata | Can play | Playing | Waiting | Stalled | Error | Moving | End ms / clock s | Down |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- | ---: | --- | ---: |
| A1 | 178 | 7 | 12910 | 12924/17802 | 12925/17803 | 60/13890 | 3200 | – | 19467 | 19668 / 1.842 | 363 |
| A2 | 100 | 3 | 6922 | 6924/7914 | 6925/7915 | 59/7420 | 3188 | – | 9643 | 10257 / 2.191 | 108 |
| A3 | 84 | 3 | 2643 | 2646/4094 | 2647/4094 | 49/2998 | – | – | 5750 | 6355 / 2.101 | 49 |
| B1 | 87 | 5 | 13961 | 13964 | 13965 | 52/14474 | 3189 | – | – | 14654 / 0.08 | 90 |
| B2 | 81 | 4 | 1715 | 1721/2934 | 1722/2937 | 42/2134 | – | – | 4570 | 5185 / 21.397 | 86 |
| B3 | 77 | 3 | 1829 | 1832/3386 | 1832/3389 | 45/2185 | – | – | 5160 | 5774 / 24.779 | 99 |
| C1 | 99 | 4 | – | – | – | 72 | 3188 | 11534 | – | 11656 / 0 | – |
| C2 | 93 | 3 | 3412 | 3415/5625 | 3416/5626 | 56/3762 | 3183 | – | 7397 | 8003 / 21.563 | 66 |
| C3 | 70 | 2 | – | – | – | 50 | 3181 | 11522 | – | 11581 / 0 | – |

| Channel | Source → first can play (ms) | First can play → moving (ms) | No can play by 7.6 s | Moving |
| --- | --- | --- | ---: | ---: |
| A | 12917 / 6921 / 2643 | 6543 / 2719 / 3104 | 1/3 | 3/3 |
| B | 13959 / 1717 / 1829 | – / 2849 / 3328 | 1/3 | 2/3 |
| C | – / 3412 / – | – / 3982 / – | 2/3 | 1/3 |

All three first starts were still at ready state 0 around 7.6 s. Four of nine starts had no `canplay` by then. The slowest successful first readiness took 13,959 ms from source assignment. A1 waited at 0.04 s and resumed as the range grew to two seconds. B1 was still waiting when its shorter observation ended at 14.65 s. C1 and C3 stopped automatically on code 4 with no retry. The same C entry played on the second attempt. These observations distinguish slow startup, an incomplete observation and terminal errors.

The marker peaked at 178 ms (0/9 misses). Fullscreen Back kept the playing selection, focus and offset in 7/7 available checks. Down moved to the intended next row in all seven, worst 363 ms (1/7 misses). A1 and B1 switched to an adjacent channel and kept one marker and the new source through a 2.5 s check. C1 stopped before the switch. No automatic retry ran on live media.

### After · installed e7ea1e88b1df

| Trial | Marker | Source | Metadata | Can play | Playing | Waiting | Stalled | Error | Moving | End ms / clock s | Down |
| --- | ---: | --- | --- | --- | --- | --- | --- | --- | ---: | --- | ---: |
| A1 | 113 | 6 | 10767 | 10769/11946 | 10771/11947 | 69/11248 | 3200 | – | 13670 | 14286 / 2.238 | 84 |
| A2 | 85 | 3 | 3497 | 3504/3983 | 3505/3985 | 61/3851 | 3186 | – | 5761 | 6376 / 2 | 96 |
| A3 | 91 | 3 | 7006 | 7009/8177 | 7010/8178 | 64/7440 | 3187 | – | 9776 | 10385 / 2.205 | 125 |
| B1 | 70 | 4 | 8434 | 8443/9213 | 8443/9214 | 55/8813 | 3183 | – | 10951 | 11558 / 2.157 | 85 |
| B2 | 91 | 4 | 1481 | 1495/2248 | 1496/2250 | 42/1879 | – | – | 3934 | 4620 / 22.226 | 137 |
| B3 | 87 | 3/13100 | 14292 | 14329/15099 | 14331/15100 | 56/13128/14659 | 3179 | 11079 | 16827 | 17432 / 2.166 | 84 |
| C1 | 91 | 4/13130 | 14337 | 14339/14756 | 14340/14757 | 65/13147/14739 | 3187 | 11095 | 16455 | 17059 / 2.201 | 97 |
| C2 | 65 | 5 | 1474 | 1477/1967 | 1478/1968 | 49/1819 | – | – | 3721 | 4331 / 21.463 | 101 |
| C3 | 102 | 2/13018 | 14298 | 14314/14706 | 14316/14706 | 47/13044/14659 | 3174 | 11010 | 16432 | 17040 / 2.16 | 97 |

| Channel | First source → first can play (ms) | First can play → moving (ms) | No can play by 7.6 s | Moving |
| --- | --- | --- | ---: | ---: |
| A | 10763 / 3501 / 7006 | 2901 / 2257 / 2767 | 1/3 | 3/3 |
| B | 8439 / 1491 / 14326 | 2508 / 2439 / 2498 | 2/3 | 3/3 |
| C | 14335 / 1472 / 14312 | 2116 / 2244 / 2118 | 2/3 | 3/3 |

**All nine live starts advanced, up from six observed before.** B3, C1 and C3 each returned code 4 with `NotSupportedError` around 11 s. Each automatically reassigned the same channel once after 2.01–2.04 s and reached `canplay` 1.21–1.30 s after reassignment. No start used the 25 s timeout or ended in a terminal error on the candidate. The slowest first readiness took 14,335 ms from initial source assignment, including a retry. Movement took up to 16,827 ms from OK.

**Slow startup persists.** Five of nine starts had no `canplay` by 7.6 s versus four before. All three first starts exceeded that point on both builds. Source assignment took 2–6 ms on the candidate. The longer wait followed assignment. The result supports recovery from transient failures but gives no evidence of faster initial delivery.

The marker appeared within 113 ms and Down moved to the intended row within 137 ms (0/9 misses for each). All nine mini-player → Fullscreen → Back checks restored the selected row, focus and scroll offset. Switches after A1, B1 and C1 each kept one marker and the replacement source through 2.5 s.

## Delivery, native playback and application behavior

- **Delivery and native buffering.** LG did not expose the underlying native media HTTP requests in the Inspector network log. Separate requests on the same TV, after stopping playback, returned HTTP 206 for the first 65,536 bytes of HP and Control in 760 and 1,587 ms respectively. Headers arrived at 573 and 1,074 ms. A and C returned HTTP 200 playlists in 1,049 and 1,342 ms with one and six segments, target durations 11 and 13 seconds. A separate first-segment request received its first bytes after 212 and 256 ms respectively. These probes establish reachability at those moments. They do not measure sustained bitrate or the failed native requests.
- **Decoding.** The TV reported code 4 and rejected `play()` with `NotSupportedError` on some starts that later worked with the same source. There were no code 3 decode errors. The exposed decoded-frame counters stayed zero even while clocks moved. Native waits with a flat buffer are consistent with a delivery or native pipeline interruption. This evidence cannot separate provider load, the network path, demuxing and decoding. No provider outage or decoder defect is established.
- **Application behavior.** The old player reset its budget on every `playing` event. With controlled media on the installed LG app, a `playing` followed by code 4 with no clock movement assigned the source at 29, 2,160, 4,285 and 6,413 ms and still showed retry 1/2. Back prevented another attempt. A separate local test showed that a rejected play promise without a media error left the spinner active. A late rejection from a replaced channel could change the new controls because both requests share one video element.

### Independent checks on the LG after deployment

With AY playback stopped, a plain native video element on Home used the same Harry Potter source and `preload="auto"`. It called `play()` without AY's player, explicit `load()`, controls or retry code. Metadata arrived at 1,239 ms, `playing` at 1,244 ms and the promise resolved at 1,284 ms. It waited at 1.64 s from 3,106 to 10,663 ms, reporting `stalled` at 6,661 ms. The reported buffer end changed from 4 to 3 and back to 4 seconds. A second wait at 2.32 s lasted 2,654 ms. It reached 4.09 s after 15,895 ms with no error. **This reproduces an early wait independently of AY's player.** The native pipeline and delivery path both remain possible contributors.

Separate TV fetches requested the first MiB of each movie after stopping playback. The time below includes redirects and connection setup. Average file rate uses the HTTP range total and reported duration, including container overhead.

| Movie | HTTP | Headers / first bytes / complete (ms) | First MiB including setup | Average file rate |
| --- | ---: | --- | ---: | ---: |
| Harry Potter | 206 | 745 / 761 / 1139 | 7.36 Mbit/s | 13.78 Mbit/s |
| Control | 206 | 718 / 718 / 1076 | 7.80 Mbit/s | 4.26 Mbit/s |

The larger file requires about 3.2 times the average data rate of the control. The elapsed time after the first bytes was only 378 and 358 ms respectively. These short samples do not establish sustained capacity or a bandwidth deficit. For live A, a separate playlist fetch hit the probe's own 9,504 ms cutoff without headers. C returned a two-segment playlist in 792 ms (HTTP 200, target 13 s) and the first segment started returning bytes in 134 ms. These requests demonstrate variable delivery independently of the player's timers. They cannot establish the HTTP reason for a particular native code 4.

Across all 30 real starts, the longest synchronous call to set the source, load or play took 9 ms. The asynchronous waits were much longer. Correctly handling `playing`, the play promise and retries is within the app's control. Faster provider responses and uninterrupted decoding are unproven.

## Changes in the installed player

The player now requires two seconds of media progress before resetting retries. A live-edge jump, including the observed 19.28 s initial timestamp, does not count as two seconds played. A source gets 25 s to connect, allowing the slow first starts observed here. After early clock movement, 12 s without further progress triggers recovery. A growing buffered range at the playhead or an outstanding seek gets one more 12 s interval. These are implementation choices, not QA targets. Startup monitoring ends on progress, pause, stop, completion or teardown.

Timeouts and webOS HTTP HLS code 4 failures use up to two reconnects separated by two seconds. The existing network error budget, native seeking, resume dialog, remote key routing and UI styling remain in place. Retryable errors keep the selection and OK prompt. New sources replace pending actions, stale promise rejections are ignored, and a current rejection without a native error exposes manual retry. No app startup or lifecycle recovery changes were made for MEDIA.

### Controlled failure checks on the installed LG app

The first four cases below injected media events and clock values through Inspector. They verify the installed JavaScript on the TV independently of the provider and decoder. Times are measured from the start of each fixture. Back removed the video and prevented a further load during a 2.25 s observation in each case.

| Condition | Result on e7ea1e88b1df |
| --- | --- |
| Repeated `playing`, zero progress, then code 4 | Loaded at 269, 2,409 and 4,545 ms, then stopped with OK to retry. One OK made one additional request at 6,943 ms. The baseline was still retrying automatically on its fourth assignment. |
| Clock held at 0.26 s with `waiting` | Paused at 12,149 ms, reassigned at 14,154 ms, restored 0.26 s and accepted simulated progress to 2.56 s. Spinner cleared. |
| Rejected play promise with no media error | Spinner cleared and OK appeared. One OK made one new attempt at 814 ms. The fixture rejected it again and the prompt remained usable. |
| Live waiting without metadata or error | First assignment at 26 ms, paused at 25,028 ms and reconnected at 27,034 ms. The fixture continued withholding media. Back stopped it. |
| Switch during a pending retry | A deliberately invalid local media payload at 13 ms triggered a real native failure and scheduled a retry. Switching to the adjacent real channel at 749 ms kept one video and the replacement selection and source for 3.5 s. The old channel did not reload. |

## Independent local checks

An isolated Chrome profile on the Mac used the real video element and a synthetic H.264/AAC MP4 from a local server. On the first request the server either withheld the headers or sent the headers and 122,075 bytes, then stopped sending data. Subsequent requests could finish. This separates the player response to missing data from provider conditions. It exercises the desktop decoder only.

| First request | Baseline at 31.2 s | Candidate first `playing` | Candidate at 31.2 s |
| --- | --- | ---: | --- |
| No headers | 0 s, readiness 0, one request | 27,054 ms | 4.14 s, 55 frames, two requests |
| Partial body | 0 s, readiness 0, one request | 27,058 ms | 4.14 s, 55 frames, two requests |
| Healthy | Not run | 244 ms | 30.95 s, 376 frames, one request |

The startup check intentionally stops after two seconds of progress. When the server delivered enough data to reach 3.3 s or 7.8 s and then stopped, **both versions** stayed at those positions through 20 s. Mid-playback buffering without a native error remains possible.

The [VideoPlayer](../tests/VideoPlayer.test.js) and [PlayerPage](../tests/PlayerPage.test.js) regressions cover early stalls, slow connections, growing buffers, live timestamp jumps, budget exhaustion and reset, stale events and promises, manual OK, switching channels, pause, stop and Back. The four playback and recovery files passed 60/60 tests. The full `node --test tests/*.test.js` run passed 125/125 with no skips. The staged source matched the workspace source, and `git diff --check` was clean for the edited JS and tests.

## Data protection

Inspector verified signed-in Home and no pending recovery before each run. A write/read/remove canary verified an in-memory storage guard before any selection. The guard checked the original storage on every source assignment. Test history and progress writes stayed in memory. Both runs ended on signed-in Home with no video, temporary overrides or logged script errors. After each guarded reload, all six stored values matched their own pre-test fingerprints. There was no logout, uninstall or clearing of personal data.

The two sessions were on different days. Settings, history, progress and episode notifications already differed from the previous day's fingerprints before the first candidate stream. Favourites and recovery matched. The cause of those intervening changes was not measured. The retest preserved the newer values and did not restore an older snapshot.
