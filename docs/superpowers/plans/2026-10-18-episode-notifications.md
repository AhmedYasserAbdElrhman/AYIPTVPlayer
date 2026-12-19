# Episode Notifications Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let users subscribe to a series from its details page; a background launch check finds episodes that appeared after subscription and shows them in a "New Episodes" Home row.

**Architecture:** New `EpisodeNotificationsService` singleton (localStorage `iptv_episode_notifications`) holds subscriptions (with baseline episode-ID snapshots) and check results. New `EpisodeCheckTask` runs fire-and-forget after splash dismiss, fetching `get_series_info` per subscription (concurrency 3) and diffing against baselines. Details page gets a Notify toggle; Home gets a new focus-grid row (between the tabs row and Settings/Logout) that renders results minus anything already caught up.

**Tech Stack:** Vanilla JS ES modules, CustomEvent bus, localStorage, existing SeriesService/XtreamAuth/WatchHistoryService. No new dependencies. No tests in this repo — verify with `npm run build` and manual `npm run dev`. **Do not git commit** (user request).

**Spec:** `docs/superpowers/specs/2026-10-18-episode-notifications-design.md`

---

### Task 1: EpisodeNotificationsService + event constant

**Files:**
- Create: `src/services/EpisodeNotificationsService.js`
- Modify: `src/config/AppConstants.js:18-38` (EVENTS object)

- [ ] **Step 1: Add the event constant**

In `src/config/AppConstants.js`, add to the `EVENTS` object after `HOME_OPEN_ITEM`:

```js
    // Episode notifications
    EPISODES_NEW: 'episodes:new',
```

- [ ] **Step 2: Create the service**

Create `src/services/EpisodeNotificationsService.js` (follows the FavouritesService singleton pattern):

```js
const STORAGE_KEY = 'iptv_episode_notifications';

class EpisodeNotificationsService {
    constructor() {
        this._cache = null;
    }

    subscribe(series, baselineEpisodeIds) {
        const data = this._load();
        const seriesId = String(series.id);
        data.subscriptions[seriesId] = {
            seriesId,
            seriesName: series.name || 'Series',
            thumbnail: series.cover || '',
            subscribedAt: Date.now(),
            baselineEpisodeIds: baselineEpisodeIds.map(String),
        };
        this._save();
    }

    unsubscribe(seriesId) {
        const data = this._load();
        const id = String(seriesId);
        delete data.subscriptions[id];
        const before = data.results.length;
        data.results = data.results.filter(r => r.seriesId !== id);
        this._save();
        if (data.results.length !== before) this._dispatch();
    }

    isSubscribed(seriesId) {
        return !!this._load().subscriptions[String(seriesId)];
    }

    getSubscriptions() {
        return Object.values(this._load().subscriptions);
    }

    getNewEpisodes() {
        return this._load().results;
    }

    setCheckResults(list) {
        const data = this._load();
        data.results = Array.isArray(list) ? list : [];
        this._save();
        this._dispatch();
    }

    setEnabled(enabled) {
        const data = this._load();
        data.enabled = !!enabled;
        this._save();
    }

    isEnabled() {
        return this._load().enabled !== false;
    }

    clear() {
        this._cache = { enabled: true, subscriptions: {}, results: [] };
        this._save();
        this._dispatch();
    }

    _load() {
        if (this._cache) return this._cache;
        let parsed = null;
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            parsed = raw ? JSON.parse(raw) : null;
        } catch { parsed = null; }
        this._cache = (parsed && typeof parsed === 'object') ? parsed : {};
        if (this._cache.enabled == null) this._cache.enabled = true;
        if (!this._cache.subscriptions || typeof this._cache.subscriptions !== 'object') {
            this._cache.subscriptions = {};
        }
        if (!Array.isArray(this._cache.results)) this._cache.results = [];
        return this._cache;
    }

    _save() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(this._cache));
        } catch (_) { /* quota — ignore, next write retries */ }
    }

    _dispatch() {
        document.dispatchEvent(new CustomEvent('episodes:new', {
            detail: { results: this._cache.results }
        }));
    }
}

export default new EpisodeNotificationsService();
```

- [ ] **Step 3: Verify build**

Run: `npm run build`
Expected: Vite build completes with no errors.

---

### Task 2: EpisodeCheckTask + main.js wiring

**Files:**
- Create: `src/tasks/EpisodeCheckTask.js`
- Modify: `src/main.js` (import + call after splash dismiss, line ~77)

- [ ] **Step 1: Create the task**

Create `src/tasks/EpisodeCheckTask.js`:

