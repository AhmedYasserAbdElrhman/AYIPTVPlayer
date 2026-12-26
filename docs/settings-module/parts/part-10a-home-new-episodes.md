# Part 10a — Home New Episodes at startup

The Black Clover card appeared, disappeared and returned with the same episode when Home opened. The startup check completed once. Home hid the row while it repeated a provider access check after receiving the result.

## How the regression started

- Before `453775a`, Splash waited for the catalogues and Home read cached counts. That change moved catalogue loading to Home so viewers could navigate as soon as authentication finished.
- In `2364555`, provider checks began clearing the episode row while loading fresh series and category documents. `f0e8c55` preserved the cards and focus but still hid the row during each check. A saved result could appear before the startup check published the same episode, triggering the visible gap.
- The first fix, `da1c0bd`, reused the final access map through the notification event. The follow-up, `bf4ccdd` on `codex/fix-home-episode-access`, separates episode discovery, persistence and rendering. It also removes duplicate catalogue transfers during overlapping startup reads.

## Request flow

| Stage | Requests and ownership |
| --- | --- |
| Home opens | [SeriesService](../../../src/api/SeriesService.js) shares in-flight `get_series_categories` and `get_series` requests among counts, saved episode cards and the initial check. The scheduler starts during Splash dismissal. [BrowsePolicy](../../../src/services/BrowsePolicy.js) filters the returned catalogue by ID and provider access. The ID filter runs locally. |
| Discover episodes | [EpisodeCheckTask](../../../src/tasks/EpisodeCheckTask.js) requests `get_series_info(series_id)` for each eligible followed series, with up to three workers. It compares episodes against the subscription baseline and permitted watch history or progress. |
| Confirm and publish | [EpisodeChecks](../../../src/services/EpisodeChecks.js) requests a fresh catalogue pair after discovery to catch locks changed during the scan. [EpisodeNotificationsService](../../../src/services/EpisodeNotificationsService.js) saves eligible results and the successful check time when applicable. Its document event carries no catalogue data. |
| Update the row | [EpisodeFeed](../../../src/services/EpisodeFeed.js) projects saved results using the final verification and current privacy and family rules. [Home](../../../src/pages/home/home.js) reuses identical cards and keeps focus on the surviving series. Losing access removes the affected cards. |

Sharing lasts only while a transfer is running. A later check can issue its own initial pair. Cancelling one shared reader lets the others finish. Foreground refresh, opening Details, playback admission and final publication use independent provider reads.

## Verification

The full Node suite passed 691 tests before integration. [Episode regression tests](../../../tests/EpisodePreferences.test.js) cover a restored session, an unchanged and a changed episode, cancellation, focus, and a lock applied during lookup. Run them with `node --test tests/EpisodePreferences.test.js`.

The owner confirmed the row stayed stable on the LG TV. The inspected Home session recorded two `get_series_categories` requests, two `get_series` requests and three `get_series_info` requests. These are counts from one session. The number of detail lookups depends on eligible follows.

## Temporary poster softness

Last Watched and Favourites initially display [cached JPEG previews](part-09a-home-artwork-cache.md). [HomeArtworkStorage](../../../src/integrations/settings/HomeArtworkStorage.js) caps the longest edge at 144 pixels. The inspected Last Watched image area measured 254 × 134 CSS pixels. Enlarging a preview to fill it can look soft. [RecentCard](../../../src/components/RecentCard/RecentCard.js) replaces that preview once the provider image loads. Series artwork and New Episodes can appear around the same time because both use the arriving catalogue. The inspector sample was taken after startup. The exact swap time was not measured.
