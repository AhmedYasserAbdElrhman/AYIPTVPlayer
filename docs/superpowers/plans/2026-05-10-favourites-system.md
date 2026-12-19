# Favourites System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve the existing favourites system with O(1) ID lookup, in-place card DOM patching on toggle, a RED button hint in the bottom bar, and a clean cross-page event contract.

**Architecture:** `FavouritesService` dispatches a `fav:changed` DOM event after every mutation; `HomePage` listens and patches card classes in-place without rebuilding the DOM. The RED hint element lives in the bottom bar HTML and shows/hides via an opacity class toggled from `_setFocus`.

**Tech Stack:** Vanilla JS ES6+, plain CSS3, no build step needed for these changes (Vite hot-reloads automatically via `npm run dev`).

---

## File Map

| File | Change |
|------|--------|
| `src/services/FavouritesService.js` | Add `_idSet` Set, O(1) `has()`, `fav:changed` dispatch |
| `src/pages/home/home.html` | Add RED hint `<div>` inside `.home-bottom` |
| `src/pages/home/home.css` | Add `.home-bottom__hint` and `.home-bottom__hint-key` styles |
| `src/pages/home/home.js` | Add `redHint` DOM ref, `fav:changed` listener, simplify `_toggleFavourite`, hint in `_setFocus` |

---

## Task 1: FavouritesService — O(1) lookup + fav:changed event

**Files:**
- Modify: `src/services/FavouritesService.js`

### Context

Current `has(id)` scans the array with `.some()` — O(n). We add a `_idSet` Set kept in sync with `_cache`. After every mutation we dispatch `fav:changed` on `document` so any page can react without being directly coupled.

- [ ] **Step 1: Replace FavouritesService.js with the updated implementation**

Open `src/services/FavouritesService.js` and replace the entire file contents with:

```js
const STORAGE_KEY = 'iptv_favourites';
const MAX_ENTRIES = 100;

class FavouritesService {
    constructor() {
        this._cache = null;
        this._idSet = new Set();
    }

    add(item) {
        const list = this._load();
        const idx = list.findIndex(f => f.id === item.id);
        if (idx >= 0) list.splice(idx, 1);
        list.unshift({ ...item, addedAt: Date.now() });
        if (list.length > MAX_ENTRIES) list.length = MAX_ENTRIES;
        this._save(list);
        this._dispatch();
    }

    remove(id) {
        this._save(this._load().filter(f => f.id !== id));
        this._dispatch();
    }

    toggle(item) {
        if (this.has(item.id)) { this.remove(item.id); return false; }
        this.add(item); return true;
    }

    has(id) {
        this._load();
        return this._idSet.has(id);
    }

    getAll() { return this._load(); }
    clear() { this._save([]); this._dispatch(); }

    _load() {
        if (this._cache) return this._cache;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            this._cache = raw ? JSON.parse(raw) : [];
        } catch { this._cache = []; }
        this._idSet = new Set(this._cache.map(f => f.id));
        return this._cache;
    }

    _save(list) {
        this._cache = list;
        this._idSet = new Set(list.map(f => f.id));
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        } catch (err) {
            if (err.name === 'QuotaExceededError') {
                list.splice(list.length - 20, 20);
                this._cache = list;
                this._idSet = new Set(list.map(f => f.id));
                try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch (_) {}
            }
        }
    }

    _dispatch() {
        document.dispatchEvent(new CustomEvent('fav:changed', {
            detail: { list: this._cache }
        }));
    }
}

export default new FavouritesService();
```

- [ ] **Step 2: Verify toggle() still dispatches only once**

`toggle()` calls `add()` or `remove()` — both call `_dispatch()`. `toggle()` itself does NOT call `_dispatch()` again. Confirm this by reading the code above: `toggle` → `add` → `_dispatch`. One event per action. ✓

- [ ] **Step 3: Commit**

```bash
git add src/services/FavouritesService.js
git commit -m "feat(favourites): O(1) has() via Set + fav:changed DOM event"
```

---

## Task 2: home.html — RED hint element

**Files:**
- Modify: `src/pages/home/home.html`

### Context

The hint goes inside `.home-bottom`, between `.home-bottom__left` and `.home-bottom__exp`. It always occupies space (no layout shift) and is invisible by default — CSS opacity controls visibility.