```js
import SeriesService from '../api/SeriesService.js';
import XtreamAuth from '../api/XtreamAuth.js';
import EpisodeNotificationsService from '../services/EpisodeNotificationsService.js';

const CHECK_CONCURRENCY = 3;

function _flattenEpisodes(episodes) {
    const list = [];
    for (const seasonKey of Object.keys(episodes || {})) {
        const epList = episodes[seasonKey] || [];
        for (const ep of epList) {
            list.push({
                id: String(ep.id),
                season: seasonKey,
                episodeNum: Number(ep.episode_num || ep.sort || 0),
                title: ep.title || ep.name || '',
                containerExtension: ep.container_extension || 'mp4',
            });
        }
    }
    list.sort((a, b) => {
        const seasonDiff = Number(a.season) - Number(b.season);
        return seasonDiff !== 0 ? seasonDiff : a.episodeNum - b.episodeNum;
    });
    return list;
}

function _findNextNew(subscription, flatEpisodes) {
    const baseline = new Set(subscription.baselineEpisodeIds);
    const newEp = flatEpisodes.find(ep => !baseline.has(ep.id));
    if (!newEp) return null;
    const seasonList = flatEpisodes.filter(ep => ep.season === newEp.season);
    const episodeIdx = seasonList.indexOf(newEp);
    return {
        seriesId: subscription.seriesId,
        seriesName: subscription.seriesName,
        thumbnail: subscription.thumbnail,
        season: newEp.season,
        episodeNum: newEp.episodeNum,
        episodeIdx,
        episodeId: newEp.id,
        episodeTitle: newEp.title || 'Episode ' + newEp.episodeNum,
        containerExtension: newEp.containerExtension,
    };
}

class EpisodeCheckTask {
    static async run() {
        if (!EpisodeNotificationsService.isEnabled()) return;
        if (!XtreamAuth.isAuthenticated()) return;
        const subscriptions = EpisodeNotificationsService.getSubscriptions();
        if (!subscriptions.length) return;

        const results = [];
        let nextIdx = 0;

        const worker = async () => {
            while (nextIdx < subscriptions.length) {
                const sub = subscriptions[nextIdx++];
                try {
                    const info = await SeriesService.getInfo(sub.seriesId, true);
                    const flat = _flattenEpisodes(info?.episodes);
                    const result = _findNextNew(sub, flat);
                    if (result) results.push(result);
                } catch (_) { /* per-series failure — omitted, retried next launch */ }
            }
        };

        const workers = [];
        const count = Math.min(CHECK_CONCURRENCY, subscriptions.length);
        for (let i = 0; i < count; i++) workers.push(worker());
        await Promise.all(workers);

        results.sort((a, b) => {
            const seasonDiff = Number(a.season) - Number(b.season);
            return seasonDiff !== 0 ? seasonDiff : a.episodeIdx - b.episodeIdx;
        });
        EpisodeNotificationsService.setCheckResults(results);
    }
}

export default EpisodeCheckTask;
```

- [ ] **Step 2: Wire into main.js**

In `src/main.js`, add the import after the `ImageCache` import (line 29):

```js
import EpisodeCheckTask from './tasks/EpisodeCheckTask.js';
```

In `init()`, change the splash dismissal block (currently lines 71–77):

```js
        if (session) {
            await this._showHome(session);
        } else {
            await this._showLogin();
        }

        await this._splash.dismiss();
```

to:

```js
        if (session) {
            await this._showHome(session);
        } else {
            await this._showLogin();
        }

        await this._splash.dismiss();

        // Background new-episode check — never blocks UI
        if (session) {
            EpisodeCheckTask.run().catch(() => {});
        }
```

- [ ] **Step 3: Verify build**

Run: `npm run build`
Expected: Vite build completes with no errors.

---

### Task 3: Notify button on series details

**Files:**
- Modify: `src/pages/details/MediaDetailsPage.js`
- Modify: `src/pages/details/details.css` (append after `.details-reset` block, line ~409)

- [ ] **Step 1: Import the service**

In `MediaDetailsPage.js`, add after the `FavouritesService` import (line 26):

```js
import EpisodeNotificationsService from '../../services/EpisodeNotificationsService.js';
```

- [ ] **Step 2: Add the bell SVG constant**

After the `RESET_SVG` constant (line 32):

```js
const BELL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
```

- [ ] **Step 3: Add state fields in constructor**

In the constructor, after `this._resumeEpisodeIdx = null;` (line 58):

```js
        this._notifyBtn = null;
        this._canSubscribe = false;
```

In `destroy()`, after `this._resetBtn = null;` (line 105):

```js
        this._notifyBtn = null;
```

- [ ] **Step 4: Render the notify button**

