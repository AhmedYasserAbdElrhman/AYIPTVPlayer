# Subtitle Button Design

Date: 2026-09-20
Status: Approved
Author: Claude (brainstorming session)

## Summary

Add a CC (closed captions) button to the VideoPlayer that searches a third-party subtitle API (OpenSubtitles) using the content title, displays available tracks in a popup, and injects selected subtitles as HTML5 `<track>` elements.

## Motivation

- Xtream provider does not include subtitle tracks in API responses
- Third-party subtitle services (OpenSubtitles) provide searchable .srt/.vtt files
- TV users need a simple remote-navigable subtitle picker
- Matches how iptvnator handles external subtitle files

## Architecture

### Data Flow

```
User presses CC button → SubtitleService.search(title)
  → OpenSubtitles API returns [{ language, url }]
  → Popup displays results
  → User selects → SubtitleService.download(url)
  → Parses .srt → VTT format
  → Injects <track> element into <video>
  → Subtitles render via ::cue styling
```

### Components

#### 1. `src/services/SubtitleService.js` (NEW)

```js
class SubtitleService {
  static async search(title)  // Query OpenSubtitles by movie/episode title
  static async download(url)  // Fetch .srt/.vtt, convert to VTT
  static addTrack(videoEl, src, lang)  // Create <track> element, inject
  static removeTrack(videoEl, lang)   // Remove track element
}
```

- `search()` queries `https://api.opensubtitles.com/api/v1/subtitle` with title
- `download()` fetches subtitle file, parses SRT → WebVTT
- `addTrack()` creates `<track kind="subtitles" srclang="en" src="..." label="English">`
- `removeTrack()` removes the corresponding `<track>` from the video element

#### 2. `src/components/VideoPlayer/VideoPlayer.js` (MODIFY)

Add:
- `this._subtitles = []` — loaded subtitle tracks
- `this._selectedSubtitleIdx = -1` — currently active track index
- `this._subtitlePopupOpen = false` — popup visibility state
- CC button to `_cacheDom()` and `_getControlButtons()`
- Popup rendering with subtitle list
- `_onKeyDown` handling for subtitle popup navigation
- `_activateFocused()` handling for CC button

#### 3. `src/components/VideoPlayer/VideoPlayer.html` (MODIFY)

Add:
- CC button in controls row (between time display and progress)
- Subtitle popup overlay (backdrop blur, rounded corners, purple accent border)
- List items with language names and checkmarks

#### 4. `src/components/VideoPlayer/VideoPlayer.css` (MODIFY)

Add:
- `.vplayer__sub-btn` — CC button styling (56px, circular, purple glow when active)
- `.vplayer__sub-popup` — popup overlay matching ResumeAlert pattern
- `.vplayer__sub-item` — list item with focus state
- `::cue` styling for subtitle rendering
- Focus ring: `3px solid var(--accent)`

#### 5. `src/pages/player/PlayerPage.js` (MODIFY)

- Pass `title` from streamInfo to `SubtitleService.search()`
- Store subtitle list from search results
- Pass subtitles to `VideoPlayer.load()`

#### 6. `src/pages/details/MediaDetailsPage.js` (MODIFY)

- Include `title` in PLAY_REQUEST event detail (already present as `title`)

### Design System (matching existing)

- Colors: `var(--accent)` `#6c5ce7`, `var(--bg-primary)` `#0a0a0f`
- Font: `var(--font-family)` 'Segoe UI', -apple-system, sans-serif
- Border: `2px solid rgba(108, 92, 231, 0.3)` (matching ResumeAlert)
- Border radius: `var(--radius-lg)` = `16px`
- Backdrop: `rgba(10, 10, 15, 0.92)` with `backdrop-filter: blur(16px)`
- Focus: `outline: 3px solid var(--accent)` (matching existing focus system)
- Animation: `scaleIn` keyframe (existing) for popup entrance

### TV Remote Navigation

- When popup is open: UP/DOWN navigates subtitle items, LEFT/RIGHT selects/deselects, OK confirms, BACK closes
- CC button in controls row: OK opens popup, BACK closes
- Focus management: same as existing controls (border-color only, no transform)

### Subtitle Rendering

- HTML5 `<track>` element injected into `<video>`
- CSS `::cue` pseudo-element styled:
  - Color: `var(--text-primary)` (#ffffff)
  - Background: `rgba(0, 0, 0, 0.7)`
  - Font size: `var(--font-size-lg)` (20px)
  - Text-align: center
  - Font family: `var(--font-family)`

### Error Handling

- Search fails → popup shows "No subtitles found" (no error state)
- Download fails → remove track, show nothing
- Network errors are silent — no toast, just close popup

### Performance

- Subtitle search is lazy — only when button pressed
- Download uses existing fetch with timeout
- Only one track active at a time
- Track elements cleaned up on player destroy

## Files Changed

| File | Type | Description |
|---|---|---|
| `src/services/SubtitleService.js` | NEW | Subtitle search/download/inject service |
| `src/components/VideoPlayer/VideoPlayer.html` | MODIFY | CC button + popup template |
| `src/components/VideoPlayer/VideoPlayer.css` | MODIFY | CC button + popup + ::cue styles |
| `src/components/VideoPlayer/VideoPlayer.js` | MODIFY | Subtitle logic, popup state, keyboard |
| `src/pages/player/PlayerPage.js` | MODIFY | Thread title, pass subtitles |
| `src/pages/details/MediaDetailsPage.js` | MODIFY | Ensure title in PLAY_REQUEST |
| `src/styles/global.css` | MODIFY | Add ::cue styling |
| `src/main.js` | MODIFY | Import SubtitleService CSS |

## Success Criteria

1. CC button appears only when subtitle search returns results
2. Popup shows subtitle languages with focus indication
3. Selecting a subtitle shows text on screen via `<track>`
4. Subtitles render with readable styling matching the theme
5. Remote navigation works (OK/LEFT/RIGHT/BACK)
6. No subtitle shown when no tracks available
7. Performance: search + download completes within 2 seconds
