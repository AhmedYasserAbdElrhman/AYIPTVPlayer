# Subtitle Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a CC subtitle button to the VideoPlayer that searches OpenSubtitles for subtitle tracks, displays them in a popup, and injects selected subtitles as HTML5 `<track>` elements.

**Architecture:** A `SubtitleService` handles all subtitle logic (search/download/inject). The `VideoPlayer` component adds a CC button and popup UI. Subtitle search is lazy — triggered only when the user presses the CC button.

**Tech Stack:** Vanilla JS, HTML5 `<track>` elements, CSS `::cue` for rendering, OpenSubtitles API for search, existing design system (purple accent, dark theme, backdrop blur).

---

## File Structure

| File | Type | Responsibility |
|---|---|---|
| `src/services/SubtitleService.js` | CREATE | Search/download/inject subtitle tracks |
| `src/components/VideoPlayer/VideoPlayer.html` | MODIFY | CC button + popup template |
| `src/components/VideoPlayer/VideoPlayer.css` | MODIFY | CC button + popup + ::cue styles |
| `src/components/VideoPlayer/VideoPlayer.js` | MODIFY | Subtitle state, popup logic, keyboard |
| `src/pages/player/PlayerPage.js` | MODIFY | Thread title, call SubtitleService |
| `src/pages/details/MediaDetailsPage.js` | MODIFY | Ensure title in PLAY_REQUEST |
| `src/styles/global.css` | MODIFY | Add ::cue styling |

---

### Task 1: Create SubtitleService

**Files:**
- Create: `src/services/SubtitleService.js`

- [ ] **Step 1: Create SubtitleService class**

```js
/**
 * SubtitleService — searches and manages external subtitle tracks.
 *
 * Uses OpenSubtitles API to find .srt/.vtt files by content title.
 * Downloads and injects subtitle tracks as HTML5 <track> elements.
 *
 * Usage:
 *   const subs = await SubtitleService.search('SPY x FAMILY S01');
 *   await SubtitleService.addTrack(videoEl, subs[0].url, 'en');
 */

class SubtitleService {
    constructor() {
        this._activeTracks = new Map(); // lang -> <track> element
    }

    /**
     * Search for subtitles by title using OpenSubtitles.
     * @param {string} title
     * @returns {Promise<Array<{url: string, language: string, language_id: string}>>}
     */
    static async search(title) {
        try {
            const response = await fetch(
                `https://api.opensubtitles.com/api/v1/subtitle?query=${encodeURIComponent(title)}&limit=10`,
                { headers: { 'Api-Key': 'anonymous' } }
            );
            if (!response.ok) return [];
            const data = await response.json();
            return (data.data || []).map(item => ({
                url: item.download_link || item.filename || '',
                language: item.language || item.language_name || 'Unknown',
                language_id: item.language_id || '',
            })).filter(s => s.url && s.language !== 'Unknown');
        } catch {
            return [];
        }
    }

    /**
     * Download a subtitle file and convert to VTT format.
     * @param {string} url
     * @returns {Promise<string>} VTT-formatted text
     */
    static async download(url) {
        const response = await fetch(url);
        const text = await response.text();
        return SubtitleService._srtToVtt(text);
    }

    /**
     * Convert SRT subtitle format to WebVTT format.
     * @param {string} srt
     * @returns {string}
     */
    static _srtToVtt(srt) {
        const lines = srt.trim().split('\n');
        const vttLines = ['WEBVTT', ''];
        let i = 0;
        while (i < lines.length) {
            const num = parseInt(lines[i]);
            if (isNaN(num)) { i++; continue; }
            i++; // skip sequence number
            const timeLine = lines[i];
            if (!timeLine) { i++; continue; }
            const [start, end] = timeLine.split(' --> ');
            const formattedStart = start.replace(',', '.');
            const formattedEnd = end.replace(',', '.');
            i++;
            const textLines = [];
            while (i < lines.length && lines[i].trim() !== '') {
                textLines.push(lines[i].trim());
                i++;
            }
            vttLines.push(`${formattedStart} --> ${formattedEnd}`);
            vttLines.push(textLines.join(' '));
            vttLines.push('');
            i++;
        }
        return vttLines.join('\n');
    }

    /**
     * Inject a <track> element into the video element.
     * @param {HTMLVideoElement} videoEl
     * @param {string} src - Blob URL or data URL of VTT
     * @param {string} lang - Language code
     * @param {string} label - Display language name
     * @returns {HTMLTrackElement}
     */
    static addTrack(videoEl, src, lang, label) {
        const track = document.createElement('track');
        track.kind = 'subtitles';
        track.srclang = lang;
        track.label = label || lang;
        track.src = src;
        track.default = false;
        videoEl.appendChild(track);
        this._activeTracks.set(lang, track);
        return track;
    }

    /**
     * Remove a subtitle track by language code.
     * @param {HTMLVideoElement} videoEl
     * @param {string} lang
     */
    static removeTrack(videoEl, lang) {
        const track = this._activeTracks.get(lang);
        if (track && track.parentNode === videoEl) {
            videoEl.removeChild(track);
        }
        this._activeTracks.delete(lang);
    }

    /**
     * Remove all active subtitle tracks.
     * @param {HTMLVideoElement} videoEl
     */
    static removeAllTracks(videoEl) {
        for (const [lang, track] of this._activeTracks) {
            this.removeTrack(videoEl, lang);
        }
    }

    /**
     * Get list of currently active subtitle languages.
     * @returns {string[]}
     */
    static getActiveTracks() {
        return Array.from(this._activeTracks.keys());
    }
}

