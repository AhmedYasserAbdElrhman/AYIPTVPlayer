# Preserve Page State on Navigation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preserve UI state (selected category, scroll position, focus) when navigating from Movies/Series/LiveTV to Details/Player and back.

**Architecture:** Each page gets `getState()` and `restoreState` support. `main.js` saves state into history entries before forward navigation and passes it back on back navigation. API data cache already handles fast re-fetching.

**Tech Stack:** Vanilla JS (existing codebase patterns)

---

### Task 1: Add `getState()` and state restore to MoviesPage

**Files:**
- Modify: `src/pages/movies/MoviesPage.js`

- [ ] **Step 1: Add `static PAGE_ID`**

At line 39 (inside the class, before the constructor), add:

```javascript
    static PAGE_ID = 'movies';
```

- [ ] **Step 2: Add `getState()` method**

After the `destroy()` method (after line 118), add:

```javascript
    getState() {
        return {
            activeCatId: this._activeCatId,
            sidebarIdx: this._sidebarIdx,
            gridRow: this._gridRow,
            gridCol: this._gridCol,
            searchQ: this._searchQ,
            region: this._region,
            scrollTop: this._els.contentGrid ? this._els.contentGrid.scrollTop : 0,
            catScrollTop: this._els.categoryList ? this._els.categoryList.scrollTop : 0,
        };
    }
```

- [ ] **Step 3: Modify `mount()` to accept and store `restoreState`**

Change `mount(container)` signature and store the state:

```javascript
    async mount(container, restoreState) {
        this._container = container;
        this._restoreState = restoreState || null;
```

The rest of `mount()` stays the same.

- [ ] **Step 4: Add `_applyRestoredState()` method**

After `getState()`, add:

```javascript
    _applyRestoredState() {
        const s = this._restoreState;
        if (!s) return;
        this._restoreState = null;

        // Restore category selection
        if (s.activeCatId && s.activeCatId !== ALL_CATEGORIES_ID) {
            this._selectCategory(String(s.activeCatId));
        }

        // Restore sidebar scroll and index
        if (s.sidebarIdx != null) {
            this._sidebarIdx = s.sidebarIdx;
        }
        if (s.catScrollTop && this._els.categoryList) {
            this._els.categoryList.scrollTop = s.catScrollTop;
        }

        // Restore grid position
        if (s.gridRow != null) this._gridRow = s.gridRow;
        if (s.gridCol != null) this._gridCol = s.gridCol;

        // Restore grid scroll
        if (s.scrollTop && this._els.contentGrid) {
            this._els.contentGrid.scrollTop = s.scrollTop;
        }

        // Restore focus
        const region = s.region != null ? s.region : 2;
        if (region === 3) {
            this._setFocus(3);
        } else if (region === 2) {
            this._setFocus(2, this._sidebarIdx);
        } else {
            this._setFocus(region, 0);
        }
    }
```

- [ ] **Step 5: Call `_applyRestoredState()` after data loads**

In `_loadData()`, after `this._showLoading(false);` (line 202), add:

```javascript
            this._applyRestoredState();
```

Also, change the default `_setFocus(2, 0)` call in `mount()` (line 102) to be conditional:

```javascript
        if (!this._restoreState) this._setFocus(2, 0);
```

---

### Task 2: Add `getState()` and state restore to SeriesPage

**Files:**
- Modify: `src/pages/series/SeriesPage.js`

- [ ] **Step 1: Add `static PAGE_ID`**

At line 33 (inside the class, before the constructor), add:

```javascript
    static PAGE_ID = 'series';
```

- [ ] **Step 2: Add `getState()` method**

After the `destroy()` method (after line 121), add:

```javascript
    getState() {
        return {
            activeCatId: this._activeCatId,
            sidebarIdx: this._sidebarIdx,
            gridRow: this._gridRow,
            gridCol: this._gridCol,
            searchQ: this._searchQ,
            region: this._region,
            scrollTop: this._els.contentGrid ? this._els.contentGrid.scrollTop : 0,
            catScrollTop: this._els.categoryList ? this._els.categoryList.scrollTop : 0,
        };
    }
```

- [ ] **Step 3: Modify `mount()` to accept and store `restoreState`**

