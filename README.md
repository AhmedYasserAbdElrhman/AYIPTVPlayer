# AY IPTV Player · Restore playback positions after the Settings upgrade

**Branch** `codex/fix-legacy-playback-progress` · **Base** `codex/settings-integration` at `fa9d6b7`

A viewer could see **Continue episode 8** and still start at 0:00. [Details](src/pages/details/MediaDetailsPage.js) gets the episode from watch history. [PlayerPage](src/pages/player/PlayerPage.js) asks for the saved time using a separate movie or episode key. The [legacy history repair](docs/settings-module/parts/part-06c-legacy-login.md) preserved the old positions in `iptv_playback_progress`, while the player reads the signed-in account’s `collections.progress`.

## What the viewer sees

1. On Home, an eligible returning viewer sees **Restore playback positions?** (استعادة مواضع التوقف؟). **Later** is focused by default. Later or Back leaves storage untouched and allows another offer on a future verified sign-in or app restart.
2. Choose **Restore** only when all previous viewing belonged to this account and provider. Legacy positions lack individual owner IDs. A position cleared or completed between the upgrade and this first import can reappear.
3. With **Settings → Playback → Resume playback → Ask**, open an unfinished movie or the same episode. **Continue watching** shows the saved time once the video can seek there. OK resumes playback. The existing automatic resume and start-over choices still apply.

## Recovery rules

- [AccountMigration](src/services/AccountMigration.js) offers recovery only during the protected history repair or on a subsequent verified return where the app still validates that repair’s original storage. A matching media ID alone cannot establish ownership. This path does not import arbitrary shared storage.
- [Home](src/pages/home/home.js) offers the choice once per eligible session on the original provider. [PlaybackProgressService](src/services/PlaybackProgressService.js) checks the session, recording permission and viewing privacy again at confirmation. A changed original or intervening progress write invalidates the offer.
- [PlaybackPolicy](src/services/PlaybackPolicy.js) requires at least 10 seconds and less than 95% completion. Import accepts movie and episode positions from the last 30 days, excluding future timestamps. Keep the original timestamp. Preserve any scoped position of 10 seconds or more. Replace a shorter replay only when both durations match.
- Confirmation writes the merged positions and `legacyProgressRecovered: true` together, then checks the stored result. This prevents later clears from being undone on restart. Quota denial with an unchanged account record leaves recovery retryable. The original shared data stays intact.

## Verify a change

Run from the repository root with Node.js 20 and the project dependencies installed. The build command below uses a separate output directory and leaves existing TV packages alone.

```sh
node --test tests/AccountRetention.test.js tests/HomePage.test.js tests/PlaybackPreferences.test.js tests/PlayerPage.test.js tests/ViewingPrivacy.test.js
node --test tests/*.test.js
VITE_SETTINGS_MODULE=1 VITE_SETTINGS_PLAYLISTS=1 npm exec -- vite build --outDir output/verify-resume
```

**Automated checks on 26 December 2026.** All 221 focused tests and 645 total tests passed on Node.js 20.12.2. The default, Settings-only and Settings with playlists builds succeeded. The [account fixture](tests/AccountRetention.test.js) reproduces a two-second replay hiding a 19-minute position, verifies the precise seek on OK and covers restart, deletion, privacy, quota failure and changed data. [Home tests](tests/HomePage.test.js) cover English and Arabic confirmation, deferral and backgrounding during dialog load.

**LG TV check.** The account held 40 recovered positions across 36 episodes and four movies. The original 514 records remained intact. One episode and one movie displayed the correct saved time and sought to it on OK. Test playback writes were isolated. The account record was unchanged by those tests and the app returned to Home.

## If the prompt is missing again

1. Check the account’s recovery marker, privacy choices and active provider. Use synthetic data to reproduce a missing offer. Keep scoped Settings enabled on upgraded devices. Avoid clearing storage, deleting the marker, signing out or downgrading to force a retry.
2. Check the exact key from [WatchHistoryEntry.getProgressKey()](src/models/WatchHistoryEntry.js), including the series, season and episode ID. Check age, duration and completion against the rules above.
3. If the saved time is present, inspect `PlayerPage._prepareResume()` and [VideoPlayer.onSeekReady()](src/components/VideoPlayer/VideoPlayer.js). Check the Ask setting, paused startup recovery and whether the current video’s seekable ranges contain the saved second.
4. Record counts and comparison results only. Keep personal titles, credentials, stream URLs, raw storage and Inspector links out of reports.
