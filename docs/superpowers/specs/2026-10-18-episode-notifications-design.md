# Episode Notifications Design

Date: 2026-10-18
Status: Approved
Author: Claude (brainstorming session)

## Summary

Let the user subscribe to a series from its details page, then run an isolated background check at launch that detects episodes that appeared on the server after subscription. Newly appeared episodes are shown in a dedicated "New Episodes" row on the Home screen (under the Last Watched / Favourites tabs row), hidden when empty.

## Motivation

- Users who follow ongoing series want to know when a new episode drops
- Xtream servers add episodes over time; the app already fetches `get_series_info` but discards "what's new" knowledge
- Home has space for a focused "what's next for you" row
- Check must be isolated from the splash preload so a future Settings page can disable any fetch independently

## Key Decisions

| Question | Decision |
|---|---|
| What counts as "new"? | Episode ID not present in the baseline snapshot taken at subscribe time (appeared after subscription) |
| Series with no watch history | Notify button disabled ("Watch an episode to subscribe") |
| How many cards per series | Only the earliest new episode (by season, then episode number) |
| Home placement | New row between tabs row and Settings/Logout row; hidden entirely when empty |
| Re-check frequency | Once per app launch, in the background after splash dismiss |
| Card press | Open series details page (existing `SHOW_DETAILS` flow) |
| Subscription cap | None — check every subscribed series each launch |
| Disable flag | Owned by the service (`setEnabled`/`isEnabled`, persisted in its own localStorage record, default `true`). No change to `src/config/settings.js` — no Settings page exists yet |

## Architecture

### Data Flow

```
Details page: user presses Notify button
  → WatchHistoryService confirms at least one watched episode for series
  → EpisodeNotificationsService.subscribe(series, baselineEpisodeIds from loaded data.episodes)
  → Subscription persisted (seriesId, seriesName, thumbnail, subscribedAt, baselineEpisodeIds)

App launch (after SplashPage.dismiss, fire-and-forget):
  → EpisodeCheckTask.run()
  → guards: isEnabled(), session, subscriptions non-empty
  → for each subscription (concurrency 3): SeriesService.getInfo(id, forceRefresh)
  → newEpisodes = currentEpisodeIds − baselineEpisodeIds
  → pick earliest by (season, episodeNum)
  → EpisodeNotificationsService.setCheckResults(list)
  → dispatch 'episodes:new' on document

Home mount:
  → read EpisodeNotificationsService.getNewEpisodes()
  → filter out series whose WatchHistory has caught up past the card's episode
  → render row; hidden if empty
  → card press → dispatch SHOW_DETAILS with series payload
```

### Components

#### 1. `src/services/EpisodeNotificationsService.js` (NEW)

Singleton, following the FavouritesService pattern (localStorage key `iptv_episode_notifications`, in-memory cache, defensive JSON parse, event dispatch on mutations).

Stored shape:

```js
{
  enabled: true,
  subscriptions: {
    [seriesId]: {
      seriesId, seriesName, thumbnail, subscribedAt, baselineEpisodeIds: string[]
    }
  },
  results: [
    {
      seriesId, seriesName, thumbnail,
      season, episodeIdx, episodeId, episodeTitle, containerExtension
    }
  ]
}
```

API:

- `subscribe(series, baselineEpisodeIds)` — series carries `id`, `name`, `cover`; throws/no-ops if missing history guard fails at call site
- `unsubscribe(seriesId)` — removes subscription and drops its entry from `results`, dispatches `episodes:new`
- `isSubscribed(seriesId)`
- `getSubscriptions()` — returns subscription list for the launch task
- `getNewEpisodes()` — returns `results`
- `setCheckResults(list)` — replaces `results`, dispatches `episodes:new`
- `setEnabled(bool)` / `isEnabled()` — persisted in the same record; future Settings UI calls `setEnabled`
- `clear()`

Events: `episodes:new` on `document` with `{ detail: { results } }` (same pattern as `fav:changed`).

#### 2. `src/tasks/EpisodeCheckTask.js` (NEW)

Background launch task, completely separate from `SplashPage._preloadContent()`.

