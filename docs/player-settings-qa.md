# Player Settings QA · T0 baseline

**AUTOMATED · 22 December 2026, 14:39:27 UTC** — On the clean integration revision `8686347f78bd99612d369d298568ff9cb40ceed9`, **127 of 127 tests passed** in 12 files. Node v20.12.2, macOS 26.3.1 (25D2128), arm64. Run from the repository root. Every command exited 0 with zero failures, skips, cancellations or TODOs. Retry and failure messages came from player test cases.

| Command | Passed | Node duration (ms) |
| --- | ---: | ---: |
| `node --test tests/*.test.js` | 127 | 231.82975 |
| `node --test tests/HomePage.test.js tests/VirtualList.test.js` | 33 | 65.996459 |
| `node --test tests/PlayerPage.test.js tests/VideoPlayer.test.js tests/LiveTVRecovery.test.js tests/PlaybackRecovery.test.js` | 60 | 101.652 |
| `node --test tests/Startup.test.js tests/HomeCatalogue.test.js tests/RecentCard.test.js tests/Catalogue.test.js tests/ImageCache.test.js tests/MediaDetails.test.js` | 34 | 163.21525 |

The last three runs repeat the existing files in [plan §10](superpowers/plans/2026-12-21-player-settings.md#qa). Future Settings suites are absent. [CLAUDE.md](../CLAUDE.md) understates coverage. [package.json](../package.json) has no test script. No pre-existing test failure surfaced. Earlier [playback](lg-tv-playback-results.md) and [lifecycle](lg-tv-lifecycle-results.md) reports recorded 125 and 127 tests respectively.

**UNVERIFIED** — No build, installation, network, browser or TV run in T0. Node uses simulated media and input. It cannot establish device support or visible latency.

## Source checks at this revision

**AUTOMATED · static checks** — `git log`, `git diff` and `rg` against [plan §2](superpowers/plans/2026-12-21-player-settings.md#baseline). The baseline is 12 commits beyond `e1098f1`. The plan also saw uncommitted work. Since the [playback report](lg-tv-playback-results.md) entered Git at `fd38f85`, changes include removal of the player error URL log, instance `exitApp`, metadata preload, loading indicator timing and Live recovery tests. The last commit added only planning documents and the bootstrap handoff.

| Surface | Current behavior and integration risks |
| --- | --- |
| Packaging | [Vite](../vite.config.js) scans HTML under `src/pages` and `src/components` and targets ES2020 IIFE. The [manifest](../webos/appinfo.json) declares `com.ay.iptv` 1.0.0, 1920 × 1080, History enabled. Build cleans `dist` and `output`. Seven imports spell `Router.js` for tracked [router.js](../src/api/router.js). Case-sensitive resolution is **UNVERIFIED**. |
| Navigation | [Home](../src/pages/home/home.js) pushes a Home state for High contrast and Done. Back returns to Settings at (4, 0). [App](../src/main.js) destroys pages and clears image work on navigation. Keep the player mounted for the future panel. Resume and Live fullscreen consume Back separately. App and [Back handler](../src/utils/WebOSBackHandler.js) still log raw state. |
| Settings and login | [Settings](../src/config/settings.js) applies `highContrast` (off if absent) through Home and saves a whole snapshot asynchronously. [Storage](../src/config/SettingsStorage.js) includes encrypted credentials in `iptv_settings` v2 and catches save errors. [Auth](../src/api/XtreamAuth.js) sets server and credentials before login succeeds. Restore avoids that rewrite, though legacy credentials trigger migration. Reset clears login settings. Logout clears origin-wide local storage and leaves singleton caches such as [favorites](../src/services/FavouritesService.js) in memory. |
| Live and recovery | [Live TV](../src/pages/livetv/LiveTVPage.js) uses `container_extension` or `m3u8` without consulting [allowedOutputFormats](../src/models/AuthResponse.js). Second OK enlarges the preview or retries a failed one. Home reuses credential-bearing [history URLs](../src/models/WatchHistoryEntry.js) and lacks a Live favorite fallback without history. [Recovery](../src/services/PlaybackRecovery.js) consumes a marker once, rejects age ≥30 minutes and checks rebuilt URL equality against history. Verify ownership separately before changing transport. |
| Playback | [Native player](../src/components/VideoPlayer/VideoPlayer.js) serves Live and [PlayerPage](../src/pages/player/PlayerPage.js). Overlay timeout is 4 s, seeks 10/30 s. Preserve error-specific retries and 25 s connection / 12 s early stall checks. `player:ended` has no automatic next-episode listener. `subtitle` is a label. |
| Progress | [History](../src/services/WatchHistoryService.js) keeps the furthest episode. [Progress](../src/services/PlaybackProgressService.js) resists lower replay positions and clears at 95%. PlayerPage samples every 10 s and saves on exit. `get` expires after 30 days, while the [Details](../src/pages/details/MediaDetailsPage.js) prefix fallback skips expiry. |
| Layout | Live rows measure 84 px in code. [Movies](../src/pages/movies/MoviesPage.js) and [Series](../src/pages/series/SeriesPage.js) set 410 px rows and six columns. Keep these aligned with six-column [card CSS](../src/components/MediaCard/MediaCard.css). |
| Background work | [EPG](../src/api/EpgService.js) has no page consumer. [Episode checks](../src/tasks/EpisodeCheckTask.js) read enabled state at start and run up to three workers. They check authentication again before publishing, without rechecking the same owner or enabled state. Test delayed replies across a switch. |

## Historical device evidence

LG 43UQ80006LD, webOS 7.6.0, 1920 × 1080, app 1.0.0, 19–21 December 2026. Identifiers below are JavaScript bundle hash prefixes. No bundle was matched to the T0 Git revision. **All current-build device results are UNVERIFIED.**

| Capability | Evidence and limits |
| --- | --- |
| HLS Live | **PHYSICAL_LG** native media, **SIMULATED** Inspector OK. [Playback](lg-tv-playback-results.md) measured short-term motion in 6/9 on `269a039713d0` and 9/9 on `e7ea1e88b1df` via All Channels. Three code 4 failures recovered. 5/9 still lacked `canplay` at 7.6 s on the update. Observation windows differed. Keep 7.6 s as a comparison point only. |
| Direct MPEG-TS | **UNVERIFIED**. Require sustained playback of an authorized continuous provider stream. A suffix, file or HLS segment is insufficient. |
| Audio and captions | **UNVERIFIED** for both audio track switching and caption selection. Test available, delayed and missing tracks on real media before exposing controls. |
| Pointer | **SIMULATED** clicks on the LG. [UI-01](lg-tv-ui-issues.md) measured Settings clicks after 100 temporary favorites at 76/81/74 ms on `1c0cf7c30214`. Physical pointer handoff, wheel acceleration, held keys and LG keyboard remain **UNVERIFIED**. |
| Back | **PHYSICAL_LG** Back returned to Details from the resume prompt on [19 December](lg-tv-ui-test-results-2026-12-19.md). It closed only the resume prompt in the [20 December retest](lg-tv-ui-test-results-2026-12-20.md) (main run `637bd6c06412`, follow-up `3fc08f22e504`). Later playback Back used **SIMULATED** browser history. |
| Lifecycle and startup | [Lifecycle](lg-tv-lifecycle-results.md) on guarded `e7ea1e88b1df` used **PHYSICAL_LG** remote app switches. Same-document and recreated-page recovery worked, though one restored Live selection failed to play. OK and Back were **SIMULATED**. `48d8aa8e6e29` was **BROWSER** local Chrome. [Startup](lg-tv-startup-results.md) on clean `e7ea1e88b1df` measured **SIMULATED** first Down at 29/58/43 ms, using two frames. |

With separate device approval, repeat [physical acceptance](superpowers/plans/2026-12-21-player-settings.md#qa) on identified builds with isolated accounts. For each available transport, run three channels three times including Home and list entry. Record loads, retries, first motion and stalls separately from feedback. For open, navigate and save, report first use and ten warm runs, median, worst and misses above 250 ms. Check real remote, pointer, wheel and keyboard separately. Exercise key-only, history-only and combined Back, with focus restoration and one dismissal per action.

## Synthetic fixtures

**SIMULATED** — Use a fresh fixture per scenario. A and B share a username across providers. A and C share a provider. All have identical content IDs. Labels stand in for verified owners. Inject `now` and `store` without replacing globals. The one-shot fault fires before the matching operation. Run this check from the project root.

```sh
sed -n '/^```js$/,/^```$/p' docs/player-settings-qa.md | sed -e 1d -e '$d' | node --input-type=module
```

```js
import assert from 'node:assert/strict'

function fixture() {
  const owners = [
    ['A', 'alpha.invalid', 'sample'],
    ['B', 'beta.invalid', 'sample'],
    ['C', 'alpha.invalid', 'other']
  ].map(([label, provider, username]) => ({
    label, provider, username,
    ids: ['live:42', 'movie:42', 'series:42', 'episode:42:1:7', 'episode:42:1:3']
  }))
  const data = new Map()
  let time = Date.parse('2026-12-21T08:00:00Z')
  let fault
  function check(op) {
    if (op !== fault) return
    fault = undefined
    throw new Error('Synthetic ' + op + ' failure')
  }
  const store = {
    getItem(key) {
      check('read')
      return data.get(key) ?? null
    },
    setItem(key, value) {
      check('write')
      data.set(key, String(value))
    },
    removeItem(key) {
      check('delete')
      data.delete(key)
    }
  }
  return {
    owners, store, now: () => time,
    setNow(ms) { time = ms },
    failNext(op) { fault = op }
  }
}

const { owners: [a, b], now, setNow, store, failNext } = fixture()
assert.equal(a.username, b.username)
assert.notEqual(a.provider, b.provider)
assert.deepEqual(a.ids, b.ids)
const deadline = now() + 1_209_600_000
assert.equal(deadline, Date.parse('2027-01-04T08:00:00Z'))
for (const offset of [-1, 0, 1]) {
  setNow(deadline + offset)
  assert.equal(now() >= deadline, offset >= 0)
}
store.setItem('A', 'original')
store.setItem('B', 'copy')
failNext('write')
assert.throws(() => store.setItem('A', 'changed'), /write/)
failNext('delete')
assert.throws(() => store.removeItem('A'), /delete/)
failNext('read')
assert.throws(() => store.getItem('A'), /read/)
assert.equal(store.getItem('A'), 'original')
store.removeItem('A')
assert.equal(store.getItem('A'), null)
assert.equal(store.getItem('B'), 'copy')
assert.equal(fixture().store.getItem('B'), null)
```

**UNVERIFIED** — Future lifecycle tests must exercise [D3](superpowers/plans/2026-12-21-player-settings.md#ownership) through real consumers. Start the 336-hour clock at confirmed sign-out. Verify A before expiry, deny restoration at and after expiry, preserve B’s completed copy and cancel C’s preview. Include rejected login, stale timers, interrupted migration, offline expiry and failed purge. Keep expired data inaccessible during cleanup retries.