Add a new section after the `/* ═══════════════ RESET HISTORY ═══════════════ */` methods (after `_resetHistory`, line 587):

```js
    /* ═══════════════ EPISODE NOTIFICATIONS ═══════════════ */

    _renderNotifyBtn() {
        if (this._type !== 'series') return;
        const seriesId = String(this._item.series_id || this._item.id);
        const subscribed = EpisodeNotificationsService.isSubscribed(seriesId);
        this._canSubscribe = !!WatchHistoryService.getById('series:' + seriesId);

        const btn = document.createElement('button');
        btn.id = 'details-notify';
        let cls = 'details-notify';
        if (subscribed) cls += ' details-notify--active';
        if (!this._canSubscribe) cls += ' details-notify--disabled';
        btn.className = cls;
        btn.innerHTML = BELL_SVG + '<span>' + (subscribed ? 'Following' : 'Notify me') + '</span>';
        if (!this._canSubscribe) {
            btn.title = 'Watch an episode to subscribe';
        }
        this._el.actions.appendChild(btn);
        this._notifyBtn = btn;
    }

    _toggleNotify() {
        if (this._type !== 'series' || !this._canSubscribe || !this._notifyBtn) return;
        const seriesId = String(this._item.series_id || this._item.id);

        if (EpisodeNotificationsService.isSubscribed(seriesId)) {
            EpisodeNotificationsService.unsubscribe(seriesId);
        } else {
            const episodes = this._info?.episodes || {};
            const baselineIds = [];
            for (const seasonKey of Object.keys(episodes)) {
                for (const ep of episodes[seasonKey] || []) {
                    baselineIds.push(String(ep.id));
                }
            }
            EpisodeNotificationsService.subscribe({
                id: seriesId,
                name: this._item?.name || this._info?.info?.name || 'Series',
                cover: this._item?.cover || this._info?.info?.cover || '',
            }, baselineIds);
        }

        const subscribed = EpisodeNotificationsService.isSubscribed(seriesId);
        this._notifyBtn.classList.toggle('details-notify--active', subscribed);
        const span = this._notifyBtn.querySelector('span');
        if (span) span.textContent = subscribed ? 'Following' : 'Notify me';
    }
```

- [ ] **Step 5: Call it from both series render paths**

In `_renderContinueButton()`, after `this._renderResetBtn();` (line 451):

```js
        this._renderNotifyBtn();
```

In `_renderPlayButton()`, after `this._renderFavBtn();` (line 426):

```js
        this._renderNotifyBtn();
```

(On the Play path `_canSubscribe` is false, so the button renders disabled with the "Watch an episode to subscribe" title hint — per spec.)

- [ ] **Step 6: Wire click + keyboard navigation**

In `_onActionClick` (line 493), add as the first check:

```js
        if (e.target.closest('#details-notify')) return this._toggleNotify();
```

In `_navRight` (line 678), change the maxIdx line:

```js
            const maxIdx = this._notifyBtn ? 3 : (this._resetBtn ? 2 : (this._favBtn ? 1 : 0));
```

In `_navOk` (line 699), change the region-1 branch:

```js
        } else if (this._region === 1) {
            if (this._actionIdx === 3 && this._notifyBtn) {
                this._toggleNotify();
            } else if (this._actionIdx === 2) {
                this._resetHistory();
            } else if (this._actionIdx === 1) {
                this._toggleFav();
            } else if (this._type === 'movie') {
                this._playMovie();
            } else if (this._continueBtn) {
                this._playContinue();
            } else if (this._playSeriesBtn) {
                this._playFirstEpisode();
            }
```

In `_setFocus` (line 732), add `if (this._notifyBtn) this._notifyBtn.classList.remove('focused');` after the `this._resetBtn` clear line (739), and add this case in the `switch (this._region)` block's `case 1` (after the actionIdx===2 reset branch, line 751–752):

```js
                } else if (this._actionIdx === 3 && this._notifyBtn) {
                    this._notifyBtn.classList.add('focused');
```

(The full case 1 becomes: actionIdx 3 → notify, 2 → reset, 1 → fav, else play/continue/seasons — chain the new `else if` before the existing `actionIdx === 2` check.)

- [ ] **Step 7: Add CSS**

In `src/pages/details/details.css`, append after the `.details-reset.focused` block (line 409):

