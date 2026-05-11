# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Start dev server at localhost:8888
npm run build        # Clean + Vite build + copy WebOS assets to dist/
npm run package      # build + ares-package → output/com.ay.iptv_1.0.0_all.ipk
npm run deploy       # package + install on TV (device: "lgtv") + launch
npm run redeploy     # close app + deploy (use when app is already running)
npm run inspect      # Open WebOS Inspector for the running app
```

There are no tests. No linter is configured.

## Architecture

**Vanilla JS SPA** — no framework, no TypeScript. ES modules in dev, single IIFE bundle (`dist/app.js` + `dist/app.css`) for production. WebOS does not support `type="module"` — the `webosHtmlFix` Vite plugin strips that attribute at build time.

### Entry & Routing

`src/main.js` contains the `App` class which is the top-level router. Navigation is purely event-driven: pages dispatch `CustomEvent`s on `#app`, `App` listens and destroys the current page then mounts the next. There is no URL router — WebOS back button state is tracked via the History API in `src/utils/WebOSBackHandler.js`. Each page class exposes `static PAGE_ID` so App can compare against `history.state.page`.

**Page lifecycle:** `new PageClass()` → `await page.mount(container, args)` → `page.destroy()`. `_destroyCurrent()` in App calls `destroy()` then flushes `ImageCache`.

### Event Bus

All cross-page communication uses `CustomEvent` dispatched on `#app`. Event names are defined in `src/config/AppConstants.js` (e.g. `EVENTS.SHOW_DETAILS`, `EVENTS.PLAY_REQUEST`, `EVENTS.WEBOS_BACK`). No third-party event emitter.

### Templates

HTML templates live alongside their JS files (`src/pages/*/`, `src/components/*/`). The `inlineTemplates` Vite plugin scans these directories at build time and exports all `.html` files as a virtual module (`virtual:templates`). `TemplateEngine` (`src/utils/templateEngine.js`) registers them at startup; in dev it falls back to HTTP fetch from the Vite dev server.

### Input Handling

`src/input/RemoteKeyMapper.js` maps `KeyboardEvent` → `RemoteActions` constants. WebOS firmwares send `e.key === "Unidentified"`, so the mapper falls back to `e.keyCode`. All pages listen on `keydown` and call `mapRemoteEvent(e)`. Focus management is purely DOM-based — `border-color` changes only, never `transform: scale` (too expensive on TV hardware).

### API Layer

- `XtreamClient` — low-level HTTP client with timeout + retry, uses `AbortController`
- `Router` / `Endpoint` (`src/api/router.js`) — URL construction from stored server settings
- `XtreamAuth` — singleton, stores session in memory; credentials/server config persisted in `localStorage` via `Settings`
- Services (`LiveService`, `VodService`, `SeriesService`, `EpgService`) — each has its own `Cache` instance (5-min TTL by default) to avoid redundant API calls

### Persistence

- `src/config/settings.js` — reactive, `localStorage`-backed; server URL, credentials, API config
- `src/services/WatchHistoryService.js` — recent watch history
- `src/services/PlaybackProgressService.js` — resume position for VOD/episodes
- `src/services/FavouritesService.js` — favourites list, max 100 entries; dispatches `fav:changed` event

### Performance Constraints (WebOS)

- No `transform: scale` for focus — use `border-color` only
- `scrollIntoView` must use `behavior: 'instant'` (smooth causes frame drops)
- `ImageCache` (`src/utils/ImageCache.js`) is LRU with max 4 concurrent loads; cleared on page destroy
- `Cache` (`src/utils/cache.js`) — in-memory TTL cache used by all API services

### WebOS Deployment

Requires the WebOS CLI tools (`ares-*`) installed and a device registered as `lgtv`. The app is packaged as `.ipk` (`output/com.ay.iptv_1.0.0_all.ipk`). App ID: `com.ay.iptv`.
