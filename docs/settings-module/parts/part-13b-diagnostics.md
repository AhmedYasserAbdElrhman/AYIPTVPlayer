# Part 13b — Network, cache and diagnostics

## Status and provenance

Author candidate, 24 December 2026. Branch `codex/settings-part-13b-diagnostics` starts at `f0e8c5564e1c61ae931758fcbbe1d774e0436824` with an approved 473-test baseline. Dependencies are [06 account isolation](part-06-account-isolation.md) at `6955309`, [13a account summary](part-13a-account-summary.md) at `2cf1199`, and [10 Guide and episode checks](part-10-guide.md) at the approved base. Author `diagnostics_author` gpt-6.2-sol medium. Reviewer `diagnostics_review` gpt-6.2-sol high. No model escalation. Usage unavailable.

## Scope and outcomes

| Case | Behavior and application |
| --- | --- |
| C01 · API timeout | `network.apiTimeoutSeconds` moves the existing 10-second default into scoped Settings and offers 20 and 30 seconds. An ordinary provider API request snapshots it at start, and its timer covers initial response arrival per attempt. |
| C02 · API retries | `network.apiRetries` keeps two retries as the default and offers zero and one. The same request uses the saved value throughout. Client errors and cancellation end the request. Candidate and saved-account verification use the existing authentication policy. |
| C03 · Catalogue freshness | `catalogue.refresh` keeps Session as the default and offers 6 or 24 hours on use and Manual. Session and Manual reuse the complete in-memory list and categories indefinitely within the session. Manual refresh and the timed on-use policies commit each Live TV, Movies or Series list and its categories together. Failed refreshes preserve previous data, except that provider access denial removes the corresponding cached snapshot. Failed automatic reads may fall back to the last successful eligible data. |
| C04 · Clear cache | A confirmation lists images, catalogues, guide or all app caches and explains the possible bandwidth cost. The selected cache owners invalidate current work before late data can publish. Cache clearing operates on memory. |
| C05 · Test connection | One explicit testing action sends one provider API request. It reports a classified result, elapsed duration and local observation time. Back, hiding or page teardown cancel an active probe. |
| C06 · About | Shows the package version, platform, platform generation where runtime device metadata supplies it, enabled features and a coarse size estimate of active-owner persisted values. Missing data displays as unavailable. |
| C07 · Local support report | Projects build version, platform, generation and the latest test result and timings during the current Settings visit. Opening About or the report is a local read. The report stays in the application. |

## Implementation and contracts

- [Definitions](../../../src/settings/domain/definitions.js) add three account preferences and register the actual consumers in [App composition](../../../src/main.js). They use the existing revisioned writes, account reset and independent account ownership. Appearance transfer excludes account choices. The effective value changes on commit and the next API invocation or catalogue read consumes it. No schema upgrade or preexisting setting rewrite is required.
- [NetworkPreferences](../../../src/services/NetworkPreferences.js) resolves bounded values from the active bridge on use, after account initialization. [XtreamClient](../../../src/api/XtreamClient.js) snapshots timeout and attempts for an ordinary request. The existing ISP redirect and authentication-request lifetime guards remain applicable.
- [Catalogue loader](../../../src/api/loadCatalogue.js) shares pending provider-fresh transfers among compatible reads and requires complete arrays of valid resource rows before publication. It uses [Cache](../../../src/utils/cache.js) and [cacheHelpers](../../../src/utils/cacheHelpers.js) for lookup age and publication. Completed lists keep an explicit Infinity lifetime in memory so an expired snapshot is available on eligible read failure. The dynamic read window expires at its exact finite boundary. [Live](../../../src/api/LiveService.js), [VOD](../../../src/api/VodService.js) and [series](../../../src/api/SeriesService.js) use the loader. Filtered and detail reads retain the existing short cache duration.
- Live playback admission bypasses warm data, while its compatible in-flight full Live catalogue requests can be shared because those transfers bypass the HTTP cache. Archive and episode eligibility still use their fresh, separate provider access reads. Explicit refresh and time-based on-use catalogue reads bypass browser HTTP cache where the scoped policy applies. Complete arrays retain the incremental parser.
- Cache clear detaches pending catalogue requests, aborts their transfers and rejects invalidated completion. Settings clears cached library category labels and ignores pending lookups when catalogues are cleared. [Guide](../../../src/api/EpgService.js) advances its epoch and aborts detached requests. [Image cache](../../../src/utils/ImageCache.js) detaches subscribers and transfers, revokes owned object URLs and discards invalidated completions.
- [Connection tester](../../../src/api/probeConnection.js) uses the current Xtream API endpoint with redirects disabled and browser cache bypassed. It has no retry or stream load and does not publish a session. An internal deadline covers fetch and body classification. Only approved status classes and numeric timings reach the view. [Diagnostics](../../../src/integrations/settings/Diagnostics.js) separately allowlists the report fields and their values. Provider responses, exception messages and URLs do not reach the report.
- [Diagnostic actions](../../../src/services/DiagnosticsActions.js) use the captured account guard and compose the scoped cache operations. The About estimate counts two bytes per stored UTF-16 code unit for selected active-owner values, including the active style. It excludes shared credential and directory records, storage overhead and other owners. [Controls](../../../src/pages/settings/DiagnosticsControls.js) use existing History-managed pickers, confirmed cache actions, read-only detail panels and English/Arabic labels. Build version is imported from `webos/appinfo.json`.