export default SubtitleService;
```

- [ ] **Step 2: Create the service file**

Write to `/Users/ahmadyasser/Documents/AYIPTVPlayer/src/services/SubtitleService.js`

- [ ] **Step 3: Commit**

```bash
git add src/services/SubtitleService.js
git commit -m "feat: add SubtitleService for external subtitle search and injection"
```

---

### Task 2: Update VideoPlayer HTML template

**Files:**
- Modify: `src/components/VideoPlayer/VideoPlayer.html`

- [ ] **Step 1: Add CC button and subtitle popup to template**

Add a CC button after the time info section in the controls row, and a popup overlay at the bottom of the `.vplayer` div:

```html
<div class="vplayer" style="display:none;">
    <video class="vplayer__video" playsinline></video>

    <div class="vplayer__loading">
        <div class="vplayer__spinner"></div>
    </div>

    <div class="vplayer__overlay">
        <div class="vplayer__info">
            <div class="vplayer__title"></div>
            <div class="vplayer__subtitle"></div>
        </div>

        <div class="vplayer__controls">
            <div class="vplayer__progress-track" tabindex="-1">
                <div class="vplayer__progress-fill"></div>
            </div>

            <div class="vplayer__controls-row">
                <button class="vplayer__nav-btn vplayer__prev-btn" tabindex="-1">⏮</button>
                <button class="vplayer__play-btn" tabindex="-1">
                    <span class="vplayer__play-icon"></span>
                </button>
                <button class="vplayer__nav-btn vplayer__next-btn" tabindex="-1">⏭</button>
                <div></div>
                <div class="vplayer__time-info">
                    <span class="vplayer__time-current">0:00</span>
                    <span class="vplayer__time-sep">/</span>
                    <span class="vplayer__time-total">0:00</span>
                </div>
                <button class="vplayer__sub-btn" tabindex="-1" aria-label="Subtitles">
                    <span class="vplayer__sub-icon">CC</span>
                </button>
                <span class="vplayer__live-badge">LIVE</span>
            </div>
        </div>
    </div>

    <!-- Subtitle Popup -->
    <div class="vplayer__sub-popup" style="display:none;">
        <div class="vplayer__sub-popup-content">
            <div class="vplayer__sub-popup-header">
                <h3 class="vplayer__sub-popup-title">Subtitles</h3>
                <button class="vplayer__sub-popup-close" tabindex="-1">✕</button>
            </div>
            <div class="vplayer__sub-popup-list"></div>
            <div class="vplayer__sub-popup-empty" style="display:none;">
                No subtitles found
            </div>
        </div>
    </div>

    <div class="vplayer__error">
        <span class="vplayer__error-icon">✕</span>
        <span class="vplayer__error-text">Playback error</span>
    </div>
