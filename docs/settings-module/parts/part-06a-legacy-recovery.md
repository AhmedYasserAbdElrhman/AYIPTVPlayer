# Part 06a — Verified legacy recovery

## Status and provenance

Author candidate based on `ff87a87ba730c7effa4542b81372fc48548b6789` on `codex/settings-part-06a-legacy-recovery`. Author `legacy_author` gpt-6.2-sol medium. Assigned reviewer `legacy_review` gpt-6.2-sol high. No escalation. Usage unavailable.

This is an integration-blocking correction to [T6 account isolation](part-06-account-isolation.md) and [T11a retention](part-11a-retention.md). [T11c privacy](part-11c-privacy.md) and [T14 playlists](part-14-playlists.md) continue to use their existing owner and source scopes. No new settings, storage dependencies or feature flag changes.

## Scope and outcomes

The former upgrade verified the saved provider account, moved its proven URL-based history into the scoped slot, and then refused to sign in because a shared favorites or progress key remained. On restart the older reader could still show shared favorites, while the migrated history was visible only to a scoped reader the app could no longer reach.

The corrected Splash sign-in exposes the verified owner's sanitized history through the normal History reader. A same-owner retry while the original v2 envelope remains unbound can preserve the exact encrypted credentials. An interrupted first revision can receive additional verified history from the older reader. Scoped sign-out and local erase continue with recognized secret-free legacy records quarantined and leave those shared bytes untouched. Scoped views never expose or claim the quarantined favorites or progress.

## Implementation and contracts

- [Migration](../../../src/services/AccountMigration.js) only accepts exact playback-reference proof for verified legacy identity and source. A repair compares the existing first revision and the original history snapshot against a journal before storing revision 2. Existing entries and independent collections are preserved. Only additional canonical IDs are merged. A stopped or revoked attempt cannot publish, and a changed legacy key cannot be retired using an older digest.
- [Account state](../../../src/api/XtreamAuth.js) checks protected binding, retention admission, quarantine safety and recording preferences before publication. The same verified password can bind the exact loaded encrypted envelope during manual retry. Authenticated password changes keep the existing credential-save path and cannot prove history URLs carrying a different password. Later scoped revisions and Save neither or Progress only prevent legacy history from being reintroduced. The existing retention journal continues to block obsolete unbound credentials after its final record is purged.
- Quarantine recognizes defined field layouts for shared favorites, progress, URL-free legacy history and empty notification state. Favorites accept numeric legacy IDs and usual typed IDs. Progress uses the existing position, duration and timestamp representation. Thumbnail exceptions require a tightly constrained HTTPS TMDB static image path without user info, query or fragment. Unknown formats, provider artwork URLs, signed URLs, unproven playback URLs and legacy suspension metadata require recovery before admission. A mixed URL-bearing history batch and its companion collections remain intact. The guarded retained-account migration checks these conditions before publishing a new snapshot or retiring any legacy key.
- [Login](../../../src/pages/login/AuthErrorMapper.js) distinguishes redacted legacy recovery feedback from retryable storage failure. It displays the recovery result from automatic startup and avoids prefilling saved authentication fields on that path.

## Side effects and integration

Compatible with already staged revision-1 journals and the revision-1 snapshots left by the failed upgrade. A repair journal adds the exact base digest and produces an ordinary scoped account record at revision 2. No shared favorites or progress are merged based on matching IDs, names or timestamps. Later use of an older reader against an activated store remains unsupported. One-document verification covers injected interruption and storage denial. Simultaneous writers across documents and physical power-loss durability remain unverified.

A blocked upgrade retains the original shared bytes, including verified history in an unresolved mixed batch. Recovering arbitrary provider thumbnail URLs, malformed or unknown records, and obsolete unbound credentials after a retention lifecycle requires deliberate recovery because the current app cannot safely authorize or remove those bytes. This candidate offers localized guidance without exposing paths, provider identities or credentials.

## Verification and review

**SIMULATED AND AUTOMATED.** The fresh legacy Splash, manual retry and expiry regressions first failed against the defective behavior. The focused run passed 69/69 and the full suite passed 572/572, with zero failures, cancellations or skips. The lifecycle cases use synthetic storage and a fake provider. It covered restart, the unchanged ciphertext, differently hosted accounts using the same username, writes from an older reader, denied retirement and renewed authentication, same-owner return, safe quarantine through expiry and erase, mixed and unsafe records, redacted Login, and protection against reopening deleted or disallowed history.

```sh
node --test tests/AccountRetention.test.js tests/HistoryMigration.test.js tests/Startup.test.js tests/ViewingPrivacy.test.js tests/AccountIsolation.test.js tests/SettingsArchitecture.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**UNVERIFIED.** Exact independent review and isolated default, Settings-only and combined builds belong to the Orchestrator and reviewer. No TV, real provider, real account or deployment was used.

## Next agent

Independently review the exact committed candidate with particular attention to the journal resume protocol, quarantine parsing, credential binding and expiry. Run all three isolated builds and the applicable integration regressions. The author reports the candidate SHA separately.
