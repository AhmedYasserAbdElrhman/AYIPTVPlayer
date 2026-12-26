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