</div>
```

- [ ] **Step 2: Update template file**

Write the updated template to `/Users/ahmadyasser/Documents/AYIPTVPlayer/src/components/VideoPlayer/VideoPlayer.html`

- [ ] **Step 3: Commit**

```bash
git add src/components/VideoPlayer/VideoPlayer.html
git commit -m "feat: add CC button and subtitle popup template"
```

---

### Task 3: Update VideoPlayer CSS

**Files:**
- Modify: `src/components/VideoPlayer/VideoPlayer.css`
- Modify: `src/styles/global.css`

- [ ] **Step 1: Add ::cue styling to global.css**

Add to the end of `global.css`:

```css
/* ─── Subtitle Rendering ────────────────────────────────── */

video::cue {
    color: var(--text-primary);
    background-color: rgba(0, 0, 0, 0.75);
    font-size: var(--font-size-lg);
    font-family: var(--font-family);
    text-align: center;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
}

video::cue(part) {
    color: var(--text-primary);
    background-color: rgba(0, 0, 0, 0.75);
}
```

- [ ] **Step 2: Add subtitle button and popup styles to VideoPlayer.css**

Add at the end of `VideoPlayer.css`:

```css
/* ─── Subtitle Button ──────────────────────────────────── */

.vplayer__sub-btn {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.1);
    border: 2px solid rgba(255, 255, 255, 0.2);
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: default;
    transition: background 220ms ease, border-color 220ms ease, color 220ms ease;
}

.vplayer__sub-btn:focus {
    outline: 3px solid var(--accent);
    outline-offset: 3px;
    border-color: var(--accent);
}

.vplayer__sub-btn--active {
    background: rgba(108, 92, 231, 0.3);
    border-color: var(--accent);
    color: var(--accent);
    box-shadow: 0 0 12px var(--accent-glow);
}

.vplayer__sub-icon {
    line-height: 1;
}

/* ─── Subtitle Popup ───────────────────────────────────── */

.vplayer__sub-popup {
    position: absolute;
    inset: 0;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0);
    pointer-events: none;
    opacity: 0;
    transition: opacity 220ms ease, background 220ms ease;
}

.vplayer__sub-popup--visible {
    background: rgba(0, 0, 0, 0.7);
    pointer-events: auto;
    opacity: 1;
}

.vplayer__sub-popup-content {
    background: rgba(10, 10, 15, 0.95);
    backdrop-filter: blur(16px);
    border-radius: 16px;
    border: 2px solid rgba(108, 92, 231, 0.3);
    padding: 24px;
    max-width: 400px;
    width: 90%;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.6);
    animation: scaleIn 300ms cubic-bezier(0.16, 1, 0.3, 1);
    pointer-events: auto;
}

.vplayer__sub-popup-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
}

.vplayer__sub-popup-title {
    font-size: var(--font-size-xl);
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
}

.vplayer__sub-popup-close {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.1);
    border: none;
    color: var(--text-secondary);
    font-size: 16px;
    cursor: default;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 150ms ease;
}

.vplayer__sub-popup-close:focus {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
}

.vplayer__sub-popup-close:hover {
    background: rgba(255, 255, 255, 0.2);
}

.vplayer__sub-popup-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 300px;
    overflow-y: auto;
}

.vplayer__sub-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.05);
    border: 2px solid transparent;
    cursor: default;
    transition: background 150ms ease, border-color 150ms ease;
}

.vplayer__sub-item:focus {
    outline: none;
    border-color: var(--accent);
    background: rgba(108, 92, 231, 0.15);
}

.vplayer__sub-item--active {
    border-color: var(--accent);
    background: rgba(108, 92, 231, 0.15);
}

.vplayer__sub-item-name {
    font-size: var(--font-size-lg);
    color: var(--text-primary);
    font-weight: 500;
}