- [ ] **Step 1: Add the RED hint div**

In `src/pages/home/home.html`, find the closing tag of `.home-bottom__left` (line ~197, `</div>`) and insert the hint block immediately after it, before the `<!-- Expiration -->` comment:

```html
            <!-- RED button hint — visible when content cards focused -->
            <div class="home-bottom__hint" id="red-hint">
                <span class="home-bottom__hint-key">RED</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20">
                    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                </svg>
                Favourite
            </div>
```

The resulting `.home-bottom` structure should be:
```
.home-bottom
  .home-bottom__left       (settings + logout buttons)
  .home-bottom__hint       ← new, id="red-hint"
  .home-bottom__exp        (expiry date)
```

- [ ] **Step 2: Commit**

```bash
git add src/pages/home/home.html
git commit -m "feat(home): add RED hint element to bottom bar"
```

---

## Task 3: home.css — RED hint styles

**Files:**
- Modify: `src/pages/home/home.css`

### Context

Two rules: the hint container (flex row, hidden by default via `opacity: 0`) and the red key badge. Single-property `opacity` transition is cheap on WebOS — no layout, no paint.

- [ ] **Step 1: Append styles to home.css**

At the very end of `src/pages/home/home.css`, append:

```css
/* ─── RED Button Hint ───────────────────────────────────────── */

.home-bottom__hint {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 20px;
    color: #6b6b80;
    opacity: 0;
    transition: opacity 80ms linear;
}

.home-bottom__hint.visible {
    opacity: 1;
}

.home-bottom__hint-key {
    padding: 4px 12px;
    background: #e11d48;
    border-radius: 8px;
    color: white;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0.5px;
}

.home-bottom__hint svg {
    flex-shrink: 0;
    color: #e11d48;
}
```

- [ ] **Step 2: Commit**

```bash
git add src/pages/home/home.css
git commit -m "feat(home): style RED button hint"
```

---

## Task 4: home.js — wire fav:changed listener + hint visibility

**Files:**
- Modify: `src/pages/home/home.js`

### Context

Four changes in `home.js`:
1. Cache `#red-hint` in `_cacheDom()`
2. Add `fav:changed` listener in `_bindEvents()`, remove in `destroy()`
3. Simplify `_toggleFavourite()` — it now only calls `FavouritesService.toggle()`; all UI update logic moves to the event handler
4. Toggle `.visible` on `redHint` inside `_setFocus()` when row is 2

- [ ] **Step 1: Add redHint to _cacheDom()**

In `src/pages/home/home.js`, find `_cacheDom()`. The `this._els` object currently ends with `expWrap`. Add `redHint` as the last entry:

```js
_cacheDom() {
    this._els = {
        time: this._container.querySelector('#topbar-time'),
        date: this._container.querySelector('#topbar-date'),
        cardLive: this._container.querySelector('#card-livetv'),
        cardMovies: this._container.querySelector('#card-movies'),
        cardSeries: this._container.querySelector('#card-series'),
        liveCount: this._container.querySelector('#card-livetv-count'),
        moviesCount: this._container.querySelector('#card-movies-count'),
        seriesCount: this._container.querySelector('#card-series-count'),
        tabRecent: this._container.querySelector('#tab-recent'),
        tabFavourites: this._container.querySelector('#tab-favourites'),
        favouritesList: this._container.querySelector('#favourites-list'),
        favouritesEmpty: this._container.querySelector('#favourites-empty'),
        recentList: this._container.querySelector('#recent-list'),
        recentEmpty: this._container.querySelector('#recent-empty'),
        btnSettings: this._container.querySelector('#btn-settings'),
        btnLogout: this._container.querySelector('#btn-logout'),
        expDate: this._container.querySelector('#bottom-exp-date'),
        expDays: this._container.querySelector('#bottom-exp-days'),
        expWrap: this._container.querySelector('#bottom-exp'),
        redHint: this._container.querySelector('#red-hint'),
    };
}
```

- [ ] **Step 2: Add fav:changed listener in _bindEvents()**

In `_bindEvents()`, after the existing `document.addEventListener('keydown', ...)` line, add:

