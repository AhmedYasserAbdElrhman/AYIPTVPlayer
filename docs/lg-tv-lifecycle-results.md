# LIFE-01 · Playback after switching applications

20–21 December 2026 · LG 43UQ80006LD · webOS 7.6.0 · 1920 × 1080 · AY IPTV Player 1.0.0

[Handover](lg-tv-non-ui-issues.md#webos-lifecycle-agent) · [Case 10A](lg-tv-ui-test-plan.md#10a--backgrounding-and-reopening-during-playback) · [Previous results](lg-tv-ui-test-results-2026-12-20.md#background-recovery-with-isolated-data)

## Status

**LIFE-01 recovery passed on the physical LG.** Movies, episodes and Live TV in both modes recovered after webOS replaced the app page. A quick Home round trip also passed with the original page still running. One live source failed to play after its selection was restored. The same test passed on a second channel. The clean release was restored and verified.

The earlier physical run established silence at 35.2 s. Its in-memory test store disappeared along with the page, so it cannot identify the cause of that particular return to Home. The new tests recorded paused media while hidden and no simultaneous playing elements. No separate listener confirmation was recorded for the new runs.

Inspector initially confirmed the original JavaScript hash `1c0cf7c30214`. The controlled LG comparison used that bundle and `c8f7843d35ac`. A later in-place installation, `269a039713d0`, matched a fresh local build and includes the additional Movies and Series selection fix. The CSS hash stayed `191b059ba8e0` throughout. Hashes are SHA-256 prefixes.

On 21 December a new Inspector session confirmed the clean joint build `e7ea1e88b1df` on the TV. It was signed in on Home with no video, recovery marker, storage override or test keys. All six fingerprints matched the playback agent's baseline for 21 December. The protected and clean packages contain identical application JavaScript and CSS. Only the protected version changes the HTML entry point and adds the storage guard and a generated test clip. The direct developer connection returned `EHOSTUNREACH`. The owner installed the protected package in place from the Mac terminal. Inspector confirmed the guard before any test playback.

## Physical LG app switches on 21 December

The viewer used the TV remote to leave and reopen AY. The tests used real provider streams and LG native video. Each new page ran the storage guard before app startup. The persisted boot counter, hidden event, pending record at the next boot and new Inspector target established replacement. No page reload or synthetic visibility event was used for these switches. The evidence identifies a new app document. It does not identify the operating system PID or why webOS discarded it.

| Case | Boots | Result after return | Navigation |
| --- | --- | --- | --- |
| Movie | 1 → 2 | Paused at 67.270 s, exactly as saved. One OK advanced to 68.250 s. | Details → same filtered movie and 2,407 px offset → Home |
| Episode | 2 → 3 | Paused at 160.929 s, exactly as saved. One OK advanced to 161.759 s. | Same episode in Details → same filtered series and 2,407 px offset → Home |
| Live mini-player, first channel | 3 → 4 | Channel, focused row, category, both filters, 875 px offset and mode matched. Playback failed with native error 4 on the initial request and two sequential retries. | Same list → Home |
| Live Fullscreen, second channel | 4 → 5 | Paused on hide. Same channel, focused row, category, both filters and Fullscreen. One play request, one moving video and no error. | Back to mini-player, same focus and 1,127 px offset. The clock kept advancing. |
| Live mini-player, second channel | 5 → 6 | Paused on hide at 80.032 s. The same channel reconnected once. One moving video, no error and no pending marker. | Mini-player, same category, both filters, focused row and 1,127 px offset |
| Quick Home and return, second channel | 6 → 6 | Hidden for 3.621 s. The clock paused at 132.359 s and a record was present while hidden. The same document cleared it and made one reconnect request. | Same mini-player and filtered selection at 1,127 px → Home |

Both VOD launches had zero play requests before OK and zero resume prompts. The native element still reported a pending seek while paused. After one injected Enter key, the seek finished, the clock advanced and exactly one video was playing. Back was exercised through the browser history API. On the first live channel the initial source stopped at 6.2 s before Home. The marker was consumed and one video element remained. That trial verifies state restoration only. The [playback report](lg-tv-playback-results.md) covers native error 4 and retries. Its cause on this stream is unknown.

### Earlier episode and one-time consumption on the installed build

These additional checks used controlled events and Inspector reloads on the physical TV. They are separate from the six remote-driven switches above.

- **Replay.** Opening episode 3 after episode 6 displayed the normal progress prompt once. After dismissal, a simulated hide and return paused at 45.432 s and one OK resumed. A second hide saved 47.159 s. Boot 7 reopened episode 3 paused at 47.159 s with no new prompt. One OK advanced to 48.103 s. Continue stayed on episode 6. Back focused episode 3 in Details and the original filtered card at 2,407 px.
- **Consumed once.** Boot 8 found no pending marker and opened Home. It made zero play requests.
- **Expired.** A test movie marker referencing the isolated history entry was timestamped 30 minutes in the past before reloading. Boot 9 saw it, consumed it and opened Home with zero play requests. Automated tests check the exact millisecond boundary.

## How to distinguish the two paths

On a [normal webOS suspension](https://webostv.developer.lge.com/develop/getting-started/app-lifecycle), the same document receives the hidden and visible events. [App](../src/main.js) pauses the active page before saving its state. Returning to the same document removes the marker and keeps the existing navigation stack. Video on demand waits for OK. Live playback reconnects once if it was active.

If the document is replaced, a new authenticated launch must read the persisted marker. [PlaybackRecovery](../src/services/PlaybackRecovery.js) validates the time, history entry and current account, then reconstructs a stream from the account settings. App rebuilds Home, the original list, Details and Player in the [webOS history stack](https://webostv.developer.lge.com/develop/guides/back-button) without mounting the intermediate pages. Fullscreen Live TV adds its own Back entry. A splash or a disconnected Inspector alone does not establish process termination. Compare the document generation and saved hide event with the next launch. Record a forced close separately from a natural app switch.

## Confirmed defects and fixes

- **Earlier episode returned to Home.** History intentionally retains the furthest episode for Continue. Playing episode 7 and then replaying episode 3 left history pointing to 7. Recovery rejected the valid progress key for 3. The marker now binds the replay to the retained history entry and stores just the episode identifier, season, index and extension needed to reopen it. The account check remains in force. Continue stays on 7 and Back focuses 3.
- **Zero restart position.** During an unfinished seek, retry or second suspension before metadata, the progress API can return zero to avoid crediting unwatched content. [VideoPlayer](../src/components/VideoPlayer/VideoPlayer.js) now exposes the pending position separately for recovery. Progress still uses the confirmed clock.
- **First OK acted on the wrong control.** [PlayerPage](../src/pages/player/PlayerPage.js) cancels an outstanding prompt listener at suspension and restores Play focus for movies and episodes. A live player opened from Last Watched while hidden waits for foreground before starting.
- **List changes shifted focus.** [Live TV](../src/pages/livetv/LiveTVPage.js) preserves the focused channel and category separately from the playing channel, including while a replacement catalogue is loading. [Movies](../src/pages/movies/MoviesPage.js) and [Series](../src/pages/series/SeriesPage.js) now use the restored title ID if the old coordinates point to a different card. Unchanged lists retain their offset and column.
- **Expiry and consumption.** A record aged exactly 30 minutes was previously accepted. The valid interval is now zero to strictly less than 30 minutes. A launch declines to restore if it cannot remove the record. Corrupt, expired, missing-history and account-mismatched records do not open a player.

## Controlled LG comparison

These were isolated pages in the TV browser with a synthetic account, catalogue, media events, visibility events and history. Each fresh page read the test namespace from real persistent local storage. The original signed-in app remained on Home. This exercises the production JavaScript on LG hardware, without testing native audio or webOS process management.

| Bundle and case | Same document | Fresh document | Back and selection |
| --- | --- | --- | --- |
| Original, replay episode 3 after 7 | Paused at 51.25 s, one OK resumed | **Failed** at Home, record gone | Player unavailable |
| Updated, movie | One resume | Paused at 38.75 s | Details, same filtered card and 2,407 px offset |
| Updated, episode 3 | One resume | Paused at 51.25 s | Episode 3 in Details, same filtered card and 2,407 px offset |
| Updated, episode 3 after 7 | One resume | Paused at 51.25 s | Episode 3 in Details, same filtered card and 2,407 px offset |
| Updated, Live TV mini-player | One reconnect | Same channel, category, both filters and mode | Same focus and 623 px offset |
| Updated, Live TV Fullscreen | One reconnect | Same channel, category, both filters and mode | Back to mini-player, same focus and 623 px offset |

Each updated fresh-page VOD trial had zero position error, zero resume prompts, one play request after OK and one playing element. Each live restoration made one play request. There were no captured script errors. All five updated trials cleared the marker. One functional trial per path was run. Remote-to-paint latency was not measured.

## Local checks

An isolated persistent Chrome profile used generated catalogue responses and a seekable 120-second audio fixture through the native media element. Visibility events were simulated. For each fresh-launch check the browser was closed and a new browser process opened the same profile. The original bundle returned to Home for the earlier episode. The updated bundle completed seven launches, including a final launch without a marker. No external media provider or personal profile was used.

The following repeat used the JavaScript and CSS from the installed build `269a039713d0` with the test storage adapter. Each time is the saved and restored media position in seconds. Each OK issued exactly one play request, with no prompt.

| Case | Same document | Browser restart | Back |
| --- | ---: | ---: | --- |
| Movie | 38.75 | 38.94 | Details → card 88, 2,407 px |
| Episode 3 | 51.25 | 51.44 | Episode 3 → card 88, 2,407 px |
| Episode 3 after 7 | 51.27 | 51.46 | Episode 3 → card 88, 2,407 px |
| Mini-player | Channel 38 | Channel 38 | Same filtered list, 707 px |
| Fullscreen | Channel 38 | Channel 38 | Mini-player, same filtered list, 707 px |

The small differences between the two columns come from playing briefly between trials. Each returned clock matched its own saved time within 0.1 s.

On 21 December the protected joint build `e7ea1e88b1df` passed the same five cases over seven local Chrome launches. The TV test driver used a synthetic account and the native audio fixture. It verified one resume for each return, matching Back destinations and offsets of 2,407 px for the grids and 623 px for the channel list. Its six control values survived every launch. After removing the test namespace the next launch had no test history. The application JavaScript and CSS hashes extracted from both IPK archives matched the clean LG installation.

On 21 December, all 76 tests in the focused command below and all 127 tests in the full suite passed. The focused set overlaps the full suite. These include the last valid millisecond, expiry at exactly 30 minutes, a second read, failed removal, a changed account and reordered catalogues. The count increased from 125 while the Live TV controls were being updated separately. The physical results apply to `e7ea1e88b1df`.

A fresh build with the newer Live TV controls, `48d8aa8e6e29`, passed the five same-document and restart cases over seven local Chrome launches. The TV was returned to the clean build used for the physical tests.

Regression coverage is in [PlaybackRecovery.test.js](../tests/PlaybackRecovery.test.js), [PlayerPage.test.js](../tests/PlayerPage.test.js) and [LiveTVRecovery.test.js](../tests/LiveTVRecovery.test.js). Run from the project root.

```sh
node --test tests/PlaybackRecovery.test.js tests/PlayerPage.test.js tests/LiveTVRecovery.test.js tests/VirtualList.test.js
node --test tests/*.test.js
```

## Owner data and cleanup

Immediately before and after the controlled LG tests, local fingerprints matched for settings, history, progress, favourites, episode notifications and the original recovery marker. The test namespace was empty after cleanup. The temporary page was removed and the signed-in app was on Home with no player. No logout, uninstall, reset or deletion of personal entries occurred.

The physical tests used the current owner's data fingerprints, without writing back an earlier snapshot. Between the clean Home check at 08:17 and the first protected boot at 08:24, the history fingerprint changed. The cause was not observed. Before starting playback, the protected app had zero play requests, no video, no recovery marker and an empty isolated history. Both pre-test fingerprints were retained locally. Each physical trial compared the six original values with the readings taken on the first protected boot.

The temporary bootstrap redirected storage before the app started on every launch. It read the existing settings for authentication, blocked settings writes and clearing, and gave all test history, progress, favourites, notifications and recovery data a separate persistent namespace. Comparisons used local digests. The report contains no account credentials or stream URLs.

At 08:41 the protected app was on Home with no pending record or video. Cleanup removed six keys from the test namespace and left zero. The owner reinstalled the matching clean package in place. Inspector confirmed `e7ea1e88b1df`, signed-in Home, native storage, no test bootstrap, no test keys, no player and no pending recovery. All six original fingerprints matched the protected pre-playback baseline after cleanup and again after the clean installation.