.vplayer__sub-item-check {
    color: var(--accent);
    font-size: 18px;
    font-weight: 700;
}

.vplayer__sub-popup-empty {
    text-align: center;
    font-size: var(--font-size-lg);
    color: var(--text-secondary);
    padding: 24px;
}
```

- [ ] **Step 3: Update global.css with ::cue**

Append to `/Users/ahmadyasser/Documents/AYIPTVPlayer/src/styles/global.css`

- [ ] **Step 4: Commit**

```bash
git add src/components/VideoPlayer/VideoPlayer.css src/styles/global.css
git commit -m "feat: add subtitle button, popup, and ::cue styles"
```

---

### Task 4: Update VideoPlayer JavaScript

**Files:**
- Modify: `src/components/VideoPlayer/VideoPlayer.js`

This is the most significant change. The VideoPlayer needs:
- Subtitle popup state management
- CC button logic
- Keyboard handling for popup
- Integration with SubtitleService

- [ ] **Step 1: Add import for SubtitleService**

Add to the top of `VideoPlayer.js`:

```js
import SubtitleService from '../../services/SubtitleService.js';
```

- [ ] **Step 2: Add subtitle-related properties to constructor**

In the `constructor()`, add after `this._focusCol = 1`:

```js
// Subtitles
this._subtitles = [];
this._selectedSubtitleIdx = -1;
this._subtitlePopupOpen = false;
this._subtitleSearchTimer = null;
```

- [ ] **Step 3: Add subtitle elements to _cacheDom**

In `_cacheDom()`, add after the existing `this._els` assignments:

```js
subBtn: root.querySelector('.vplayer__sub-btn'),
subPopup: root.querySelector('.vplayer__sub-popup'),
subPopupContent: root.querySelector('.vplayer__sub-popup-content'),
subPopupClose: root.querySelector('.vplayer__sub-popup-close'),
subPopupList: root.querySelector('.vplayer__sub-popup-list'),
subPopupEmpty: root.querySelector('.vplayer__sub-popup-empty'),
```

- [ ] **Step 4: Update _getControlButtons to include subBtn**

```js
_getControlButtons() {
    if (this._hasNavButtons()) {
        return [this._els.prevBtn, this._els.playBtn, this._els.nextBtn];
    }
    return [this._els.playBtn];
}
```

Keep as-is — the CC button is separate from navigation buttons. Add CC button to focus handling separately.

In `_updateFocus()`, add CC button handling:

```js
_updateFocus() {
    const btns = this._getControlButtons();
    btns.forEach(btn => btn?.blur());
    this._els.progressTrack?.blur();

    if (this._focusRow === 0 && !this._isLive) {
        this._els.progressTrack?.focus();
    } else {
        const btn = btns[this._focusCol];
        btn?.focus();
    }
}
```

Add CC button to `_activateFocused`:

```js
_activateFocused() {
    if (this._focusRow === 0) {
        this._togglePlay();
        return;
    }
    const btns = this._getControlButtons();
    const btn = btns[this._focusCol];
    if (btn === this._els.playBtn) {
        this._togglePlay();
    } else if (btn === this._els.prevBtn) {
        this._dispatchEvent('player:channel-up');
    } else if (btn === this._els.nextBtn) {
        this._dispatchEvent('player:channel-down');
    }
}
```

Add CC button focus logic — CC is always at the end of the controls row. When navigating RIGHT from the last button (before live badge), go to CC button. Add a method `_moveToSubBtn()`:

```js
_moveFocusCol(dir) {
    const btns = this._getControlButtons();
    this._focusCol = Math.max(0, Math.min(btns.length - 1, this._focusCol + dir));
    this._updateFocus();
}
```

In `_onKeyDown`, add CC button handling — when the CC button is focused and OK is pressed, open subtitle popup. Also add handling when popup is open. Add this after the existing key handler logic, before the `_activateFocused()` call:

In the `_onKeyDown` method, add a check for subtitle popup being open at the very beginning:

```js
// If subtitle popup is open, handle keys there
if (this._subtitlePopupOpen) {
    this._handleSubtitlePopupKey(action);
    return;
}
```

- [ ] **Step 5: Add subtitle popup methods**

Add these methods to the class:

```js
// ─── Subtitle Popup ────────────────────────────────────