```js
this._favChangedHandler = (e) => {
    this._favouriteItems = e.detail.list;
    this._recentCards.forEach(card => {
        card.classList.toggle('recent-card--fav', FavouritesService.has(card.dataset.itemId));
    });
    this._renderFavourites();
};
document.addEventListener('fav:changed', this._favChangedHandler);
```

- [ ] **Step 3: Remove fav:changed listener in destroy()**

In `destroy()`, after the existing `document.removeEventListener('keydown', this._keyHandler)` line, add:

```js
document.removeEventListener('fav:changed', this._favChangedHandler);
```

- [ ] **Step 4: Simplify _toggleFavourite()**

Replace the current `_toggleFavourite()` method (which manually re-renders both lists and restores focus) with:

```js
_toggleFavourite(item) {
    FavouritesService.toggle(item);
}
```

The `fav:changed` event handler now owns all UI updates. Focus restoration is no longer needed because the DOM nodes are no longer recreated — only a CSS class toggles.

- [ ] **Step 5: Toggle hint visibility in _setFocus()**

In `_setFocus(row, col)`, after the line `this._focusRow = row;`, add:

```js
if (this._els.redHint) {
    this._els.redHint.classList.toggle('visible', row === 2);
}
```

- [ ] **Step 6: Verify the full _setFocus method looks like this**

```js
_setFocus(row, col) {
    const target = this._rows[row]?.[col];
    if (!target) return;

    if (this._prevFocused) {
        this._prevFocused.classList.remove('focused');
    }

    target.classList.add('focused');
    this._prevFocused = target;

    this._focusRow = row;
    this._focusCol = col;

    if (this._els.redHint) {
        this._els.redHint.classList.toggle('visible', row === 2);
    }

    if (row === 2 && col >= 0) {
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
}
```

- [ ] **Step 7: Commit**

```bash
git add src/pages/home/home.js
git commit -m "feat(home): wire fav:changed listener + RED hint visibility"
```

---

## Task 5: Manual Verification

- [ ] **Step 1: Start dev server**

```bash
npm run dev
```

Open browser at `http://localhost:8888`.

- [ ] **Step 2: Verify RED hint**

Navigate focus to Row 2 (content cards — Tab down from the tab row). The RED hint in the bottom bar should **appear**. Navigate focus back to Row 0 or Row 3. Hint should **disappear**. No layout shift when it appears/disappears.

- [ ] **Step 3: Verify fav toggle from Recent tab**

Add a watch history entry if none exist (play something). Navigate to a recent card. Press RED key (or click the heart on the card). The card's heart should turn red **without the list rebuilding** (other cards stay in place, no flicker). Navigate to Favourites tab — the item appears.

- [ ] **Step 4: Verify fav toggle removes from Favourites tab**

On the Favourites tab, focus a card. Press RED. Card disappears from Favourites list. Switch to Recent tab — the card's heart is now empty.

- [ ] **Step 5: Verify fav:changed from console (cross-page contract)**

Open browser DevTools console and run:
```js
document.addEventListener('fav:changed', e => console.log('fav:changed', e.detail.list.length));
```
Then toggle a favourite. Should see `fav:changed 1` (or current count) logged. This confirms the event fires correctly for future pages to consume.

- [ ] **Step 6: Verify O(1) has() — no regression**

In DevTools console:
```js
import('/src/services/FavouritesService.js').then(m => {
    const svc = m.default;
    console.log('has test-id:', svc.has('test-id')); // false
    svc.add({ id: 'test-id', name: 'Test', type: 'movie' });
    console.log('has test-id after add:', svc.has('test-id')); // true
    svc.remove('test-id');
    console.log('has test-id after remove:', svc.has('test-id')); // false
});
```

---

## Cross-page Contract (Reference)

When details/player pages are built, adding fav support requires only:

```js
import FavouritesService from '../../services/FavouritesService.js';

// Check state (O(1))
const isFav = FavouritesService.has(item.id);

// Toggle — home page reacts automatically via fav:changed
FavouritesService.toggle({
    id: item.id,
    name: item.name,
    type: 'live' | 'movie' | 'series',
    thumbnail: item.thumbnail,  // optional
    meta: item.meta,            // optional
});
```

No listener registration needed in the new page. Home already handles the event.
