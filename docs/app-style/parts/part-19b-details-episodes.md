# Part 19b · Episode window

Episode browsing uses a virtual vertical list in Sidebar, a virtual grid in Quick Browse and one horizontal strip in Cinematic. Sidebar has one column. Quick Browse has four columns at 100% text and three at 115% and 130%. Cinematic mounts up to five, four or three cards at those sizes. Sidebar rows are 110 px and Quick Browse rows are 118 px at 100%, including the gap. Row heights scale with text size.

`src/pages/details/EpisodeWindow.js` exports `createEpisodeWindow({ style, metrics, container, items, renderItem, scrollTop, onWheel })` for the Details controller. It mounts into the active season container and returns `{ columns, focusTarget, destroy }`. `focusTarget(index)` brings a season index into view synchronously and returns its button. Empty seasons and invalid indices yield no target, including after destroy. Missing metrics fall back to 100% and a missing style uses one vertical column. Vertical windows support a restored scroll offset. Cinematic windows restore the visible strip through the focused season index. The controller owns season selection, focus, rendering, authorization and activation. An optional `disposeArtwork` callback on a rendered button runs when the window recycles or destroys that button.

Pointer wheel input accumulates trackpad movement and updates the viewport or selected strip index in the event handler. A vertical move retains the selected column where possible and clamps to the actual last row. A horizontal Cinematic wheel respects document direction. `onWheel(index)` lets the controller move focus synchronously without initiating playback.

The focused checks in `tests/EpisodeWindow.test.js` cover long seasons, scaled geometry, partial rows, synchronous index resolution, rapid wheel input, RTL wheel direction, restored offsets and cleanup. Browser layout, device input and artwork admission require verification with the Details controller and styles wired to the window.

Roll back the window and its Details integration together. The window keeps no persistent state and adds no provider requests. The coordinator owns controller wiring, candidate verification and integration.
