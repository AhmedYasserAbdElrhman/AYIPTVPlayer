# Part 09 — Library

## Status and provenance

Author candidate, 24 December 2026. Branch `codex/settings-part-09-library` starts at `38871a0914ad816d351a4ca725e112118f5c1c38`, with a 432-test approved baseline. Dependencies are the [Base review](part-00g-base-records.md), [03b appearance options](part-03b-appearance-options.md) at `59b0582` and [11c viewing privacy](part-11c-privacy.md) at `38871a0`. Author `library_author`, gpt-6.2-sol medium. Reviewer `library_review`, gpt-6.2-sol high. Model usage unavailable. No escalation.

## Scope and outcomes

| Case | Default, choices and application |
| --- | --- |
| B01 Start screen | `home.start` defaults to Home and offers Live TV, Movies and Series. Authentication considers valid recovery first. Opening another start screen creates one Home destination. An empty or failed start returns through that destination once. Landing on Live starts the list and its controls without tuning. |
| B02 Home content | `home.tab` defaults to Last Watched and offers Favorites. `home.recentCount` defaults to 10 and offers 5, 15 and Hidden. The next Home mount applies both choices. A return from Settings restores the prior tab when eligible. Hidden skips the recent tab and cards. The storage caps remain 50 history entries and 100 favorites. H04 also takes precedence. |
| B03 Card size | The Movies and Series consumers retain 03b's saved and effective density, text-size caps, RTL pointer indices and stable poster ID restoration across column changes. |
| B04 Sort | `browse.sort.<type>` defaults to Provider order and offers Name and Newest. Settings offers Newest when the eligible catalogue has an interpretable creation timestamp. A list projects the order when its data loads. Repeated titles and dates retain their provider-relative order. Items with missing dates follow dated items in Newest. Episode, Continue and history order use their existing paths. |
| B05 Start category | `browse.startCategory.<type>` defaults to All and offers Last selected group, a provider group by ID and Favorites for Live TV. Existing Back state wins. An absent, hidden or locked group falls back to All. Only confirmed group selection records `browse.lastCategory.<type>`. |
| B06 Organize groups | `browse.hiddenCategories.<type>` defaults to None. The picker toggles multiple groups and commits once. Restore all works even when categories are unavailable. Hidden groups leave the library sidebar, All, search, recent-channel and favorite-channel projections and the Home catalogue counters. The dedicated Home cards can still show deliberate favorites or past viewing. Organizing groups is separate from access control. |
| B07 Artwork | `browse.artwork` defaults to Normal and offers Channel logos only and No external images. The next screen mount uses the confirmed mode. Restricted images omit both native sources and lazy source metadata. Titles, logos with initials and poster placeholders hold their existing geometry. |
| B08 Recently Added | `live.recentDays` defaults to seven days and offers three, 14 and 30. Live calculates the window when its catalogue loads. Seconds and milliseconds normalize to the same timeline. Missing, invalid and future dates are excluded. Last Watched follows H04 and keeps its existing order. |

## Implementation and contracts

- [BrowsePolicy](../../../src/services/BrowsePolicy.js) projects category eligibility and stable catalogue order from provider arrays and current account preferences. The list caches remain provider-owned. A mounted visit uses a single preferences snapshot. Group choices use numeric provider IDs and known shortcuts. Localized provider names are display-only. Search strings remain transient navigation state.
- [Definitions](../../../src/settings/domain/definitions.js) validate account-owned IDs and bounded, unique hidden-ID lists. [Preferences](../../../src/settings/application/Preferences.js) use the existing revisioned repository and reset contracts. Library choices apply from the next consumer mount without a temporary preview. Older records get the declared defaults. No record version or separate persistence namespace was added.
- [Library controls](../../../src/pages/settings/LibraryControls.js) use the existing [Settings page](../../../src/pages/settings/SettingsPage.js), [English and Arabic labels](../../../src/pages/settings/LibraryText.js) and [picker layers](../../../src/components/SettingPicker/SettingPicker.js). Asynchronous results require the originating settings row and visit. Up and Down move focus, OK and pointer toggle group selection, and Keep commits the pending set. Cancel and Back discard the set.
- [App](../../../src/main.js), [Home](../../../src/pages/home/home.js), [Live](../../../src/pages/livetv/LiveTVPage.js), [Movies](../../../src/pages/movies/MoviesPage.js) and [Series](../../../src/pages/series/SeriesPage.js) apply the policy at their normal entry points. The start fallback captures the account and candidate page. Home loads its three counters independently from the warmed provider caches.
- [RecentCard](../../../src/components/RecentCard/RecentCard.js) and [Details](../../../src/pages/details/MediaDetailsPage.js) gate native requests and clear their image sources on teardown. [MediaCard](../../../src/components/MediaCard/MediaCard.js) and Live gate lazy source metadata. [VirtualList](../../../src/components/VirtualList/VirtualList.js) calls the row disposal callback on eviction and destruction. [ImageCache](../../../src/utils/ImageCache.js) drops stale subscribers, aborts a shared fetch when the final subscriber leaves, and retains its four-connection and 400-blob bounds. The transfer identity guards late delivery and cleanup.

