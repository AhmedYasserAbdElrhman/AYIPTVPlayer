# Part 10 — Guide and episode checks

## Status and provenance

Author candidate, 24 December 2026. Branch `codex/settings-part-10-guide` starts at `0e73fa6331bbc94387093a8b66d517bb84c8847c` with a 450-test approved baseline. Dependencies are the [Base review](part-00g-base-records.md), [04 localization](part-04-localization.md) at `75863b4`, [11c viewing privacy](part-11c-privacy.md) at `38871a0) and [09 library](part-09-library.md). Author `guide_author`, gpt-6.2-sol medium. Reviewer `guide_review`, gpt-6.2-sol high. Model usage unavailable. No model escalation.

## Scope and outcomes

| Case | Default, choices and application |
| --- | --- |
| G01 · What's on | `guide.mode` defaults to Off. Now and next shows a summary on Live. Channel guide adds the program dialog. The selected channel waits 200 ms before its short request. The full request starts on dialog open. Video never awaits either response. |
| G02 · Time correction | `guide.zone` defaults to TV and offers the provider zone when the platform recognizes it. `guide.offsetMinutes` defaults to zero and accepts −720 through +840 in 15-minute steps. Unix instants take precedence. A recognized source zone is required for ambiguous source text, and a repeated or nonexistent wall time is rejected. The display and program boundaries each use the same single correction. A program includes its start and excludes its end. |
| G03 · Freshness | `guide.freshness` defaults to five minutes and offers 15, 30 and 60 minutes. Refresh now in Live or in the guide forces the current short or full read. Failed refresh keeps the last successful response with a stale label. |
| G04 · Catch-up | `guide.catchup` defaults to Off. The provider contract authorizes replay for a verified owner and source. Eligible channels need explicit archive metadata and the finished program must be within its original archive window. The verified route has its own browser History destination. The shipped composition supplies no approved archive contract. |
| N01 · Episode checks | `notifications.enabled` defaults to the verified owner's established switch or On. Off stops checks and hides Home results. Details shows the status while retaining followed series. |
| N02 · Schedule | `notifications.check` defaults to authenticated startup and offers Daily when using the app and Manual. One foreground scheduler handles restore, login, subsequent use and Check now. Daily becomes due 24 hours after the owner's last complete successful check. A partially failed check preserves previous results for its failed series. |
| N03 · Manage subscriptions | `notifications.manage` reviews the count and target before removing one or all. Cancel is the initial action. Changes reach Home and Details. Results cannot revive a subscription after a change, and viewing progress stays in its own collection. |

## Implementation and contracts

- [Guide policy](../../../src/services/GuidePolicy.js) and [EPG entry](../../../src/models/EpgEntry.js) validate timing, text and raw archive windows. Source time parsing is independent of the selected display zone. Valid plain text stays readable and validated UTF-8 Base64 is decoded. Program data uses text nodes and bidi isolation.
- [EPG service](../../../src/api/EpgService.js) returns a response envelope with stale state. The 32-entry memory cache bounds responses to 256 listings and bounds stored fields. Authentication clears it. Request identity, cancellation and owner guards prevent old results from publishing or clearing the new request.
- [Live guide](../../../src/pages/livetv/LiveGuide.js) uses the [Live page](../../../src/pages/livetv/LiveTVPage.js), [template](../../../src/pages/livetv/livetv.html) and [styles](../../../src/pages/livetv/livetv.css). The guide is a transient History layer with focus restoration. The video stays mounted while browsing the guide. Live catalogue eligibility excludes provider-locked channels. B07 keeps its existing artwork admission and disposal paths. Guide and archive metadata carry no artwork.
- [App](../../../src/main.js) accepts an optional source verification callback via `createApp`. The callback receives opaque owner and source IDs. For documented Xtream archive seconds it returns `{ allowed: true, format: 'xtream-seconds', zone }` only for an approved binding. The archive route rechecks account, source, channel/category eligibility, expiry and original window before constructing the URL with [LiveService](../../../src/api/LiveService.js) and [Router](../../../src/api/router.js). [PlayerPage](../../../src/pages/player/PlayerPage.js) plays the archive separately without Live retries, channel navigation, viewing history, progress or a recovery marker. Back returns to the Live list with focus state.
- [Episode scheduler](../../../src/tasks/EpisodeCheckScheduler.js) coalesces active work within the authenticated session. Hidden or retired sessions lose ownership of work. The [existing task](../../../src/tasks/EpisodeCheckTask.js) uses at most three workers, checks H01 and scoped erasure before publication and requires valid series results. The [notification service](../../../src/services/EpisodeNotificationsService.js) stores an owner-scoped last successful check alongside existing subscriptions and results. A change generation protects checks and reviewed removals. Mutation events have no title or result payload.
- [Settings controls](../../../src/pages/settings/GuideControls.js) use the confirmed settings picker and bilingual copy. The [catalogue](../../../src/settings/domain/definitions.js) contains only account-scoped scalar preferences. The [bridge](../../../src/integrations/settings/SettingsBridge.js) uses the verified existing episode switch as that owner's baseline so explicit On can be saved after migration. Reset returns to that baseline. New owners default to On. [Home](../../../src/pages/home/home.js) applies H04, enabled state and safe focus fallback. [Details](../../../src/pages/details/MediaDetailsPage.js) refreshes its follow control when subscription or enabled state changes.

## Side effects and integration

Guide controls and management use the scoped `VITE_SETTINGS_MODULE=1` composition. The default package retains its existing episode data contract and uses the same authentication scheduler. Guide cache, archive URL and request state are transient. New saved fields are additive to existing preference and notification collections. Appearance copy excludes them. Older writers may drop unknown preferences and the optional daily success time. Preserve the current readers if disabling consumer capabilities. Existing episode records and B07 artwork policy require no migration or reset.

The returned archive player uses original source times. Settings clock format, numerals, display zone and correction do not enter the archive URL. The TV clock continues to use its own formatter. A live preview can be retuned from the returned list following archive playback. There is no OS notification, background job or supported-provider claim.

## Verification and review

**AUTOMATED · Node v20.12.2.** The initial focused tests failed on the absent preference contracts, parser normalization, cache response contract and scheduler. The subsequent Arabic Settings regression reproduced an established Off setting that could not persist On. The bridge correction passed that case. Final focused verification passed 213/213. The full suite passed 463/463 with zero failures, cancellations or skips. The approved baseline was 450/450. Source whitespace and staged sensitive-data checks passed.

```sh
node --test tests/GuidePreferences.test.js tests/EpisodePreferences.test.js tests/Preferences.test.js tests/ViewingPrivacy.test.js tests/SettingsLocale.test.js tests/HomePage.test.js tests/MediaDetails.test.js tests/LiveTVRecovery.test.js tests/SettingsArchitecture.test.js tests/PlayerPage.test.js tests/SettingsAccountFlow.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED.** Coverage includes the corrected boundary between adjacent programs, a DST gap and overlap, midnight archive formatting, exact expiry, stale refresh, account replacement, Arabic D-pad/pointer guide entry and Back, partial episode failure, a 24-hour scheduler boundary, and confirmation with cancellation and preservation of progress. The synthetic archive test exercises `LiveService.getTimeshiftUrl` and `Router.timeshift` together and asserts one load with no persistent viewing write. Fixtures use redacted provider metadata and no network.

