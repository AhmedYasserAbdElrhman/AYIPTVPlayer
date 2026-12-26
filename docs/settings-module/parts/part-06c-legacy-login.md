# Part 06c — Legacy login and watch history

## Status and provenance

Corrected author candidate, 2026-12-26. Author `migration_author`, gpt-6.2-sol medium. Assigned reviewer `migration_review`, gpt-6.2-sol high. Usage unavailable. No model escalation. Branch `codex/settings-part-06c-legacy-login` starts at approved integration commit `a115f53dc43bf65f0b6568d3d72e1b3e0cdcc0c5`. This T6 correction follows [06a](part-06a-legacy-recovery.md) and [06b](part-06b-integration-corrections.md).

## Scope and outcomes

Splash previously stopped at Login after a proved pending repair encountered shared favorites with unsupported artwork, shared progress, episode subscriptions and an unscoped suspension marker. In the synthetic incident, the pending repair merged 50 installed and 50 current watches with 16 overlaps. Splash now opens the original verified account with all 84 unique watches and preserves each companion slot byte for byte. The owner can add and replay watches, restart, and retry through Login with the same credentials after failed startup authentication.

## Implementation and contracts

- [Account migration](../../../src/services/AccountMigration.js) extends a preexisting, history-only retirement journal after validating its exact installed base or already installed snapshot, checking recording permission and reproving current playback URLs. It verifies the reconciled history before retiring the shared history slot. It stores protected evidence tied to the exact credential ciphertext, owner, source, repair revision, sanitized history, legacy retirement digest and companion slot digests. The existing [owner protection composition](../../../src/services/RetainedAccountScope.js) protects only this evidence. Favorites, progress, subscriptions and the suspension marker remain isolated in their original slots and are never claimed by a matching identifier. Corrupt or duplicate JSON and missing live proof before a new exception block admission. A protected journal already installed by this version can resume after verified history retirement.
- [Authentication](../../../src/api/XtreamAuth.js) accepts the exception only for verified startup, an unchanged unbound retry or an inactive bound profile verified against the exact loaded credentials. [Settings storage](../../../src/config/SettingsStorage.js) checks the unchanged envelope and retention before and after reopening those credentials. [Settings](../../../src/config/settings.js) can apply the verified connection in memory while keeping the original encrypted envelope and activation. A different owner, different password, active-session replacement or changed quarantine bytes follow the existing recovery and safety gates. Credential clearing and local erase still require the existing strict legacy checks.
- [Scoped account data](../../../src/services/ScopedAccountData.js) preserves the retention marker for a verified migrated history larger than 50. The [History service](../../../src/services/WatchHistoryService.js) preserves the full migrated set and subsequent writes, including after explicit removals reduce the count to 50. Recent reads still default to 50. Ordinary scoped and older shared histories retain their progress-prioritized limit. Failed storage writes report failure with the prior persisted history intact.

## Side effects and integration

The protected exception is limited to the original verified profile and exact companion bytes. Startup with newly ambiguous history or stale evidence alongside unsafe shared data requires recovery. An older journal with no live legacy history and no protected evidence cannot establish the exception, even if its snapshot is installed. The ordinary app entry point already requires scoped mode on upgraded storage before Splash can authenticate. Existing active scoped readers resolve only scoped data. Activation and integration stay with the Orchestrator.

## Verification and review

**AUTOMATED AND SIMULATED.** The supplied integration baseline passed 599/599. The new 84-watch test failed via real Splash and authentication with the redacted legacy recovery error. The manual bound retry also failed before its correction. Node v20.12.2 passed 164/164 focused and 619/619 full tests with zero failures, cancellations or skips. Coverage includes 84 to 140 watches, 51-watch replay, ordinary 50-watch retention, history lookup past the recent window, explicit removal, quota denial, automatic and manual restart, unauthorized owner and ciphertext, unsafe teardown, and interruptions at snapshot write, retirement, journal cleanup and credential binding. Other tests preserve the originals under missing and mixed history, malformed and duplicate companion JSON, changed companion bytes, and recording denial.

```sh
node --test tests/AccountRetention.test.js tests/HistoryMigration.test.js tests/Startup.test.js tests/ViewingPrivacy.test.js tests/AccountIsolation.test.js tests/SettingsArchitecture.test.js tests/SourceIsolation.test.js tests/PlaybackRecovery.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**INDEPENDENT REVIEW.** The reviewer confirmed that Privacy enumerates 84 and then 85 records while recent display remains capped at 50. The reviewer also found that a settled proof still blocked the owner after legitimate companion cleanup and scoped sign-out. This could keep retained history inaccessible until expiry. Synthetic retained return one millisecond before expiry, Splash restart and manual Login after provider denial all failed on `eca6de47cd71abcada5523e65666b842f2a6ee04` and passed after the correction. Settled evidence is inert when all shared data independently passes the ordinary strict gate. An unsettled binding still requires exact evidence. The corrected tests preserve all 85 watches, the oversized history marker and the original scoped record, and verify that a successful return cancels expiry.

**BROWSER AND AUTOMATED, PREVIOUS CANDIDATE.** The Orchestrator verified 614/614 tests and all three isolated builds on `eca6de47cd71abcada5523e65666b842f2a6ee04`. Two synthetic headless Chrome profiles followed the same upgrade sequence from `ff87a87` to `a115f53`, the candidate and restart. One used movies and the other mixed Live, episodes and movies. Both reproduced the 84-watch pending repair, recovered Login and kept watch 85 after restart. Both preserved the original credential envelope and the 17 favorites, 514 progress entries, 3 subscriptions and unscoped suspension bytes while scoped views kept the companions isolated.

**UNVERIFIED, CORRECTED CANDIDATE.** Independent re-review, Orchestrator builds and browser checks remain pending. Tests simulate failures in one application document. Concurrent document writes, physical power-loss durability and device performance remain unverified. Verification used synthetic accounts and a fake provider. Physical TV, deployment and real account behavior were outside this assignment.

## Next agent

Independently review the exact committed candidate against the approved parent. Start with retained return, Splash and manual Login after companion resolution. Verify that ordinary admission never authenticates with changed unsafe bytes and an unsettled upgrade still rejects changed companion slots. Then rerun the isolated default, Settings-only and combined builds and repeat the cross-version browser checks. The author reports the candidate SHA separately.