## Side effects and integration

Execution stays behind the approved `VITE_SETTINGS_MODULE=1` scoped composition. The catalogue definitions are additive. Account preferences reset by field, section or scope. Recipient appearance copies retain 03b density and exclude Library preferences. Owner retirement and appearance-copy lifecycles use the existing 11c paths. The change adds no provider probes or decoder effects. Settings category and sort choices read existing catalogue services and share cached or pending reads.

For a consumer rollback, disable the affected account capability and keep the compatible reader. A downgrade to a reader that predates the new IDs can discard them if it rewrites the account preferences record. Use the existing retention repair path as needed.

## Verification and review

**AUTOMATED · Node v20.12.2.** The initial definition check failed on the missing `home.start` field. The image cancellation check failed before the cache supplied an abort signal. Focused software verification passed 176/176. The full suite passed 444/444 against the 432-test baseline. Both runs had zero failures, cancellations or skips. Source whitespace checks passed.

```sh
node --test tests/BrowsePreferences.test.js tests/HomeCatalogue.test.js tests/HomePage.test.js tests/VirtualList.test.js tests/RecentCard.test.js tests/ImageCache.test.js tests/SettingsPage.test.js tests/Preferences.test.js tests/Startup.test.js tests/PlaybackRecovery.test.js tests/ViewingPrivacy.test.js tests/MediaDetails.test.js tests/SettingsArchitecture.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED.** Coverage includes one Home return on start failure, repeated titles, mixed timestamp units, absent and locked groups, owner-specific Last selected group, account-hidden catalogue counts, Arabic group selection with OK and pointer, 15 recent cards, 100 favorites, Details source suppression, late images and VirtualList row disposal. Existing tests cover Arabic layout, incomplete rows, Home tab and focus restoration, recovery and H04.

**SIMULATED · Home performance.** The local Node benchmark ran one cold and ten warm opens of the Home card rendering path with 100 favorites and 15 loaded synthetic thumbnails. The canvas fixture recorded 165 thumbnail preparations and zero network calls. Open plus thumbnail preparation measured 4.980 ms cold, 2.660 ms warm median and 6.648 ms worst. Focus traversal of all favorites measured 0.108 ms cold, 0.040 ms warm median and 0.116 ms worst. Both measurements had zero samples above 250 ms. The synthetic run excluded browser layout, network, image decoding, storage, and Settings save latency. A matched browser baseline remains pending.

**UNVERIFIED.** Independent review, isolated package builds, browser timing and physical LG verification remain pending. Verification used synthetic accounts and image metadata.

## Next agent

The last verified author checkpoint is 176 focused tests, 444 full tests, the synthetic Home benchmark and a clean source whitespace check. Review the candidate against `38871a0914ad816d351a4ca725e112118f5c1c38`. First exercise authenticated Live start with unavailable channels, then review the B05 fallback and B06 category filters, Arabic multi-select, and B07 absence of poster or logo requests in each restricted mode including direct Home and Details paths. The Orchestrator runs default and scoped isolated package builds and records browser and device evidence. The final candidate SHA is supplied separately.

### Independent review correction

The correction starts from `1c3bcaed752795e44560e96d1084cff91e7a59bb` and addresses three reviewed regressions.

| Finding | Correction |
| --- | --- |
| B06 · A hidden Live group could block valid playback recovery | Live resolves the saved playing ID from the provider response independently of the rendered list. Provider category and channel locks still exclude blocked channels. Recovery still checks the saved reference and existing Live tune admission. Hidden-group entries stay out of projected Live lists. Stored favorite and history entries and deliberate Home access are preserved. |
| Legacy scope · Unscoped catalogues filtered provider-flagged groups and items | Legacy Live, Movies and Series keep their provider arrays for browsing. Scoped catalogues still apply eligibility before rendering. Existing playback admission paths apply in their existing scopes. |
| B05 · Back could move sidebar focus to the active group | Movies and Series restore a saved focused group ID when available and use the saved sidebar index otherwise. The active category is restored separately. |

**AUTOMATED · Node v20.12.2.** Six regression cases failed on the initial candidate. After correction, `node --test tests/LiveTVRecovery.test.js tests/VirtualList.test.js` passed 45/45 and `node --test tests/*.test.js` passed 450/450 with zero failures, skips or cancellations. Source whitespace checks passed.

The last verified author checkpoint is the correction's focused and full Node suites. Next, independently compare the correction with `1c3bcae`, then run both isolated builds and replay a previously playing channel whose group was hidden. Confirm it resumes through existing admission while projected lists remain filtered. Browser and physical LG evidence remain pending.
