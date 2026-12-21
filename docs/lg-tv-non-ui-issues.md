# LG TV handover for playback, startup and webOS recovery

20 December 2026 · AY IPTV Player · [Test plan](lg-tv-ui-test-plan.md) · [Original results](lg-tv-ui-test-results-2026-12-20.md) · [Latest UI retest](lg-tv-ui-issues.md)

**Start here.** All four tracked UI cases passed their scoped checks. The remaining work is split among three agents. Reproduce each symptom on the current installation first. The playback and startup measurements below predate the latest Home fixes.

| Owner | Cases | Current status |
| --- | --- | --- |
| Media playback | MEDIA-01 (10), MEDIA-02 (07) | Intermittent movie stall and slow live startup observed on an earlier build. Start here. |
| webOS lifecycle | LIFE-01 (10A) | Background silence passed. Real recovery after page replacement still needs verification. |
| Startup and catalogue | START-01 (14) | First Down exceeded 250 ms once. No race or stale state has been confirmed. |

Agents can investigate locally in parallel. Use the TV and deploy changes one agent at a time. Coordinate edits to shared player and lifecycle files. The working tree on `feat/docs` contains uncommitted fixes and untracked reports, tests and source files. Check `git status --short` before editing and preserve that work. A checkout of the last commit alone does not contain the tested state.

## Connect to the TV

| Item | Last verified value |
| --- | --- |
| Device | LG 43UQ80006LD, webOS 7.6.0, 1920 × 1080 |
| webOS CLI | Alias `lgtv`, Developer Mode on, port `9922`. Use the current TV IP from the local device configuration. |
| App | `com.ay.iptv` version `1.0.0` · [webOS manifest](../webos/appinfo.json) |
| Last verified installation | SHA-256 prefixes `1c0cf7c30214` for `dist/app.js` and `191b059ba8e0` for `dist/app.css`. Several different builds use version 1.0.0. |
| Last observed state | Signed-in Home, no player, 50 history entries, 16 favourites. The final run showed 10,980 channels, 32,753 movies and 16,007 series. Counts may change. |

### Last Inspector session

The Inspector tunnel from the previous deployment was inactive at handover. A stale tunnel does not indicate whether the TV is on. Use the newly printed localhost port and page ID from the **Application Debugging** link. The localhost address belongs to the Mac running Inspector.

### Get a fresh link

Use the owner’s usual project terminal. If an old Inspector is still occupying that terminal, stop it with Ctrl+C. Start by reproducing on the existing app. Run the command that matches the situation.

```sh
cd /path/to/AYIPTVPlayer

# App already running on Home
ares-inspect -d lgtv com.ay.iptv

# App closed, no code changes to install
npm run launch && ares-inspect -d lgtv com.ay.iptv

# Install local changes in place, launch, then attach
npm run deploy && ares-inspect -d lgtv com.ay.iptv
```

Leave that terminal running. Copy the full new `Application Debugging` URL to the next agent on this Mac. The Chrome Inspector tab is optional for a direct WebSocket client. If the app restarts or the target disappears, open the app, reconnect and use the new link. Check the target is AY IPTV Player and the screen is safe to navigate before sending input.

Direct CLI access from the agent environment previously returned `EHOSTUNREACH` while the owner’s terminal worked. If it recurs, use that terminal and request only the new localhost URL or the redacted error. No System Settings changes were needed. [Project scripts](../package.json) define `deploy` as package, install and launch. Do not uninstall or log out.

## Protect the owner’s data

- **The owner explicitly requested preservation of all saved data and no logout.** Logout clears local storage. Do not clear caches or storage, reset progress, delete personal entries, change credentials or remove real favourites for testing.
- Protect data **before pressing Play or selecting a channel**. Both paths can write history immediately. History holds 50 entries and was already full. Removing a test entry afterward cannot recover an evicted entry or its old position. Use an isolated test profile or redirect test writes to memory and verify the guard before playback. Avoid starting a real stream if isolation is unavailable.
- For a physical restart test, use isolated **persistent** test storage or a disposable test installation. An in-memory override disappears when webOS replaces the page. A return to Home under that override cannot establish a recovery failure.
- Compare settings, history, progress, favourites, episode notifications and the recovery marker before and after. Compare values locally without printing them. Counts alone cannot prove preservation. Stop test playback, remove all temporary overrides, discard any test-only in-memory history and leave the app on Home. Record whether each check passed.
- Keep credentials, stream URLs, tokens, raw storage, personal history and unredacted network traces out of reports. Do not share the Inspector session outside the local handover.

## Media playback agent

### MEDIA-01 · Movie stalls near the beginning (case 10)

On the earlier build, Harry Potter reached `canplay` at 1.35 s and `playing` at 1.38 s. At 2.91 s the player reported `waiting` with the playback clock at 0.26 s. It was still at 0.26 s after 6.39 s. The spinner returned, the UI kept rendering and the native player reported no error. A later attempt progressed. The exact title variant and stream ID were not recorded in the report.

1. Compare the affected title from the start with a known-good seekable movie. Keep the resume choice consistent and repeat each condition three times.
2. Time source assignment, `loadedmetadata`, `canplay`, `playing`, `waiting`, `stalled`, errors and sustained clock movement. Sample buffered ranges, media time and ready state. Check whether controls and Back still respond.
3. Verify repeatable progress through the opening. If it stalls, report the conditions and distinguish delivery, buffering and native decoding only where the evidence permits. Test retry exhaustion separately with a controlled source.