## Side effects and integration

Both Settings sections use the existing scoped opt-in entry. Clearing app caches does not touch durable account records or open a new media source. Report state is transient and tied to the Settings visit. Leave the scoped entry gated until authorization. If a consumer is withdrawn, remove its registration, fall back to the existing API or cache default and retain the saved data and account/access enforcement.

## Verification and review

**AUTOMATED · Node v20.12.2.** The initial focused runs reproduced absent retry and catalogue settings, explicit refresh duplication, the missing report projection and the missing Arabic route. The final focused run passed 123/123 and the full suite passed 481/481. Both completed with zero failures, cancellations or skips. The Node runner may emit its JSON module experimental warning for the direct app metadata import.

```sh
node --test tests/SettingsDiagnostics.test.js tests/NetworkPreferences.test.js tests/SettingsArchitecture.test.js tests/SettingsContracts.test.js tests/Preferences.test.js tests/SettingsAccountFlow.test.js tests/GuidePreferences.test.js tests/EpisodePreferences.test.js tests/Catalogue.test.js tests/LiveEntryPoints.test.js tests/ImageCache.test.js tests/Startup.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED.** Tests cover dynamic policy at the next request, warm Live admission, cancellation, 4xx, exact TTL boundary, Infinity, overlapping refresh, clear during a late response, Arabic D-pad and Back, direct pointer confirmation, allowlisted timing and synthetic credential-bearing errors, and account-only size estimates. Fixtures use mocked fetches and isolated storage.

**UNVERIFIED.** Browser layout, physical LG webOS and provider behavior, timing on hardware and direct MPEG-TS remain outside this candidate's evidence. No network, real data or TV were used.

### Independent review corrections

The independent review of `b1c5d0e7a46ebbf1fba693c352f076c05d346c8b` repeated 481/481 tests and passed both isolated builds. The reviewer requested these corrections.

| Case | Correction |
| --- | --- |
| C03 · Complete rows | Validate each category, Live, movie and series row against its resource ID, category reference and known lock fields. Malformed or partial arrays cannot replace the previous valid value. Empty arrays are valid. |
| C03/C05 · Provider denial | A recognized Xtream denial envelope maps to access denial even when HTTP succeeds. The catalogue discards the denied snapshot so a later transport failure cannot revive it. Fresh Live admission reports the channel unavailable. The connection probe returns the approved denial class even when the envelope omits the username. |
| C03 · Manual refresh | A selected type reserves the list and category keys as one operation. Concurrent refreshes share it. Ordinary reads beginning during the refresh await the same outcome. One timestamp and one synchronous publication cover both complete responses. Partial failure preserves both former values and explicit denial discards them. Clear invalidates the pending pair and its late completions. |
| C04 · Settings labels | Clear Catalogues and Clear All invalidate the library category labels and their pending lookup. Saved choices display the generic ID label until a new lookup. Other cache choices preserve those labels. |

**AUTOMATED · Node v20.12.2.** Focused synthetic regressions reproduced all requested findings. Two subsequent checks reproduced stale fallback after denial followed by a transient failure, and an overlapping read returning before the refresh pair. After correction the focused suite passed 138/138 and the full suite passed 486/486, both with zero failures, cancellations or skips. The focused command above also included `tests/HomeCatalogue.test.js` and `tests/BrowsePreferences.test.js`. Scope, whitespace and staged sensitive-data checks passed.

**SIMULATED.** The new tests cover invalid rows for each resource, HTTP-success denial without an owner field, invalidation across a following 503, matching lock metadata while one response is held, duplicate refresh, overlap, partial failure, clear with late completion and a pending library lookup. All requests and storage were simulated.

**UNVERIFIED.** The corrected commit still needs independent re-review and new isolated default and scoped builds. Previous build evidence applies to the first candidate.

### Re-review corrections

The author reproduced both C03 findings on `34a57810b9677f317a8be72aa82b60476b90fc18`. The catalogue validator now checks non-null fields consumed as text, including the names used by search, artwork fields and the playback container extension. Invalid field types reject the response and preserve the last valid snapshot. Absent optional fields still use the app's existing display fallbacks.

Under the 6-hour and 24-hour settings, a missing or expired member refreshes the full list and categories together using the manual refresh transaction. Concurrent readers share that transaction. A partial or malformed response preserves the last complete pair. The scoped Live screen uses the timed pair for browsing. Admission still bypasses warm data. It can join an active fresh pair or fetch a transient full Live list without replacing either browse snapshot. A failed paired refresh cannot authorize playback through its older browse data. No settings reads or provider calls were added to focus movement.

**AUTOMATED · Node v20.12.2.** Focused tests reproduced the malformed-type and split-refresh findings. After correction, 150 focused and 488 full tests passed with zero skips or cancellations. The focused command for the first correction also included `tests/LiveTVRecovery.test.js`. Scoped diff, whitespace and sensitive-data checks passed.

**SIMULATED.** Regression coverage includes object-valued category and stream names, typed artwork and playback fields, one millisecond before and at the timed boundary, group failure after a valid replacement list, concurrent browsing and Live admission, preservation of locked category metadata, 24-hour refresh, and a transient admission that does not replace the browse list.

### Xtream recovery review corrections

The author reproduced both remaining Xtream findings on `0b3aa35c0585374e0af90d2bc3b438162d9281cf`. Successful paired refreshes stamp the list and categories with one cache identity. The timed policy requires that shared identity for a warm hit and failure fallback. If Session playback admission wrote one member or the members were loaded separately, timed reads must obtain a successful pair before publishing or falling back.

Scoped Live restoration treats the saved channel ID as an intent. Before opening a source, it separately requests current provider categories and channels, bypasses browser caching, and requires a unique channel in a known unlocked provider group. A temporarily unavailable check keeps a reconnect intent. An explicit denial, stale owner or reference mismatch does not reopen playback. The restored output container must match the saved reference. Waiting for OK opens no connection. Hide aborts the pending check and keeps the recovery intent, while Back and teardown cancel it. The sleep checkpoint bounds both the wait and admission, and completion rechecks the deadline before opening a source.

**AUTOMATED · Node v20.12.2.** The focused run passed 203/203 and the full suite passed 492/492, both with zero skips or cancellations. The previous focused command also included `tests/PlaybackRecovery.test.js`, `tests/AccountIsolation.test.js` and `tests/VideoPlayer.test.js`. Scope, whitespace and staged sensitive-data checks passed.

**SIMULATED.** Regression coverage includes fresh provider locks behind warm browse data, failure after timed expiry, Session updates that invalidate paired fallback, fresh paired recovery after failure, hide and Back with late completion, explicit reconnect, sleep expiry during admission and the saved output container. All provider data, input, elapsed time and storage used for these checks were simulated.

## Next agent

The last author checkpoint is the passing focused and full suites on the Xtream recovery correction, with staged ownership, whitespace and sensitive-data checks. Review the new commit against `0b3aa35c0585374e0af90d2bc3b438162d9281cf` and repeat the isolated default and scoped builds for the exact candidate. Record combined verification and the stable Xtream prerequisite before assigned T14 work. The correction SHA is supplied separately.
