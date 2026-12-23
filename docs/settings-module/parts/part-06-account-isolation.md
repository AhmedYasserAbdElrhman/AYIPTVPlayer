# Part 06 — Account identity, migration and playback references

## Status and provenance

**VERIFIED at staged review · 23 December 2026.** [T6](../../superpowers/plans/2026-12-21-player-settings.md#work) builds on the [T1 Settings core](part-01-core.md) and [T0 baseline](part-00-baseline.md). The approved worktree is `/Users/ahmadyasser/Documents/AYIPTVPlayer-settings/parts/06-account-isolation`. Its branch is `codex/settings-part-06-account-isolation` and its approved integration parent is `06ba04d2d2f12d15f11fde2158b8877aab60bf6e`. [Execution and gate rules](../../superpowers/plans/2026-12-21-player-settings-execution-prompt.md)

Model and reasoning assignments are `account_author_sol` gpt-6.2-sol medium, `account_reviewer_sol` gpt-6.2-sol high. Model escalation none. Token and cost figures unavailable.

## Scope and outcomes

T6 supplies account identity and verified startup, scoped history, progress, favourites, subscriptions and episode results, plus playback references and suspension recovery. In the production entry point, `new App()` supplies no account scope. Candidate validation, credential publication, redacted diagnostics, ephemeral navigation and stale-work guards are shared with production. Scoped persistence, legacy collection migration and the Settings bridge activate only with explicit composition.

The combined T6/T11a gate owns retention deadlines, durable transitions, expiry and purge. The synthetic scope uses a permissive lifecycle port to exercise the integration. No retention cases close here.

## Implementation and contracts

- [XtreamAuth](../../../src/api/XtreamAuth.js), [XtreamClient](../../../src/api/XtreamClient.js), [Router](../../../src/api/router.js) and [SettingsStorage](../../../src/config/SettingsStorage.js) authenticate a separate candidate. New login stages credential encryption, checks the invocation, active persisted snapshot and storage revision, persists once, then publishes the connection in the same document. A previous save cannot overwrite it. Ordinary restore reads the existing v2 credential envelope. Existing v1 credentials upgrade once on load. Malformed, unreadable and future settings block replacement. A scope requires an exact username in the authenticated response and uses the verified, normalized request origin. No Xtream response field supplies a trusted stable provider alias here. Same-origin checking rejects a moved JSON authentication response.
- [AccountScope](../../../src/services/AccountScope.js) takes a Web Storage-compatible adapter, `issueId()`, async `protect()` and `unprotect()` ports, migration adapter, optional legacy preference proof and T1 options, and a synchronous `isEligible(session)` lifecycle check. The directory key is `iptv_account_directory`. Its v1 records pair opaque owner, style and source IDs with a protected origin and case-sensitive username association that also binds the three IDs. Password rotation preserves identity. Scheme and non-default port differences stay separate. Use an unpredictable ID issuer and a device-provisioned secret with authenticated protection. Synthetic tests use isolated fake protectors. Reusable login data remains in the existing credential adapter.
- A binding captures the owner, style, source, generation and a per-activation opaque ID. Eligibility is checked on the complete binding before migration and again at credential publication. Ordinary restore of the same active envelope reuses its binding for suspension recovery. Every scoped read and write rechecks persisted eligibility. Pending authentication, page and task callbacks use a request or connection guard. Login and Splash cancel only their own request and redirect overlay on teardown. Account publication resets catalogue, EPG, image and navigation state. WebOS history carries page, navigation marker and entry ID. Details payloads and Back focus stay in the document. A bound Settings bridge rechecks the captured full session when T1 presents its owner/style/generation copy. Bridge initialization precedes authenticated content.
- [AccountMigration](../../../src/services/AccountMigration.js) and [ScopedAccountData](../../../src/services/ScopedAccountData.js) use `iptv_account_upgrade.<ownerId>` and `iptv_account_data.<ownerId>`. The journal stages sanitized v1 collections with digests of the exact legacy records eligible for retirement. It verifies the journal, promotes the scoped snapshot, byte-checks the installed IDs and contents, retires unchanged proven originals and verifies removal. A pending journal blocks scoped reads and writes. Stable scoped records carry owner, source and revision. A failed collection read blocks read-modify-write. Storage failures preserve durable collections without dropping existing items for space.
- Only verified startup of the saved legacy connection can begin an upgrade. A history entry requires an exact matching legacy playback URL and a compatible stored ID when present. Duplicate canonical IDs preserve the furthest verified episode and block retirement of the ambiguous originals. Progress, favourites and notifications require a separate exact key ownership proof through `proveLegacyKey({ session, key, raw })`. Unproved or changed records remain in their original keys and inaccessible from bound services. T1 legacy appearance and language require a validated `legacyPreferences(binding, ui)` result. `Settings.init()` alone cannot prove ownership of shared UI values. A legacy suspension marker requires independent proof to retire. Its unbound replay state is never restored by the scoped path. No credential-containing legacy backups are created.
- [PlaybackReference](../../../src/services/PlaybackReference.js) stores owner/source, media type, numeric IDs, and a validated extension. Episodes include series and season. History playback reconstructs URLs in memory under the current connection. Scoped persistence strips artwork links, bounds display text and discards path and search inputs from suspension markers. A scoped marker uses `iptv_suspended_playback.<ownerId>`, expires at 30 minutes, consumes once, and checks the activation plus its exact history and captured playback references. The active container must agree with the durable history for standalone recovery. Scoped Live TV retains the checked reference in memory during catalogue load, supports a second suspension before tuning, and refuses a catalogue entry with a different container. Replaying an earlier episode preserves the furthest episode for Continue. Posters and missing metadata never gate recovery. Ordinary legacy resume and Back behavior remain covered by their existing tests.

## Side effects and integration

Splash and Login exercise the same verified authentication path. Home, Media Details, Movies, Series, Live TV, Player and episode checks use the account guard where work can outlive its owner. The four private services use their scoped adapters only while explicitly composed. Without the new scope, logout records a minimal durable intent before clearing credentials, then retires only the existing account keys. Credential-removal denial leaves active records intact and surfaces feedback on Home when credential preservation is confirmed. An incomplete cleanup after credential removal blocks startup and sign-in until verified retry completes. A failed read or unknown marker blocks access without authorizing cleanup. Unrelated storage keys are preserved.

Before enabling the scope, withholding this part leaves shared records readable by the previous compatible application. After scope activation, preserve scoped data and repair forward with a compatible reader. A return to an unscoped reader can expose quarantined data and cannot safely resolve private records.

The storage transaction and request coordination cover one application document. Cross-document write races, storage durability after actual power loss, memory use on LG, and hardware-backed protection remain unverified. Ambiguous legacy remnants may still contain signed or credential-bearing strings in their original location. Resolve them before confirmed scoped sign-out. Loading scoped records and verifying durable state uses synchronous Web Storage. Measure that cost on the supported device before activation.

## Verification and review

**AUTOMATED · Node v20.12.2** — The Orchestrator independently repeated the focused and full runs. All 177 baseline tests and 20 additions passed, with zero skips or cancellations. Staged whitespace checks passed.

| Command | Passed |
| --- | ---: |
| `node --test tests/AccountIsolation.test.js tests/HistoryMigration.test.js tests/Startup.test.js tests/PlaybackRecovery.test.js tests/MediaDetails.test.js tests/LiveTVRecovery.test.js tests/PlayerPage.test.js tests/ImageCache.test.js tests/VideoPlayer.test.js` | 100/100 |
| `node --test tests/*.test.js` | 197/197 |
| Settings core contracts, architecture, preferences and storage | 50/50 |
| Home and VirtualList | 33/33 |
| Player, VideoPlayer, Live TV recovery and playback recovery | 64/64 |
| Startup, Home catalogue, recent cards, catalogue, image cache and Media Details | 42/42 |

**SIMULATED** — Fixtures cover matching usernames across origins, port/scheme and username case, password rotation, colliding media IDs, verified Settings bridge reads/writes, failed login, one-time credential upgrade, quota and denial, older credential writes, unmatched ownership, interruption before and after install, damaged installed migration data, delayed requests and artwork, Back state, and replay independent of Continue. All evidence uses synthetic data.

The first independent review requested the following corrections. Each behavioral gap was reproduced by a failing synthetic test. The focused and full retests above passed after the fixes.

| Severity | Correction |
| --- | --- |
| High | Require eligibility of the complete candidate binding before migration and at publication, including after asynchronous work. A denied candidate preserves the active credentials and bridge. |
| High | Preserve existing records when credential removal is denied. A verified legacy cleanup intent survives collection denial and blocks re-entry until cleanup completes. Access denial and unknown markers cannot authorize deletion. |
| Medium | Abort stale redirect overlays and ignore messages from a superseded iframe. |
| Medium | Reject a suspension marker if the actual scoped media reference differs from the durable history container after a failed write. |
| Medium | Quarantine conflicting or duplicate canonical history IDs and preserve the furthest verified episode. |

The second review reproduced two Medium issues. Scoped Live TV now retains ownership and container proof through a pending tune, repeated suspension and catalogue completion. Page teardown now aborts its own redirect even without a replacement request. Both synthetic regressions failed before the fixes and passed on the final focused run.

`account_reviewer_sol` approved the final staged source and tests with SHA-256 `f7d938d2330544c8648a1e2a0f00b01dc2bf1a41f26628a1ea70fa8a37d3c057`. The approval covers the regression fixes above.

**AUTOMATED · build** — In an isolated temporary copy of the staged inputs, the Orchestrator reused installed Vite 6.4.1 and passed `npm run build` with 69 modules, 222.07 kB of app JS and 45.07 kB of CSS. QA verified relative assets and CSS, the IIFE, nine bundled templates, asset copies, bundled JS syntax, and the standalone Settings bridge.

**UNVERIFIED** — Physical LG behavior, network operation, deployment, personal storage, and retention. Commit and integration records are maintained separately by the Orchestrator.

## Next agent

After T6 is integrated, compose T11a with the same storage instance for credential, lifecycle and scoped services. Provide real protected matching, a source of opaque IDs and an authenticated lifecycle eligibility check. Keep the scope argument unset in the production App entry until combined approval. Replace partial sign-out steps with the durable teardown order, including clearing markers and navigation, removing credentials, invalidating generations, and disposing the bridge before retiring the confirmed appearance. A legacy quarantined record must never become visible solely because a new user has signed in.

Verify expiry handling before any scoped read or credential restore. Exercise 336-hour return, purge, interruption and rollback alongside T6 startup, migration, collision, replay and full-build checks on the combined candidate. Preserving originals under quota and access denial remains required. The Orchestrator records the exact reviewed T6 commit and integration result.
