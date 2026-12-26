# Part 06d — Legacy favourites and Home artwork

## Status and provenance

Integrated locally on 2026-12-26. Codex coordinated the migration and test authors, reviewed the changes and verified the result. The separate audit did not complete. The fix branch `codex/fix-legacy-favourites-artwork` started at [06c](part-06c-legacy-login.md) (`b8f9a03`). Both commits reached `codex/settings-integration` by fast-forward.

| Commit | Symptom | Change |
| --- | --- | --- |
| `719fd0fc0f8c3ca364848b3497f460b010d2a173` | Login and watch history returned, but Favourites showed zero cards. | Recover eligible favourites once for the original verified account. |
| `7c530337ae82648255afebe6f631e7fbcf19bd78` | Cards had titles and hearts but no posters or channel logos. Last Watched had the same problem. | Resolve artwork from the active Xtream catalogue as Home loads. |

Use `git diff b8f9a03..7c53033 -- src tests` to review just these fixes. The later notification change `0c95075`, merged in `3702bab`, shares the final account write. Preserve its independent `legacyNotificationsRecovered` flag when editing that path.

## Why the list disappeared

[06c](part-06c-legacy-login.md) recovered verified history and kept the original `iptv_favourites` bytes isolated. Once account scope is active, [FavouritesService](../../../src/services/FavouritesService.js) reads only `iptv_account_data.<ownerId>.collections.favourites`. The original list was still present, but that collection had never been populated. Changing the initial Home tab cannot repair this state.

For a settled upgrade, `needsLegacyQuarantine` reopens the protected evidence only while the ordinary safety checks still require it. A leftover shared key alone does not trigger recovery. If the scoped list is empty, check the evidence, the completion flag and the legacy shape before changing UI code.

### Recovery contract

1. During verified sign-in, [AccountMigration.run](../../../src/services/AccountMigration.js) checks the protected 06c evidence for a pending or already settled history repair. The owner, source, saved credential envelope and exact companion bytes must match. A successful login or a matching media ID alone is insufficient. Keep unverified shared lists isolated.
2. `recoveredFavourites` accepts the complete old writer format with unique typed IDs such as `series:7`, `movie:7` and `live:7`. It checks the display fields, thumbnail string, timestamp and optional numeric progress. Unknown fields, duplicate IDs or invalid entries disqualify the batch. It strips thumbnails, progress and series activity metadata.
3. Existing scoped entries retain priority and order. Append unique legacy entries in original order up to the shared 100-item limit. [XtreamAuth](../../../src/api/XtreamAuth.js) calls `finishLegacyUpgrade` at publication. It rechecks the session and storage, then writes the collection, incremented revision and `legacyFavouritesRecovered: true` together. The original slot stays unchanged.
4. A successful import survives restart. Subsequent removals and clears stay effective. If quota denial leaves the prior record unchanged, sign-in can continue and a later launch can retry. Never clear the flag or edit the shared key to force recovery.

## Why the cards had no images

Scoped favourites and history deliberately omit provider image URLs. [HomePage](../../../src/pages/home/home.js) originally relied on an item thumbnail, so the browser had no image to request.

- `_loadCount` reuses the existing category and catalogue requests. `_attachCatalogueArt` matches the required media type and ID against eligible entries. Series use `series_id`. Movies and Live use `stream_id`. The image comes from `cover` or `stream_icon`.
- The Home instance keeps matched URLs in memory only. [RecentCard.setThumbnail](../../../src/components/RecentCard/RecentCard.js) updates the existing button in place, preserving focus and scroll. Rebuilt cards reuse the matches. Destroying Home clears the map. No extra catalogue requests or account writes are needed.
- [Artwork preferences](part-09-library.md), hidden categories, provider restrictions and [family locks](part-12-family.md) still apply. Locked media types use fresh family catalogue membership. Masked cards stay masked. Playlist sources keep their own path. Missing, ambiguous or invalid matches keep the placeholder.

## Verification and next steps

| Environment | Evidence |
| --- | --- |
| Clean fix revision `7c53033` | 634/634 Node tests passed. The combined Settings and playlists webOS package built successfully. |
| Integration revision `3702bab` | Node v20.12.2 passed 167/167 focused and 638/638 full tests with zero skips or failures. |
| Headless Chrome, synthetic provider | After scrolling, 17 favourite images and 10 Last Watched images decoded. Removing a favourite and restarting left 16. All 84 history entries remained. |
| LG webOS, read-only inspection | Verified that all 17 original favourites returned in order with matching titles and hearts, with 84 history entries intact. The device inspection confirmed missing image elements before the artwork fix. Post-fix image loading on LG remains unverified. |

Run these checks from the project root. [AccountRetention](../../../tests/AccountRetention.test.js) covers both repair states, merge limits, mismatched evidence, removals and quota retry. [HomeCatalogue](../../../tests/HomeCatalogue.test.js) covers catalogue reuse, stale deliveries, family checks and artwork preferences. [RecentCard](../../../tests/RecentCard.test.js) covers delayed images and resizing.

```sh
node --test tests/AccountRetention.test.js tests/HomeCatalogue.test.js tests/RecentCard.test.js tests/HomePage.test.js tests/ContentAccess.test.js tests/ViewingPrivacy.test.js
node --test tests/*.test.js
```

**Next device check.** Keep `VITE_SETTINGS_MODULE=1` on an upgraded installation. With artwork set to Normal, open Home on the original Xtream account, wait for counts, then scroll both rows to trigger lazy loading. Compare card counts with decoded images, including resized canvases. If cards are present but images are absent, check catalogue membership, permissions and artwork mode before investigating image delivery. Record aggregate counts only. Keep credentials, URLs, raw storage and debugger links out of logs and handoffs.
