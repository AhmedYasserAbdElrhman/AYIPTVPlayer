# Part 06h — Legacy companion ownership

## Status and provenance

Corrected author candidate based on integration `da1c0bd01b1b79e89fbc3a039043ff59b012c62f` on `codex/settings-part-06h-legacy-ownership`. Author `migration_author`, gpt-6.2-sol medium. Assigned reviewer `migration_review`, gpt-6.2-sol high. Usage unavailable. No model escalation. This handoff supersedes the original 06f playback-position confirmation flow and follows [06c](part-06c-legacy-login.md) and [06e](part-06e-episode-notifications.md).

## Scope and behavior

LM-01. On the first 84-watch repair, the previous code could import unclaimed favourites and followed series from shared storage. A synthetic second provider with a matching username and colliding IDs reproduced both disclosure and a provider request for the unclaimed follows. The protected history repair identifies which account may receive an offer. The viewer must explicitly attest sole ownership of every record in each offered category for the current account and provider.

Home offers positions, favourites and follows independently in English and Arabic. Both the ownership dialog and the separate Restore dialog start on Later. Later or Back skips that category. The prompts contain no titles or account identifiers. Original shared records stay intact and hidden. Existing recovery markers suppress repeat offers.

## Implementation and contracts

[AccountMigration](../../../src/services/AccountMigration.js) keeps offers in the authenticated session and rechecks ownership, protected evidence and exact shared bytes. Confirmation checks the active provider and privacy, preserves newer scoped values, and saves each category and its recovery marker in one verified write. Scoped readers and episode checks use only confirmed data. The prior episode-check Off value enters scoped storage on approval and becomes the Settings reset default in the same session. Turning checks on writes a normal scoped preference, while Reset returns to Off before and after restart. Follow recovery notifies the scheduler once after the verified commit and before Home's dialog closes. The scheduler still checks visibility before making requests. A successful progress completion or clear invalidates an open offer even when its collection bytes stay equal. Confirmation recomputes eligible ages and leaves the marker unset if all additions have expired. Unrelated episode result writes can continue while a progress offer is open.

## Side effects and limits

Protected history recovery keeps 84 watches plus later additions. Existing [Home artwork caching](part-09a-home-artwork-cache.md) applies to scoped rows. When ownership is uncertain or data was mixed, the viewer can defer and leave the records isolated. A position cleared or completed before the current offer can reappear if the viewer chooses Restore. Unsafe companion bytes still block credential-clearing sign-out and local erase. Previously recovered profiles keep their existing scoped records and markers.

## Verification and review

**AUTOMATED.** The 06g draft at `2226551` passed 315/315 focused and 686/686 full tests. The first 06h candidate `3aff06ad93e507ad20ffc5b63edd99f2b36a390c` passed 441/441 focused, 687/687 full tests and all three isolated builds in Orchestrator verification. That candidate's independent review confirmed isolation, progress-write invalidation and expiration, and reproduced two regressions. Enabling checks in the same session rewrote the imported Off default, and backgrounding before popstate skipped the scheduler notification. Both regressions failed before the correction and now pass. Node v20.12.2 passed 372/372 focused and 688/688 full tests on the corrected worktree.

```sh
node --test tests/AccountRetention.test.js tests/HistoryMigration.test.js tests/HomePage.test.js tests/HomeCatalogue.test.js tests/EpisodePreferences.test.js tests/SettingsPage.test.js tests/PlaybackPreferences.test.js tests/PlayerPage.test.js tests/ViewingPrivacy.test.js tests/SourceIsolation.test.js tests/SettingsArchitecture.test.js tests/Preferences.test.js tests/SettingsContracts.test.js tests/SettingsAccountFlow.test.js tests/PreferencesStorage.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**BROWSER, PREVIOUS CANDIDATE.** The Orchestrator verified mixed content, all-defer and previously recovered upgrades in isolated Chrome on `3aff06a`. Earlier draft verification restored 40 positions, 17 favourites and 3 follows through separate approvals, kept 85 watches after restart and preserved the shared originals. Review and repeat verification of the corrected candidate are pending.

**UNVERIFIED.** Exact-candidate independent review and isolated builds remain pending. The author used synthetic data and no device, real account or deployment. Earlier LG evidence pertains to the separate 06f playback-position fix.

## Next agent

Independently review the exact candidate, including the same-session Off default and Reset after explicit On, restart, and committing a follow confirmation immediately before backgrounding. The Orchestrator owns the three isolated builds, cross-version browser checks and integration.