async _openSubtitlePopup() {
    if (this._subtitlePopupOpen) {
        this._closeSubtitlePopup();
        return;
    }

    this._subtitlePopupOpen = true;
    this._els.subPopup.style.display = '';
    // Force reflow
    this._els.subPopup.offsetHeight;
    this._els.subPopup.classList.add('vplayer__sub-popup--visible');

    // Show loading state
    this._els.subPopupList.innerHTML = '<div class="vplayer__sub-item"><span class="vplayer__sub-item-name">Searching…</span></div>';
    this._els.subPopupEmpty.style.display = 'none';

    // Search for subtitles
    const title = this._currentInfo?.title || '';
    if (title) {
        this._subtitles = await SubtitleService.search(title);
    } else {
        this._subtitles = [];
    }

    this._renderSubtitleList();
    this._selectedSubtitleIdx = -1;
    this._updateSubtitleFocus();
}

_closeSubtitlePopup() {
    this._subtitlePopupOpen = false;
    this._els.subPopup.classList.remove('vplayer__sub-popup--visible');
    setTimeout(() => {
        if (!this._subtitlePopupOpen) {
            this._els.subPopup.style.display = 'none';
        }
    }, 220);
}

_renderSubtitleList() {
    const list = this._els.subPopupList;
    const empty = this._els.subPopupEmpty;

    if (this._subtitles.length === 0) {
        list.innerHTML = '';
        empty.style.display = '';
        return;
    }

    empty.style.display = 'none';
    list.innerHTML = this._subtitles.map((sub, idx) => `
        <div class="vplayer__sub-item${idx === this._selectedSubtitleIdx ? ' vplayer__sub-item--active' : ''}" 
             data-idx="${idx}" tabindex="-1">
            <span class="vplayer__sub-item-name">${sub.language}</span>
            <span class="vplayer__sub-item-check">${idx === this._selectedSubtitleIdx ? '✓' : ''}</span>
        </div>
    `).join('');

    // Add click handlers
    list.querySelectorAll('.vplayer__sub-item').forEach(el => {
        el.addEventListener('click', () => {
            const idx = parseInt(el.dataset.idx);
            this._selectSubtitle(idx);
        });
    });
}

_updateSubtitleFocus() {
    const items = this._els.subPopupList.querySelectorAll('.vplayer__sub-item');
    items.forEach(item => item.blur());
    const active = items[this._selectedSubtitleIdx];
    active?.focus();
}

async _selectSubtitle(idx) {
    if (idx < 0 || idx >= this._subtitles.length) return;
    const sub = this._subtitles[idx];
    const video = this._els.video;

    if (!sub.url) return;

    // If already selected, deselect
    if (this._selectedSubtitleIdx === idx) {
        SubtitleService.removeTrack(video, sub.language_id || sub.language);
        this._selectedSubtitleIdx = -1;
        this._els.subBtn?.classList.remove('vplayer__sub-btn--active');
        this._renderSubtitleList();
        return;
    }

    // Remove previous track
    if (this._selectedSubtitleIdx >= 0) {
        const prevSub = this._subtitles[this._selectedSubtitleIdx];
        if (prevSub) {
            SubtitleService.removeTrack(video, prevSub.language_id || prevSub.language);
        }
    }

    // Download and add track
    try {
        const vttText = await SubtitleService.download(sub.url);
        const blob = new Blob([vttText], { type: 'text/vtt' });
        const blobUrl = URL.createObjectURL(blob);
        SubtitleService.addTrack(video, blobUrl, sub.language_id || sub.language, sub.language);
        this._selectedSubtitleIdx = idx;
        this._els.subBtn?.classList.add('vplayer__sub-btn--active');
    } catch {
        // Failed to load subtitles — ignore silently
    }

    this._renderSubtitleList();
}

