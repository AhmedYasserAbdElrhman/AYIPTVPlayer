# Part 19a · Details artwork

## Handoff

`createDetailsArtwork({ style, type, mode, poster, bg, current })` exports one artwork owner for an admitted Details view. The Details controller supplies `#details-poster`, `#details-bg`, its resolved style and artwork preference, and a live admission predicate for the matching account, source, view and family access. Call `show(item, data)` with the admitted listing item and again with its existing `getInfo` response. Omitted metadata uses the listing artwork. An identical artwork selection preserves its current image subscription. Call `destroy()` on teardown or access loss, before removing the view nodes.

- Sidebar and Quick Browse use `.details-poster-image` in `#details-poster`. The local film graphic is `.details-poster__placeholder > .details-poster-placeholder` and stays visible through a failed transfer or decode.
- Cinematic uses `.details-backdrop-image` in `#details-bg`. Keep the local CSS gradient and place the backdrop below the overlay that protects heading contrast. Show the poster slot only with `.details-poster--cover-fallback`, which the owner sets after a fallback cover decodes. Missing or unusable artwork leaves the CSS gradient visible.
- In Cinematic, `still(episode, button)` inserts an optional `.details-episode-still` before the row label. Pass the current episode before attaching its button synchronously. The returned disposer removes the still and cancels its subscription. Call it when a row is recycled, hidden or removed. Modes that block artwork, locked or hidden records, missing fields and invalid URLs yield a no-op disposer.
- All artwork images have empty alternative text and use `[hidden]` until decode succeeds. The Details stylesheet must keep those pending images out of layout, including under the existing poster image rule.

Artwork takes only absolute HTTP(S) image URLs with no embedded credentials and uses the shared four-transfer queue. The owner reads provider metadata passed to the view and keeps artwork URLs in memory for its current selection. The controller still owns metadata requests and admission. A detached or unauthorized image cannot receive a queued blob or become visible on a late decode.

## Verification and rollout

`node --test tests/DetailsArtwork.test.js tests/ImageCache.test.js tests/MediaDetails.test.js` covers all styles, artwork modes, invalid URLs, provider flags, decode and transfer failures, row recycling, superseded hero work, revocation and teardown. The export contract failed against the baseline and the nested hidden-episode case failed before its privacy check was added.

The tests use a synthetic DOM, synthetic image responses, and the real image cache. The controller and stylesheet handoff needs verification in the integrated browser build. Provider artwork also depends on fetch access, including CORS. CORS failures use the same fallback as unavailable artwork. Roll back the module, tests and handoff together with its consuming controller and stylesheet change. There is no stored data migration.