### MEDIA-02 · Slow live startup (case 07)

Two of three real channels were still unplayable after about 7.6 s. The plan sets no numerical time-to-play limit. A separate controlled UI test used one channel with immediate or 1.5 s delayed readiness. The marker appeared within 167 ms and Down within 34 ms. That test never requested a native stream.

1. Repeat real channel starts with several known-good streams. Separate OK to visible marker, source assignment to playable media, and playable media to sustained playback. Report failures, timeouts and retries per channel.
2. Check switching, mini-player, Fullscreen, Back, and cancellation of pending retries. Confirm that the selected channel and offset survive Fullscreen Back and that no old stream resumes unexpectedly.

Start in [VideoPlayer](../src/components/VideoPlayer/VideoPlayer.js), [PlayerPage](../src/pages/player/PlayerPage.js) and [LiveTVPage](../src/pages/livetv/LiveTVPage.js). Preserve physical Back during the resume prompt and the white ring on purple player controls. Coordinate pause and resume changes with the lifecycle agent.

## webOS lifecycle agent

### LIFE-01 · Restore playback after webOS replaces the page (case 10A)

The TV paused a movie at 35.2 s. The viewer heard silence while another app was open. Returning launched a new page at Home. The test had kept the recovery record in memory, so the new page could not read it. A separate simulation restored a paused movie at 35.2 s, resumed on OK and returned through Details to the grid.

1. With isolated persistent test data, start from a filtered grid and play past the resume prompt. Record the position. Ask the viewer to press TV Home, use another app for 15 seconds and return. Check audio while hidden.
2. Distinguish a same-page return from a new splash and page. Record each separately. Reattach Inspector if needed. Repeat with Live TV in mini-player and Fullscreen.
3. Verify a paused movie or episode at the saved position, one OK to resume, no duplicate prompt or audio, and Back to Details then the original grid. For Live TV verify the selected channel, filters, scroll position and display mode. Check the record is consumed once.

Start in [main.js](../src/main.js) at `visibilitychange` and `_restorePlayback`, [PlaybackRecovery](../src/services/PlaybackRecovery.js), [PlayerPage](../src/pages/player/PlayerPage.js) and [LiveTVPage](../src/pages/livetv/LiveTVPage.js). Recovery uses `iptv_suspended_playback`, a 30-minute limit and a matching account and history entry. A normal foreground return clears the record.

## Startup and catalogue agent

### START-01 · First Down after splash removal (case 14)

The earlier follow-up build recorded **295 / 98 / 81 ms**. Every press moved focus. Home requested three catalogues independently and accepted input before their counts finished. The later UI-01 fix addressed returning to Last Watched after Home had loaded. Startup still needs its own retest.

1. Repeat three signed-in page loads with no pending recovery. Match the earlier probe by pressing Down two animation frames after the splash disappears. Record splash removal, first Down, focus, second frame and each catalogue count. Separate page reloads from actual cold app launches.
2. Compare requests held, completed separately and completed close together. Trace parsing, other main-thread work, layout and paint. Treat overlapping work as a hypothesis until measured.
3. Verify first Down within 250 ms in every trial, counts updating independently and usable Home controls. Coordinate changes to Home or the root lifecycle handler with the other owners.

Start in [SplashPage](../src/pages/splash/SplashPage.js), [Home](../src/pages/home/home.js) at `_loadCounts`, [cache helpers](../src/utils/cacheHelpers.js) and [cache](../src/utils/cache.js).

## Verification and reporting

Run the relevant tests from the project root, then the full suite. The last verified baseline was **85 passing tests**.

```sh
# Playback
node --test tests/VideoPlayer.test.js tests/PlayerPage.test.js

# Lifecycle
node --test tests/PlaybackRecovery.test.js tests/PlayerPage.test.js

# Startup
node --test tests/Startup.test.js tests/HomePage.test.js

# All tests and local build identification after packaging
node --test tests/*.test.js
shasum -a 256 dist/app.js dist/app.css
```

On this Mac, temporary helpers from the prior session were under `/private/tmp/ay-lg-retest.3QI28CBT/`. They can disappear. Review `qa.cjs`, `init.js`, `preserve.js`, `cleanup.js` and `verify.js` before reuse. The `target` file is session-specific and stale. The helpers require a temporary Playwright dependency. The in-memory guard is unsuitable for persisting a recovery record across process replacement. Do not run old playback probes blindly.

For each issue, record the build hash, test conditions, real or simulated media, all trial times, worst time, misses, focus destination, error codes, cleanup and remaining uncertainty. Use the [plan](lg-tv-ui-test-plan.md) for scoring. Keep historical results intact and add a dated follow-up. The 250 ms key target applies to visible feedback. Search allows 500 ms and continuous scrolling gaps must stay below 500 ms.

Keep the approved 28 px sidebar, 24 px two-line card labels, expanded focused titles, selected-title header, cyan browsing focus and round white player ring on purple. Physical wheel acceleration, held keys, pointer handoff, LG keyboard, comparable cold artwork visits, signed-out device launch, older webOS hardware and forced retry exhaustion remain coverage gaps. Keep logout skipped on the owner’s installation.
