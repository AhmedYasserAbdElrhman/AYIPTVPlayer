# Favourites System — Design Spec
Date: 2026-05-10

## Overview

Improve the existing favourites implementation with three targeted changes:
1. O(1) ID lookup in FavouritesService via a Set
2. In-place card DOM patching on toggle (no full re-render)
3. RED button hint in bottom bar + cross-page event contract

Approach A: minimal patch, no new abstractions, backwards-compatible with future details/player pages.

---

## 1. FavouritesService (`src/services/FavouritesService.js`)

### Changes
- Add `_idSet = new Set()` maintained in sync with `_cache`
- Rebuild `_idSet` in `_load()` and after every `_save()`
- `has(id)` uses `this._idSet.has(id)` — O(1)
- After every mutating operation (`add`, `remove`, `toggle`) dispatch:
  ```js
  document.dispatchEvent(new CustomEvent('fav:changed', {
      detail: { list: this._cache }
  }));
  ```
- No external subscriber array needed — standard DOM events suffice

### Unchanged
- localStorage key, MAX_ENTRIES, QuotaExceededError fallback
- Singleton export

---

## 2. home.js (`src/pages/home/home.js`)

### In-place card patch

Replace current `_toggleFavourite` teardown/rebuild. `_toggleFavourite` now just calls:
```js
FavouritesService.toggle(item);
// fav:changed fires → handler patches cards + re-renders favourites list
```

No explicit re-render in `_toggleFavourite` itself. All patching happens in the `fav:changed` handler.
Recent list DOM nodes are untouched — only `.recent-card--fav` class toggles on existing elements.

### fav:changed listener

In `_bindEvents()`:
```js
this._favChangedHandler = (e) => {
    this._favouriteItems = e.detail.list;
    // patch every recent card's heart — handles toggles from any page
    this._recentCards.forEach(card => {
        card.classList.toggle('recent-card--fav', FavouritesService.has(card.dataset.itemId));
    });
    this._renderFavourites();
};
document.addEventListener('fav:changed', this._favChangedHandler);
```

Remove listener in `destroy()`.

### RED hint visibility

In `_setFocus(row, col)` — after applying `.focused`:
```js
this._els.redHint.classList.toggle('visible', row === 2);
```

Add `redHint` to `_cacheDom()`:
```js
redHint: this._container.querySelector('#red-hint'),
```

---

## 3. home.html

Add inside `.home-bottom`, alongside existing buttons:

```html
<div class="home-bottom__hint" id="red-hint">
    <span class="home-bottom__hint-key">RED</span>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="20" height="20">
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
    </svg>
    Favourite
</div>
```

---

## 4. home.css

```css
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
```

No layout shift — element always occupies space, only opacity toggles. Single-property transition, TV-safe.

---

## 5. Cross-page contract (Details / Player)

Any page that wants to toggle favourites:

```js
import FavouritesService from '../../services/FavouritesService.js';

// Read state
const isFav = FavouritesService.has(item.id); // boolean, O(1)

// Toggle (fires fav:changed on document automatically)
FavouritesService.toggle(item);
```

**Required item shape:**
```js
{
    id: string,          // unique identifier
    name: string,
    type: 'live' | 'movie' | 'series',
    thumbnail?: string,
    meta?: string,
}
```

Home listens to `fav:changed` already — no extra wiring needed in future pages.

---

## Out of scope

- Visual flash/pulse on toggle (user chose silent update)
- Favourites UI on details/player pages (not built yet — contract only)
- Sorting or filtering favourites list