Change `mount(container)` to:

```javascript
    async mount(container, restoreState) {
        this._container = container;
        this._restoreState = restoreState || null;
```

- [ ] **Step 4: Add `_applyRestoredState()` method**

After `getState()`, add:

```javascript
    _applyRestoredState() {
        const s = this._restoreState;
        if (!s) return;
        this._restoreState = null;

        if (s.activeCatId && s.activeCatId !== ALL_CATEGORIES_ID) {
            this._selectCategory(String(s.activeCatId));
        }

        if (s.sidebarIdx != null) this._sidebarIdx = s.sidebarIdx;
        if (s.catScrollTop && this._els.categoryList) {
            this._els.categoryList.scrollTop = s.catScrollTop;
        }

        if (s.gridRow != null) this._gridRow = s.gridRow;
        if (s.gridCol != null) this._gridCol = s.gridCol;

        if (s.scrollTop && this._els.contentGrid) {
            this._els.contentGrid.scrollTop = s.scrollTop;
        }

        const region = s.region != null ? s.region : 2;
        if (region === 3) {
            this._setFocus(3);
        } else if (region === 2) {
            this._setFocus(2, this._sidebarIdx);
        } else {
            this._setFocus(region, 0);
        }
    }
```

- [ ] **Step 5: Call `_applyRestoredState()` after data loads**

In `_loadData()`, after `this._showLoading(false);` (line 197), add:

```javascript
            this._applyRestoredState();
```

Change the default focus in `mount()` (line 105) to:

```javascript
        if (!this._restoreState) this._setFocus(2, 0);
```

---

### Task 3: Add `getState()` and state restore to LiveTVPage

**Files:**
- Modify: `src/pages/livetv/LiveTVPage.js`

- [ ] **Step 1: Add `getState()` method**

After the `destroy()` method (after line 130), add:

```javascript
    getState() {
        return {
            activeCat: this._activeCat,
            catIdx: this._catIdx,
            chIdx: this._chIdx,
            region: this._region,
            catQ: this._catQ,
            chQ: this._chQ,
            playingId: this._playingId,
            catScrollTop: this._el.catList ? this._el.catList.scrollTop : 0,
            chScrollTop: this._el.chList ? this._el.chList.scrollTop : 0,
        };
    }
```

- [ ] **Step 2: Modify `mount()` to accept `restoreState`**

Change `mount(container)` to:

```javascript
    async mount(container, restoreState) {
        this._container = container;
        this._restoreState = restoreState || null;
```

- [ ] **Step 3: Add `_applyRestoredState()` method**

After `getState()`, add:

```javascript
    _applyRestoredState() {
        const s = this._restoreState;
        if (!s) return;
        this._restoreState = null;

        if (s.activeCat && s.activeCat !== ALL_CAT_ID) {
            this._pickCat(String(s.activeCat));
        }

        if (s.catIdx != null) this._catIdx = s.catIdx;
        if (s.catScrollTop && this._el.catList) {
            this._el.catList.scrollTop = s.catScrollTop;
        }

        if (s.chIdx != null) this._chIdx = s.chIdx;
        if (s.chScrollTop && this._el.chList) {
            this._el.chList.scrollTop = s.chScrollTop;
        }

        // Restore playing channel
        if (s.playingId) {
            const stream = this._viewStreams.find(
                st => String(st.stream_id) === String(s.playingId)
            );
            if (stream) this._play(stream);
        }

        const region = s.region != null ? s.region : 2;
        if (region === 4) {
            this._focusTo(4, this._chIdx);
        } else if (region === 2) {
            this._focusTo(2, this._catIdx);
        } else {
            this._focusTo(region, 0);
        }
    }
```

- [ ] **Step 4: Call `_applyRestoredState()` after data loads**

In `_loadData()`, after `this._focusTo(2, 0);` (line 278), add:

```javascript
            this._applyRestoredState();
```

Change the default focus in `mount()` (line 113) to:

```javascript
        if (!this._restoreState) this._focusTo(2, 0);
```

---

### Task 4: Wire state save/restore into main.js navigation

**Files:**
- Modify: `src/main.js`

- [ ] **Step 1: Save page state before showing details**

