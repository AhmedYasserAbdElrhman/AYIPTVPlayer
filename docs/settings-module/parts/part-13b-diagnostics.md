# Part 13b — Network, cache and diagnostics

## Status and provenance

Author candidate, 24 December 2026. Branch `codex/settings-part-13b-diagnostics` starts at `f0e8c5564e1c61ae931758fcbbe1d774e0436824` with an approved 473-test baseline. Dependencies are [06 account isolation](part-06-account-isolation.md) at `6955309`, [13a account summary](part-13a-account-summary.md) at `2cf1199`, and [10 Guide and episode checks](part-10-guide.md) at the approved base. Author `diagnostics_author` gpt-6.2-sol medium. Reviewer `diagnostics_review` gpt-6.2-sol high. No model escalation. Usage unavailable.

## Scope and outcomes

| Case | Behavior and application |
| --- | --- |
| C01 · API timeout | `network.apiTimeoutSeconds` moves the existing 10-second default into scoped Settings and offers 20 and 30 seconds. An ordinary provider API request snapshots it at start, and its timer covers initial response arrival per attempt. |
| C02 · API retries | `network.apiRetries` keeps two retries as the default and offers zero and one. The same request uses the saved value throughout. Client errors and cancellation end the request. Candidate and saved-account verification use the existing authentication policy. |
| C03 · Catalogue freshness | `catalogue.refresh` keeps Session as the default and offers 6 or 24 hours on use and Manual. Session and Manual reuse the complete in-memory list and categories indefinitely within the session. Manual refresh explicitly reloads a selected Live TV, Movies or Series catalogue and its categories. Each successful complete response replaces its own snapshot. A failed refresh retains that snapshot, and failed automatic reads may fall back to the last successful data except on access denial. |
| C04 · Clear cache | A confirmation lists images, catalogues, guide or all app caches and explains the possible bandwidth cost. The selected cache owners invalidate current work before late data can publish. Cache clearing operates on memory. |
| C05 · Test connection | One explicit testing action sends one provider API request. It reports a classified result, elapsed duration and local observation time. Back, hiding or page teardown cancel an active probe. |
| C06 · About | Shows the package version, platform, platform generation where runtime device metadata supplies it, enabled features and a coarse size estimate of active-owner persisted values. Missing data displays as unavailable. |
| C07 · Local support report | Projects build version, platform, generation and the latest test result and timings during the current Settings visit. Opening About or the report is a local read. The report stays in the application. |

## Implementation and contracts

- [Definitions](../../../src/settings/domain/definitions.js) add three account preferences and register the actual consumers in [App composition](../../../src/main.js). They use the existing revisioned writes, account reset and independent account ownership. Appearance transfer excludes account choices. The effective value changes on commit and the next API invocation or catalogue read consumes it. No schema upgrade or preexisting setting rewrite is required.
- [NetworkPreferences](../../../src/services/NetworkPreferences.js) resolves bounded values from the active bridge on use, after account initialization. [XtreamClient](../../../src/api/XtreamClient.js) snapshots timeout and attempts for an ordinary request. The existing ISP redirect and authentication-request lifetime guards remain applicable.
- [Catalogue loader](../../../src/api/loadCatalogue.js) shares pending provider-fresh transfers among compatible reads and requires an array before publication. It uses [Cache](../../../src/utils/cache.js) and [cacheHelpers](../../../src/utils/cacheHelpers.js) for lookup age and publication. Completed lists keep an explicit Infinity lifetime in memory so an expired snapshot is available on eligible read failure. The dynamic read window expires at its exact finite boundary. [Live](../../../src/api/LiveService.js), [VOD](../../../src/api/VodService.js) and [series](../../../src/api/SeriesService.js) use the loader. Filtered and detail reads retain the existing short cache duration.
- Live playback admission bypasses warm data, while its compatible in-flight full Live catalogue requests can be shared because those transfers bypass the HTTP cache. Archive and episode eligibility still use their fresh, separate provider access reads. Explicit refresh and time-based on-use catalogue reads bypass browser HTTP cache where the scoped policy applies. Complete arrays retain the incremental parser.
- Cache clear detaches pending catalogue requests, aborts their transfers and rejects invalidated completion. [Guide](../../../src/api/EpgService.js) advances its epoch and aborts detached requests. [Image cache](../../../src/utils/ImageCache.js) detaches subscribers and transfers, revokes owned object URLs and discards invalidated completions.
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

**UNVERIFIED.** Independent review and both isolated builds are assigned to the Orchestrator. Browser layout, physical LG webOS and provider behavior, timing on hardware and direct MPEG-TS remain outside this candidate's evidence. No network, real data or TV were used.

## Next agent

The last author checkpoint is the green focused and full Node suites, source whitespace and staged scope and sensitive-data verification. Review the exact author commit against the approved integration base. Check cache generation and fresh admission together, probe ownership and Back, and then verify the default and scoped package builds. The author regression preserves Xtream's startup, auth restore, media access, catalogue publication, episode and Guide paths in synthetic runs. Record combined integration verification and the stable Xtream prerequisite before starting assigned T14 work. The author commit SHA is supplied separately.