```css
/* ── Notify Button (series subscriptions) ── */

.details-notify {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 18px 36px;
    font-family: inherit;
    font-size: 22px;
    font-weight: 600;
    color: #8b8ba0;
    background: #1a1a26;
    border: 3px solid rgba(255, 255, 255, 0.08);
    border-radius: 14px;
    cursor: pointer;
    align-self: flex-start;
    flex-shrink: 0;
    transition: border-color 80ms ease, color 80ms ease;
}

.details-notify svg {
    width: 22px;
    height: 22px;
    flex-shrink: 0;
}

.details-notify.focused {
    border-color: #6c5ce7;
    color: #e8e8f0;
}

.details-notify--active {
    color: #ffb84d;
    border-color: rgba(255, 184, 77, 0.35);
}

.details-notify--active svg {
    fill: rgba(255, 184, 77, 0.9);
    stroke: #ffb84d;
}

.details-notify--active.focused {
    border-color: #ffb84d;
}

.details-notify--disabled {
    opacity: 0.45;
    cursor: default;
}
```

- [ ] **Step 8: Verify build**

Run: `npm run build`
Expected: Vite build completes with no errors.

---

### Task 4: Home section markup + styles

**Files:**
- Modify: `src/pages/home/home.html` (after `#row-content` closing `</div>`, line 157, before `</div>` of `.home-content`)
- Modify: `src/pages/home/home.css` (append)
- Modify: `src/components/RecentCard/RecentCard.js:16-20` (badge type mapping)

- [ ] **Step 1: Add 'new' badge type to RecentCard**

In `RecentCard.js`, change `_typeClass`:

```js
function _typeClass(type) {
    if (type === 'live') return 'live';
    if (type === 'movie') return 'movie';
    if (type === 'new') return 'new';
    return 'series';
}
```

- [ ] **Step 2: Add the section markup**

In `home.html`, inside `.home-content` immediately after the `#row-content` closing `</div>` (line 157):

```html
            <!-- New Episodes — hidden when empty -->
            <div class="home-row" id="row-new-episodes" style="display:none">
                <div class="home-row__header">
                    <span class="home-row__title">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                            stroke-linecap="round" stroke-linejoin="round">
                            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                        </svg>
                        New Episodes
                    </span>
                </div>
                <div class="home-row__list" id="new-episodes-list"></div>
            </div>
```

- [ ] **Step 3: Add the styles**

In `home.css`, append at the end:

```css
/* ─── New Episodes Row ──────────────────────────────────────── */

#row-new-episodes .home-row__title {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 26px;
    font-weight: 600;
    color: #e8e8f0;
    letter-spacing: -0.2px;
}

#row-new-episodes .home-row__title svg {
    width: 26px;
    height: 26px;
    color: #ffb84d;
    flex-shrink: 0;
}

/* Compact cards — the 1080p layout has limited vertical space */
#row-new-episodes .recent-card {
    width: 220px;
}

#row-new-episodes .recent-card__thumb {
    height: 156px;
}

.recent-card__type-badge--new {
    background: rgba(255, 184, 77, 0.9);
}
```

- [ ] **Step 4: Verify build**

Run: `npm run build`
Expected: Vite build completes with no errors.

---

### Task 5: Home focus grid + rendering + navigation

**Files:**
- Modify: `src/pages/home/home.js`

- [ ] **Step 1: Import the service**

After the `SeriesService` import (line 11):

```js
import EpisodeNotificationsService from '../../services/EpisodeNotificationsService.js';
```

- [ ] **Step 2: Add state in constructor**

After `this._favouriteCards = [];` (line 47):

```js
        this._newEpisodeCards = [];
        this._newEpisodeItems = [];
```

- [ ] **Step 3: Cache DOM + rebuild focus grid**

In `_cacheDom()`, add before the closing `};` (after `redHint`, line 115):

```js
            newEpisodesSection: this._container.querySelector('#row-new-episodes'),
            newEpisodesList: this._container.querySelector('#new-episodes-list'),
```

Replace `_buildFocusGrid()` (lines 121–128):

```js
    _buildFocusGrid() {
        this._rows = [
            [this._els.cardLive, this._els.cardMovies, this._els.cardSeries],
            [this._els.tabRecent, this._els.tabFavourites],
            [], // Row 2: content cards (recent or favourites)
            [], // Row 3: new episodes (hidden when empty)
            [this._els.btnSettings, this._els.btnLogout],
        ];
    }
```

- [ ] **Step 4: Update mount + destroy**

In `mount()`, after `this._loadRecentItems();` (line 74):

```js
        this._renderNewEpisodes();
```

In `destroy()`, after the `fav:changed` remove (line 82):

```js
        document.removeEventListener('episodes:new', this._episodesNewHandler);
```

and after `this._recentCards = [];` (line 86):

```js
        this._newEpisodeCards = [];
```

- [ ] **Step 5: Listen for updates**