Modify the `SHOW_DETAILS` event listener (lines 165-167) to save current page state:

```javascript
        this._container.addEventListener(EVENTS.SHOW_DETAILS, (e) => {
            this._savedPageState = this._currentPage?.getState?.() || null;
            this._savedPageId = this._currentPage?.constructor?.PAGE_ID || null;
            this._showDetails(e.detail);
        });
```

- [ ] **Step 2: Save page state before showing player**

Modify the `PLAY_REQUEST` event listener (lines 170-172) similarly:

```javascript
        this._container.addEventListener(EVENTS.PLAY_REQUEST, (e) => {
            // Only save if not already on details page (details→player shouldn't overwrite movies/series state)
            if (!this._savedPageState) {
                this._savedPageState = this._currentPage?.getState?.() || null;
                this._savedPageId = this._currentPage?.constructor?.PAGE_ID || null;
            }
            this._showPlayer(e.detail);
        });
```

- [ ] **Step 3: Initialize the saved state fields in constructor**

In the `App` constructor (after line 34), add:

```javascript
        this._savedPageState = null;
        this._savedPageId = null;
```

- [ ] **Step 4: Modify `_showMovies`, `_showSeries`, `_showLiveTV` to accept and pass restore state**

Change the three methods:

```javascript
    async _showMovies(skipPush, restoreState) {
        this._destroyCurrent();
        this._currentPage = new MoviesPage();
        await this._currentPage.mount(this._container, restoreState);
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.MOVIES);
    }

    async _showSeries(skipPush, restoreState) {
        this._destroyCurrent();
        this._currentPage = new SeriesPage();
        await this._currentPage.mount(this._container, restoreState);
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.SERIES);
    }

    async _showLiveTV(skipPush, restoreState) {
        this._destroyCurrent();
        this._currentPage = new LiveTVPage();
        await this._currentPage.mount(this._container, restoreState);
        if (!skipPush) WebOSBackHandler.pushPageState(PAGES.LIVETV);
    }
```

- [ ] **Step 5: Restore state on back navigation**

In the popstate handler's switch statement (lines 199-222), update the Movies, Series, and LiveTV cases to pass saved state:

```javascript
                    case PAGES.MOVIES: {
                        const rs = this._savedPageId === PAGES.MOVIES ? this._savedPageState : null;
                        this._savedPageState = null;
                        this._savedPageId = null;
                        this._showMovies(true, rs);
                        break;
                    }
                    case PAGES.SERIES: {
                        const rs = this._savedPageId === PAGES.SERIES ? this._savedPageState : null;
                        this._savedPageState = null;
                        this._savedPageId = null;
                        this._showSeries(true, rs);
                        break;
                    }
                    case PAGES.LIVETV: {
                        const rs = this._savedPageId === PAGES.LIVETV ? this._savedPageState : null;
                        this._savedPageState = null;
                        this._savedPageId = null;
                        this._showLiveTV(true, rs);
                        break;
                    }
```

- [ ] **Step 6: Clear saved state on peer navigation**

In the `HOME_NAVIGATE` handler (lines 146-157), clear saved state when doing peer navigation:

```javascript
        this._container.addEventListener(EVENTS.HOME_NAVIGATE, (e) => {
            this._savedPageState = null;
            this._savedPageId = null;
            const { target } = e.detail;
```

---

### Task 5: Manual Verification

- [ ] **Step 1: Test Movies flow**

Navigate: Home → Movies → select a category (not "All") → scroll down in grid → open a movie detail → press Back.

Verify: Same category is selected, scroll position preserved, focus is in the right region.

- [ ] **Step 2: Test Series flow**

Same as Step 1 but for Series page.

- [ ] **Step 3: Test LiveTV flow**

Navigate: Home → LiveTV → select a category → select a channel → press Back (from player or details).

Verify: Same category selected, channel list position preserved.

- [ ] **Step 4: Test deep navigation**

Navigate: Movies → Details → Player → Back → Back.

Verify: Movies page restores to the correct category and position.

- [ ] **Step 5: Test peer navigation doesn't leak state**

Navigate: Movies → Back → Series → Back → Movies.

Verify: Movies starts fresh (no leftover state from previous visit).
