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
