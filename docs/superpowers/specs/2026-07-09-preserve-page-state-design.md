# Preserve Page State on Navigation — Design Spec

## Problem

When navigating from Movies/Series/LiveTV → Details/Player → Back, the previous page is destroyed and recreated from scratch. Although API data is cached (fast re-fetch), UI state is lost:
- Selected category resets to "All"
- Scroll position resets to top
- Focus position resets to default
- Search query is cleared

## Root Cause

`_destroyCurrent()` in `main.js` destroys the current page instance on every forward navigation. Back navigation creates a brand-new page that starts fresh.

## Approach: State Snapshot Save/Restore

**Before destroying a page**, capture its UI state into a plain object.  
**When recreating it on back**, pass that state so it can restore itself.

This is the minimal approach:
- No DOM caching or page stacking (saves memory on WebOS)
- No new abstractions — each page just saves/restores its own state
- API cache already handles data re-fetch speed

## What State Gets Saved

### MoviesPage & SeriesPage
- `activeCatId` — which category is selected
- `sidebarIdx` — which category index in sidebar  
- `gridRow`, `gridCol` — focus position in grid
- `searchQ` — search query text
- `region` — which focus region is active

### LiveTVPage
- `activeCat` — which category is selected
- `catIdx` — category index in sidebar
- `chIdx` — channel index
- `region` — focus region
- `catQ`, `chQ` — search queries
- `playingId` — currently playing channel (if any)

## How It Works

1. Each page adds a `getState()` method returning a plain object with its UI state
2. Each page's `mount()` accepts an optional `restoreState` parameter
3. After data loads, if `restoreState` exists, the page selects the saved category, scrolls to the saved position, and restores focus
4. `main.js` saves state when pushing to details/player, passes it back when popping

## Changes

### main.js
- Before calling `_showDetails()` / `_showPlayer()`, save current page state via `getState()` into the history state
- When back-navigating to Movies/Series/LiveTV, pass the saved state to the new page

### MoviesPage.js
- Add `static PAGE_ID = 'movies'`
- Add `getState()` → returns `{ activeCatId, sidebarIdx, gridRow, gridCol, searchQ, region }`
- Modify `mount()` to accept and store `restoreState`
- After `_loadData()` completes, call `_restoreState()` if state exists
- `_restoreState()` selects the saved category, sets grid position, restores focus

### SeriesPage.js
- Same pattern as MoviesPage with `static PAGE_ID = 'series'`

### LiveTVPage.js
- Same pattern, also restoring `playingId` channel

## Out of Scope
- Home page state (it refreshes recent items anyway)
- Details page state (always re-created from item data)
- Player page state (transient by nature)

## Success Criteria
1. Navigate Movies → pick category "Action" → scroll down → open a movie → back → "Action" is still selected, scroll position preserved
2. Same flow for Series
3. Same flow for LiveTV
4. Deep nav: Movies → Details → Player → back → back → Movies state preserved