**UNVERIFIED.** Independent review and both isolated builds remain with the Orchestrator. Matched browser timing, physical LG focus and playback, and provider archive URL behavior remain pending. Production catch-up requires an authorized provider sample and target-device verification.

## Next agent

The last author checkpoint is the focused and full Node suites with staged scope, whitespace and sensitive-data inspection. Review the final candidate against `0e73fa6331bbc94387093a8b66d517bb84c8847c`. First exercise rapid channel changes, failure after previous data, and a stale response after reauthentication. Then verify the Arabic guide and management flows, disable episode checks during an in-flight task, and confirm B07 prevents image requests in both restricted modes. Run both isolated builds and record the independent review. Keep catch-up gated until authorized provider and physical LG evidence exists. The candidate SHA is supplied separately.

### Independent review corrections

The correction starts at author candidate `599581fd86ac603aca8b7b734fa68b6572cfaac9`.

| Finding | Correction and evidence |
| --- | --- |
| G03 · Explicit Refresh now could reuse the HTTP cache and malformed guide data could replace the last result | Forced guide fetches bypass the browser cache. Malformed listings in the bounded response are treated as a refresh failure. A previously successful empty guide shows both the unavailable and stale messages after a failed refresh. Synthetic fetch tests inspect the actual request option. |
| G04 · Archive admission used warm provider categories | Admission uses fresh channel and category responses. The selected channel must have one valid record in a recognized, unlocked group. Malformed category data, ambiguous or missing groups, unknown lock flags and invalid archive metadata deny replay. Source or view changes cancel pending admissions. |
| N01 · Publication, Home or Details could expose results for a now-ineligible series | The task verifies provider series and category access before querying and again before publishing. Home validates fresh access before displaying eligible results, clears the row across hiding, and reapplies H01, H04 and B07. Opening from an old card or a Details history entry verifies current access, the current subscription and result, and the session again. History stores the notification's series ID and Details focus. |
| N02 · Startup interrupted by hiding could be skipped, and daily checks could miss same-page activity | Startup stays eligible after cancellation. D-pad, channel keys, pointer clicks and wheel use are foreground opportunities. A due check coalesces with any in-flight run. Until the due time, remote events skip storage reads. Failed, partial or empty daily checks wait up to one minute before another same-page automatic retry. Foreground return and Check now can retry sooner. |
| N03 · An invalid provider season or extension could discard a result while recording a successful time | Validate source episode data before finding, publishing or recording a result. An individual malformed series response behaves like another failed check and preserves its prior eligible result. |