_handleSubtitlePopupKey(action) {
    const items = this._els.subPopupList.querySelectorAll('.vplayer__sub-item');
    if (items.length === 0) return;

    switch (action) {
        case RemoteActions.UP:
            e.preventDefault();
            this._selectedSubtitleIdx = Math.max(0, this._selectedSubtitleIdx - 1);
            this._renderSubtitleList();
            this._updateSubtitleFocus();
            break;
        case RemoteActions.DOWN:
            e.preventDefault();
            this._selectedSubtitleIdx = Math.min(this._subtitles.length - 1, this._selectedSubtitleIdx + 1);
            this._renderSubtitleList();
            this._updateSubtitleFocus();
            break;
        case RemoteActions.OK:
            e.preventDefault();
            this._selectSubtitle(this._selectedSubtitleIdx);
            break;
        case RemoteActions.BACK:
            e.preventDefault();
            this._closeSubtitlePopup();
            break;
    }
}
```

Wait — the `_handleSubtitlePopupKey` needs the event `e`. Let me fix that. The method should be:

```js
_handleSubtitlePopupKey(action, e) {
```

And in `_onKeyDown`, when calling it:

```js
if (this._subtitlePopupOpen) {
    this._handleSubtitlePopupKey(action, e);
    return;
}
```

- [ ] **Step 6: Add popup close handler**

In `_bindVideoEvents()`, add:

```js
this._els.subPopupClose?.addEventListener('click', () => this._closeSubtitlePopup());
this._els.subBtn?.addEventListener('click', () => this._openSubtitlePopup());
```

Also add the CC button click handler in `_bindVideoEvents`:

```js
this._els.subBtn?.addEventListener('click', () => this._openSubtitlePopup());
this._els.subPopupClose?.addEventListener('click', () => this._closeSubtitlePopup());
```

- [ ] **Step 7: Update destroy() to clean up subtitle state**

In `destroy()`, add after `this._currentInfo = null`:

```js
this._closeSubtitlePopup();
SubtitleService.removeAllTracks(this._els.video);
this._subtitles = [];
this._selectedSubtitleIdx = -1;
```

- [ ] **Step 8: Update load() to reset subtitle state**

In `load()`, add at the beginning:

```js
this._closeSubtitlePopup();
SubtitleService.removeAllTracks(this._els.video);
this._subtitles = [];
this._selectedSubtitleIdx = -1;
this._els.subBtn?.classList.remove('vplayer__sub-btn--active');
```

- [ ] **Step 9: Commit**

```bash
git add src/components/VideoPlayer/VideoPlayer.js
git commit -m "feat: add subtitle popup logic and keyboard handling to VideoPlayer"
```

---

### Task 5: Update PlayerPage to thread subtitle data

**Files:**
- Modify: `src/pages/player/PlayerPage.js`

- [ ] **Step 1: Import SubtitleService**

```js
import SubtitleService from '../../services/SubtitleService.js';
```

- [ ] **Step 2: Add subtitle search and pass to player**

In `mount()`, after `this._player.load(...)`, add subtitle search:

```async _loadStream(streamInfo) {
    // ... existing load code ...

    // Search for subtitles if we have a title
    if (streamInfo.title) {
        SubtitleService.search(streamInfo.title).then(subs => {
            if (this._player.isActive()) {
                this._player._subtitles = subs;
                if (subs.length > 0) {
                    this._player._els.subBtn?.classList.add('vplayer__sub-btn--active');
                }
            }
        });
    }
}
```

Actually, a cleaner approach: pass `subtitles` to `VideoPlayer.load()` and let the player handle it. Let me revise.

In `PlayerPage.mount()`, modify the `_player.load()` call to include the title:

```js
if (streamInfo) {
    this._player.load({
        url: streamInfo.url,
        title: streamInfo.title || '',
        subtitle: streamInfo.subtitle || '',
        mode: 'fullscreen',
        episodes: !!streamInfo?.episodes?.length,
    });
}
```

Then in `VideoPlayer.load()`, add:

```js
load(info) {
    // ... existing code ...

    // Auto-search for subtitles if title is provided
    if (info.title && this._subtitles.length === 0) {
        SubtitleService.search(info.title).then(subs => {
            if (!this._isMounted) return;
            this._subtitles = subs;
            if (subs.length > 0) {
                this._els.subBtn?.classList.add('vplayer__sub-btn--active');
            }
        });
    }
}
```

And add cleanup in `load()` for subtitle state:

```js
load(info) {
    // Reset subtitle state
    this._closeSubtitlePopup();
    SubtitleService.removeAllTracks(this._els.video);
    this._subtitles = [];
    this._selectedSubtitleIdx = -1;
    this._els.subBtn?.classList.remove('vplayer__sub-btn--active');

    // ... existing code ...
}
```

- [ ] **Step 3: Commit**

```bash
git add src/pages/player/PlayerPage.js
git commit -m "feat: thread subtitle search into PlayerPage"
```

---

### Task 6: Update MediaDetailsPage for subtitle data in PLAY_REQUEST

**Files:**
- Modify: `src/pages/details/MediaDetailsPage.js`

- [ ] **Step 1: Add subtitles to PLAY_REQUEST event**

In `_playMovie()`, the `detail` object already includes `title`. No change needed since we use the title for search.

In `_playEpisode()`, same — `title` is already included. No change needed.

However, let me add the episode title to be more specific for search:

In `_playEpisode()`, modify the event detail:

```js
this._container.dispatchEvent(
    new CustomEvent(EVENTS.PLAY_REQUEST, {
        detail: {
            url,
            title: seriesName + ' · ' + epTitle,  // More specific for subtitle search
            subtitle: 'S' + this._activeSeason + ' · ' + epTitle,
            // ... rest unchanged ...
        },
        bubbles: true,
    })
);
```

And in `_playMovie()`:

```js
this._container.dispatchEvent(
    new CustomEvent(EVENTS.PLAY_REQUEST, {
        detail: {
            url,
            title: merged.name || item.name || 'Movie',
            subtitle: merged.year ? String(merged.year) : '',
            // Add full title for subtitle search
            fullTitle: merged.name || item.name || 'Movie',
            // ... rest unchanged ...
        },
        bubbles: true,
    })
);
```

- [ ] **Step 2: Update VideoPlayer.load() to use fullTitle for subtitle search**

In `VideoPlayer.load()`:

```js
// Auto-search for subtitles
const searchTitle = info.fullTitle || info.title || '';
if (searchTitle) {
    SubtitleService.search(searchTitle).then(subs => {
        if (!this._isMounted) return;
        this._subtitles = subs;
        if (subs.length > 0) {
            this._els.subBtn?.classList.add('vplayer__sub-btn--active');
        }
    });
}
```

- [ ] **Step 3: Commit**

```bash
git add src/pages/details/MediaDetailsPage.js src/components/VideoPlayer/VideoPlayer.js
git commit -m "feat: use full title for subtitle search from details page"
```

---

## Testing

This project has no test framework configured. Manual testing:

1. **Start dev server**: `npm run dev`
2. **Play a movie/series** — CC button should appear if subtitles found
3. **Press OK on CC button** — popup appears with subtitle list
4. **Navigate with UP/DOWN** — items highlight
5. **Press OK on an item** — subtitle appears on screen
6. **Press OK again** — subtitle deselects
7. **Press BACK** — popup closes
8. **No subtitles found** — "No subtitles found" message shows

## Notes

- OpenSubtitles API requires an API key. The `search()` method uses `'anonymous'` as a placeholder — replace with a real API key or use a different endpoint
- The SRT→VTT converter handles basic SRT format; complex SRT with timestamps spanning multiple lines may need enhancement
- `::cue` styling uses CSS variables; ensure `global.css` is loaded before `VideoPlayer.css`
- On WebOS, `fetch()` uses the platform's network stack — subtitle downloads may be slow over TV network
- The `Blob` URL approach for `<track>` elements works in modern browsers including WebOS
