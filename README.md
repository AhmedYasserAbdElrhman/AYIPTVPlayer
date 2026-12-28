# AY IPTV Player · Restore playback positions after the Settings upgrade

The [legacy ownership handoff](docs/settings-module/parts/part-06h-legacy-ownership.md) supersedes the original playback-position confirmation flow.

A viewer could see **Continue episode 8** and still start at 0:00. [Details](src/pages/details/MediaDetailsPage.js) gets the episode from watch history. [PlayerPage](src/pages/player/PlayerPage.js) asks for the saved time using a separate movie or episode key. The [legacy history repair](docs/settings-module/parts/part-06c-legacy-login.md) preserved the old positions in `iptv_playback_progress`, while the player reads the signed-in account’s `collections.progress`.

## What the viewer sees

1. Home can offer **Restore playback positions?**, **Restore favourites?**, and **Restore followed series?** separately. Each dialog starts on **Later**. Later or Back leaves that category untouched and allows another offer on a future verified sign-in or app restart.
2. Select **All belong to this account and provider only**, then choose **Restore** in the second dialog for that category. Use Later if any records were shared, mixed or uncertain. Older records lack individual owners. A position cleared or completed before the current offer can reappear.
3. With **Settings → Playback → Resume playback → Ask**, open an unfinished movie or the same episode. **Continue watching** shows the saved time once the video can seek there. OK resumes playback. The existing automatic resume and start-over choices still apply.

## Recovery rules

- [AccountMigration](src/services/AccountMigration.js) verifies the original account, provider and shared bytes before offering recovery. The viewer confirms ownership separately for each category before any unclaimed records reach account services, cards or episode checks.
- [Home](src/pages/home/home.js) offers each eligible category once per verified session. Confirmation rechecks the active source, account, privacy and stored data. An intervening progress write, completion or clear invalidates an outstanding progress offer. Positions that expire while the dialog is open are skipped.
- [PlaybackPolicy](src/services/PlaybackPolicy.js) requires at least 10 seconds and less than 95% completion. Import accepts movie and episode positions from the last 30 days, excluding future timestamps. Keep the original timestamp. Preserve any scoped position of 10 seconds or more. Replace a shorter replay only when both durations match.
- Confirmation writes the merged positions and `legacyProgressRecovered: true` together, then checks the stored result. This prevents later clears from being undone on restart. Quota denial with an unchanged account record leaves recovery retryable. The original shared data stays intact.

## Verify a change

Run from the repository root with Node.js 20 and the project dependencies installed. Settings and Playlist Sources are included by default. Xtream remains the initial source, and importing a playlist is an explicit user action. No feature flags or .env file are required. The build command below uses a separate output directory and leaves existing TV packages alone.

```sh
node --test tests/AccountRetention.test.js tests/HomePage.test.js tests/PlaybackPreferences.test.js tests/PlayerPage.test.js tests/ViewingPrivacy.test.js
node --test tests/*.test.js
npm exec -- vite build --outDir output/verify-resume
```

**Original playback-position verification on 26 December 2026.** All 221 focused tests and 645 total tests passed on Node.js 20.12.2. The default, Settings-only and Settings with playlists builds succeeded. The [account fixture](tests/AccountRetention.test.js) reproduces a two-second replay hiding a 19-minute position, verifies the precise seek on OK and covers restart, deletion, privacy, quota failure and changed data. [Home tests](tests/HomePage.test.js) cover English and Arabic confirmation, deferral and backgrounding during dialog load.

**Earlier LG TV playback-position check.** The account held 40 recovered positions across 36 episodes and four movies. The original 514 records remained intact. One episode and one movie displayed the correct saved time and sought to it on OK. Test playback writes were isolated. The account record was unchanged by those tests and the app returned to Home.

## If the prompt is missing again

1. Check the account’s recovery marker, privacy choices and active provider. Use synthetic data to reproduce a missing offer. Use a reader compatible with scoped storage on upgraded devices. Avoid clearing storage, deleting the marker, signing out or downgrading to force a retry.
2. Check the exact key from [WatchHistoryEntry.getProgressKey()](src/models/WatchHistoryEntry.js), including the series, season and episode ID. Check age, duration and completion against the rules above.
3. If the saved time is present, inspect `PlayerPage._prepareResume()` and [VideoPlayer.onSeekReady()](src/components/VideoPlayer/VideoPlayer.js). Check the Ask setting, paused startup recovery and whether the current video’s seekable ranges contain the saved second.
4. Record counts and comparison results only. Keep personal titles, credentials, stream URLs, raw storage and Inspector links out of reports.