- `static async run()` — fire-and-forget from `App` after `SplashPage.dismiss()` with `.catch(() => {})`; never blocks UI
- Guards (early returns): `!isEnabled()` → return; no session (`XtreamAuth` has no session) → return; no subscriptions → return
- Fetches each subscription via `SeriesService.getInfo(seriesId, true)` (force refresh, bypasses 5-min cache) with concurrency limit `CHECK_CONCURRENCY = 3` (small helper queue; no new dependencies)
- Per series: flatten `info.episodes` (object keyed by season) into `{ id, season, episodeNum, title, containerExtension }`, sort by (season, episodeNum), filter `!baselineEpisodeIds.includes(id)`, take first
- Failed fetches are swallowed per-series (omitted from results, retried next launch)
- Writes via `setCheckResults()`

#### 3. `src/pages/details/MediaDetailsPage.js` (MODIFY)

- Add notify toggle button to the actions row (alongside Play/Continue, Favourite, Reset)
- Disabled when no `WatchHistoryService.getById('series:' + seriesId)` entry, with subtle hint text "Watch an episode to subscribe"
- On press (enabled): `subscribe`/`unsubscribe` toggle; button visual state from `isSubscribed`
- Baseline comes from already-loaded `data.episodes` — no extra API call
- Style follows existing action buttons in `details.css`

#### 4. `src/pages/home/home.js` + `home.html` + `home.css` (MODIFY)

- New section between tabs row (Last Watched / Favourites) and Settings/Logout row: `.home-row` with header "New Episodes" + horizontal `.home-row__list` of cards
- Cards reuse the RecentCard visual language: series poster thumb, type badge "NEW", meta `S{season} · E{episodeIdx} — {title}`
- Hidden (`display: none`) when list is empty after the watch-history catch-up filter; hidden row skipped in `_buildFocusGrid()` / UP-DOWN navigation (same pattern as empty recent/favourites rows)
- Own grid row with horizontal scroll logic matching row 2 (`_scrollCard` pattern, instant scroll)
- Tap → dispatch existing `SHOW_DETAILS` event with `{ item: { id, name, cover }, type: 'series' }` (fields mapped from the stored result: `seriesId`→`id`, `seriesName`→`name`, `thumbnail`→`cover` — these are the fields `MediaDetailsPage` reads; details page already auto-selects last-watched season)
- Listen for `episodes:new` while mounted → re-render section
- Thumbnails via plain `<img src>` like existing RecentCard usage (no ImageCache change)

### Design System (matching existing)

- Colors: `var(--accent)` `#6c5ce7`, `var(--bg-primary)` `#0a0a0f`
- Section header styling matches existing `.home-row` headers
- Focus: `border-color` only, no transform (WebOS perf constraint)
- Scroll: `behavior: 'instant'`

### Error Handling

- Launch task failures: silent (`.catch(() => {})` + per-series swallow); next launch retries
- Subscribe/unsubscribe: no error UI; localStorage quota handled like FavouritesService (trim oldest results)
- Series with episodes removed server-side: set-difference only adds; no crash

### Performance

- Launch check runs post-dismiss, never blocks splash progress
- `get_series_info` called once per subscribed series per launch; concurrency capped at 3
- Home render is pure localStorage reads; no network on Home mount
- No `transform: scale`, instant scroll — existing WebOS constraints respected

## Files Changed

| File | Type | Description |
|---|---|---|
| `src/services/EpisodeNotificationsService.js` | NEW | Subscriptions + results persistence, events, enable flag |
| `src/tasks/EpisodeCheckTask.js` | NEW | Background launch check (concurrency-limited get_series_info) |
| `src/main.js` | MODIFY | Fire EpisodeCheckTask after splash dismiss |
| `src/pages/details/MediaDetailsPage.js` | MODIFY | Notify toggle button, subscribe/unsubscribe |
| `src/pages/details/details.html` | MODIFY | Notify button markup |
| `src/pages/details/details.css` | MODIFY | Notify button styles |
| `src/pages/home/home.js` | MODIFY | New Episodes row, focus grid, SHOW_DETAILS, events:new |
| `src/pages/home/home.html` | MODIFY | Section markup |
| `src/pages/home/home.css` | MODIFY | Section + card styles |

## Success Criteria

1. Notify button visible on series details; disabled with hint until one episode is watched
2. Subscribing persists across restarts; button reflects subscribed state on revisit
3. After launch, subscribed series with server-side new episodes appear as one card each (earliest new episode) in the Home "New Episodes" row
4. Row hidden when no new episodes; focus navigation skips it
5. Pressing a card opens the series details page
6. Watching the new episode removes its card mid-session (history catch-up filter)
7. Unsubscribing from details removes the series' card immediately
8. With `setEnabled(false)` the launch check makes zero API calls
9. No splash progress delay; check failures never surface errors