**AUTOMATED · Node v20.12.2.** Review regressions reproduced against the author candidate. After correction, the focused suites passed 240/240 and the full suite passed 471/471, with zero failures, cancellations or skips. The focused command above also included `tests/LiveEntryPoints.test.js`. Whitespace and scoped sensitive-data checks passed.

**SIMULATED.** Verification used mocked provider responses and a synthetic account. The tests cover a previously warm category locking, unknown archive flags, actual browser fetch cache options, stale empty guide feedback, a series locked while its episode request was pending, a denied old Details route and same-page remote and pointer scheduling. No network or hardware was used.

The last author checkpoint is green focused and full suites with a scoped diff inspection. Re-review this delta against `599581f`, then run both isolated package builds. Production catch-up remains gated pending an authorized provider sample and physical LG verification. The correction SHA is supplied separately.

### Re-review corrections

The second correction starts at `236455552e6df2c955f455631cb1c21bcf18121c`.

- G02/G03 · A first response with mixed valid and malformed listings now retains its valid windows and marks the response stale. Once cached data exists, a partial refresh keeps that snapshot. On-demand guide requests bypass the browser cache, including the first request when the application's freshness interval expires.
- N01 · Home temporarily hides the episode row and excludes its cards from input while it verifies access. Identical authorized results reuse the existing cards. A changed list restores focus by series ID where possible, with a safe fallback when access is lost. If the viewer navigates to another row during verification, focus stays there.

**AUTOMATED · Node v20.12.2.** Both focused regressions failed before correction. The focused suites passed 242/242 and the full suite passed 473/473, with zero failures, cancellations or skips. The focused command included `tests/LiveEntryPoints.test.js`. Source and staged whitespace, file scope and synthetic-data checks passed.

**SIMULATED.** Verification covered adjacent valid windows among malformed listings, expiry at exactly five minutes, preserving the last good guide after a partial refresh, identical Home cards, focus remapping after a lock, revoked access and viewer navigation during a pending check.

The last author checkpoint is the focused and full Node suites on the second correction, with staged ownership and sensitive-data checks. Re-review this delta and run both isolated package builds. The provider sample and physical LG evidence remain pending. The correction SHA is supplied separately.