In `_bindEvents()`, after the `fav:changed` listener (line 149):

```js
        this._episodesNewHandler = () => this._renderNewEpisodes();
        document.addEventListener('episodes:new', this._episodesNewHandler);
```

- [ ] **Step 6: Scroll + Enter handling**

In `_setFocus()`, change the scroll condition (line 260):

```js
        if ((row === 2 || row === 3) && col >= 0) {
            this._scrollCard(target, col);
        }
```

In `_handleEnter()`, add before the `focused.dataset.itemId` check (line 304):

```js
        if (focused.dataset.newSeriesId) {
            this._openNewSeries(focused.dataset.newSeriesId);
            return;
        }
```

- [ ] **Step 7: Render + open methods**

Add after `_renderRecentItems()` (after line 461):

```js
    // ─── New Episodes ──────────────────────────────────────

    _hasCaughtUp(result) {
        const history = WatchHistoryService.getById('series:' + result.seriesId);
        if (!history || history.season == null) return false;
        const hSeason = Number(history.season);
        const rSeason = Number(result.season);
        if (hSeason > rSeason) return true;
        if (hSeason === rSeason && Number(history.episodeIdx) >= Number(result.episodeIdx)) return true;
        return false;
    }

    _renderNewEpisodes() {
        const section = this._els.newEpisodesSection;
        const list = this._els.newEpisodesList;
        if (!section || !list) return;

        const results = EpisodeNotificationsService.getNewEpisodes()
            .filter(r => !this._hasCaughtUp(r));

        this._newEpisodeCards.forEach(c => c.remove());
        this._newEpisodeCards = [];
        this._newEpisodeItems = results;

        if (!results.length) {
            section.style.display = 'none';
            this._rows[3] = [];
            return;
        }

        section.style.display = 'flex';
        results.forEach((r) => {
            const card = RecentCard.create({
                id: 'newseries:' + r.seriesId,
                name: r.seriesName,
                meta: 'S' + r.season + ' · E' + (r.episodeNum || '') +
                    (r.episodeTitle ? ' — ' + r.episodeTitle : ''),
                type: 'new',
                thumbnail: r.thumbnail,
            }, {
                onClick: () => this._openNewSeries(r.seriesId),
            });
            card.dataset.newSeriesId = String(r.seriesId);
            list.appendChild(card);
            this._newEpisodeCards.push(card);
        });
        this._rows[3] = this._newEpisodeCards;
    }

    _openNewSeries(seriesId) {
        const item = this._newEpisodeItems.find(
            r => String(r.seriesId) === String(seriesId)
        );
        if (!item) return;
        this._container.dispatchEvent(
            new CustomEvent(EVENTS.SHOW_DETAILS, {
                detail: {
                    item: {
                        series_id: item.seriesId,
                        id: item.seriesId,
                        name: item.seriesName,
                        cover: item.thumbnail || '',
                    },
                    type: 'series',
                },
                bubbles: true,
            })
        );
    }
```

- [ ] **Step 8: Verify build**

Run: `npm run build`
Expected: Vite build completes with no errors.

---

### Task 6: Manual end-to-end verification

**Files:** none (verification only)

- [ ] **Step 1: Dev server**

Run: `npm run dev`
Open `http://localhost:8888`.

- [ ] **Step 2: Verify scenarios**

1. Open a series you have watched (has Continue button) → "Notify me" button visible, enabled → press OK → becomes "Following" (amber).
2. Open a series with no history → "Notify me" button visible but dimmed/disabled (title hint "Watch an episode to subscribe"); pressing OK does nothing.
3. Restart the app/refresh → back on that series, bell shows "Following".
4. To simulate a new episode: DevTools console run
   `localStorage.setItem('iptv_episode_notifications', JSON.stringify({enabled:true,subscriptions:{},results:[{seriesId:'<a real series id from your list>',seriesName:'Test Show',thumbnail:'',season:'1',episodeNum:99,episodeIdx:99,episodeId:'999999',episodeTitle:'Simulated',containerExtension:'mp4'}]}))` then navigate away and back to Home → "New Episodes" row appears with the card (unless history says caught up).
5. Press OK on the card → opens that series' details page.
6. Watch the new episode (or add a watch-history entry past it) → return to Home → card gone.
7. Console: `localStorage.setItem('iptv_episode_notifications', JSON.stringify({...same, enabled:false}))`, relaunch → Network tab shows no `get_series_info` calls from the check.
8. Empty results → refresh Home → row hidden; UP/DOWN from Favourites tabs goes straight to Settings/Logout.

- [ ] **Step 3: Final build**

Run: `npm run build`
Expected: Clean production build.
