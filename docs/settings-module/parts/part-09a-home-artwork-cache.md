# Part 09a — Home artwork startup cache

The implementation is in `e2eb4da` on `codex/fix-home-artwork-startup-cache`, based on Settings integration `35a77cc`. It builds on [the legacy favourites and artwork repair](part-06d-favourites-artwork.md).

## Startup and refresh

Home reads small JPEG previews for the active Xtream owner and source before the existing catalogue requests finish. Fresh images replace the previews after loading on the same cards. Offscreen images still load lazily. The first visit warms the cache as images load. Sources that disallow anonymous image reads can still show native images, but those images cannot be saved as local previews.

[HomeArtworkStorage](../../../src/integrations/settings/HomeArtworkStorage.js) stores previews for up to 24 hours, with a 512 KiB serialized budget per owner. It stores JPEG data, media IDs, category IDs and timestamps. Provider image URLs and credentials stay out of the cache. [HomePage](../../../src/pages/home/home.js) honours artwork preferences, hidden categories and Family Lock. Types with active family locks require the fresh catalogue before revealing artwork. Sign-out, local erase and Settings deletion of favourites or history clear the cache.

## Verification and LG checks

Node v20.12.2 passed 672 tests on the implementation. A packaged build and a headless Chrome run with a deliberately delayed synthetic catalogue verified that 16 remaining favourites and 10 Last Watched previews were present before the catalogue replied. At least one visible cached favourite decoded before that reply. The fresh favourites then loaded without recreating the cards.

The first LG run reached Login with a pending-cleanup message. Read-only inspection found the saved account still present and matched the TV bundle to a local bundle built with an empty Vite settings environment. On an upgraded device keep `VITE_SETTINGS_MODULE=1`. Keep `VITE_SETTINGS_PLAYLISTS=1` if playlist support was already active. Put the values in that worktree's ignored `.env` before packaging and install over the current app. Check the generated bundle before installing.

For the cold-to-warm LG comparison, open both Home rows and scroll to warm the previews. Close and relaunch the app without reinstalling. Compare when visible previews decode with when the catalogue requests finish. Use aggregate timings and counts in debug reports.

## Automatic warm-up follow-up

The corrected LG bundle initially had seven stored previews. Scrolling both rows filled all 27. After reloading, the 10 Last Watched and 17 Favourites previews appeared at about 1.76 seconds. The first Live, Series and Movies catalogue responses completed at 2.25, 4.93 and 11.35 seconds from navigation.

The follow-up allows visible images to start first, then fills missing previews from both rows one request at a time. It skips entries already cached, cancels on leaving Home and rechecks ownership, artwork settings and family restrictions before writing. Chrome verified a cold open that cached all 27 previews without opening Favourites or scrolling. On reopening, all 27 decoded before the intentionally delayed catalogue answered.

## LG restart verification

Verified the device bundle matched the local Settings build of `bfdec09`. Closed and relaunched the installed app without reinstalling. Home opened with 10 Last Watched previews and 17 Favourites previews still stored for the original account. The 84 history entries were retained.

To capture the initial render, reloaded the same installed bundle through the inspector with caching enabled and sampled at 20 ms intervals. Times are relative to navigation start.

| Event | Time |
| --- | ---: |
| First cached Last Watched image decoded on the active tab | 1.281 s |
| First cached Favourites image decoded in the background tab | 1.281 s |
| Live channels catalogue response finished | 1.840 s |
| Series catalogue response finished | 3.369 s |
| Movies catalogue response finished | 4.605 s |

The first cached image decoded about 0.56 seconds before the first catalogue response finished. The observer recorded all 27 cached previews during the run. The close-and-relaunch confirms persistence. The timed values come from the instrumented reload and are a single device sample.

## First-frame poster quality

The original 144 px limit applied to the longest edge. A 342 × 513 portrait became a 96 × 144 JPEG. Home stretched that preview across a 254 px card until the catalogue supplied the full poster. Replacing the preview on the same card caused the visible change in sharpness.

Home now saves a centred crop that covers both card heights, before and after New Episodes arrives. It tries a 280 px wide JPEG, then 256 or 254 px if the encoded image exceeds 20 KiB. It never enlarges the source. JPEG decoded faster than WebP in the LG comparison. The first eight cards in each tab get priority within the existing 512 KiB limit.

The active tab starts decoding its first cached images without waiting for a catalogue. A single background queue reuses loaded images and encodes previews asynchronously. Fresh card-sized previews skip repeat encoding. An old preview can appear during migration. A new item needs its source image before Home can cache it.

### LG measurements with a warm cache

The inspector sampled the installed app on the same TV with caching enabled. Times are relative to navigation on reload. In every run the first sample with Home cards had seven complete images with nonzero natural widths. This measures image availability in the page. Check visual sharpness on the TV by closing and reopening the app, watching the first row as New Episodes arrives, then switching to Favourites.

| Measurement | Original | Updated |
| --- | --- | --- |
| Six visible portrait widths | 96 px | 256 or 280 px |
| First sample with all seven images | 1.425, 1.237 s | 1.165, 1.316, 1.250 s |
| Serialized cache for 25 unique items | 131,577 characters | 404,541 characters |
| Frame intervals over 50 ms in the next 3.5 s | 8, 6 | 7, 7, 6 |
| Longest interval per run | 133, 140 ms | 133, 299, 167 ms |

The first catalogue response arrived at 1.862–1.914 s in the updated runs. The 299 ms interval began at 4.639 s in one run. Its cause is unconfirmed. These samples show comparable initial availability and leave some uncertainty about frame pacing.
