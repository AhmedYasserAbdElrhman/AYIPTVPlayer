# Part 11a — Account retention and appearance transfer

## Status and provenance

**Candidate · 23 December 2026.** Branch `codex/settings-part-11a-retention`. Approved integration parent `6955309af97f871bb23031fe0e29b7a8aef20969`. The parent integrates [T1 Settings core](part-01-core.md) and [T6 account isolation](part-06-account-isolation.md). [Lifecycle and transfer requirements](../../superpowers/plans/2026-12-21-player-settings.md#7-account-lifecycle-and-appearance-ownership)

Routing — `retention_author` gpt-6.2-sol medium, `retention_review` gpt-6.2-sol high, no escalation, usage unavailable.

## Scope and outcomes

This part supplies the section 7 lifecycle, Home sign-out safety and the underlying U02–U05 ownership, expiry, and appearance-copy contracts. The signed-out owner has 336 hours from confirmation to verify the same origin and username. A verified return before expiry restores that owner's original appearance and private collections. At the deadline the app denies recovery and begins owner-scoped cleanup. A successful recipient copy survives donor cleanup.

Home defaults to Cancel. The retention warning shows a local deadline and asks for confirmation again if its displayed deadline changes. Cancel and Back return to Sign out. After a durable intent, a storage failure leaves the app in neutral Login and blocks credential restoration until cleanup can resume. Home and Login display redacted storage feedback. The existing unscoped mode retains targeted legacy cleanup and uses its own confirmation wording.

T11b owns Settings sign-out UI, anonymous sample cards, first-visit availability, Later and dismissal, and visual progress and errors. T11c owns privacy, selective erasure and H01–H05. This delivery does not close those UI or privacy cases.

## Implementation and contracts

- [Retention policy](../../../src/settings/domain/retentionPolicy.js) accepts a clock in epoch milliseconds. `retentionDeadline(T)` returns `T + 1_209_600_000` or null for invalid input. At `now >= deadline` the original is unavailable. While `now < logoutAt`, the app withholds restoration and expiry purging. Expiry uses absolute time, with local formatting only for the prompt.
- [AccountRetention](../../../src/settings/application/AccountRetention.js) uses a synchronous injected port. `begin(session)` writes and verifies the `signing-out` intent. `recover()` verifies credential deletion and removal of the owner's suspension marker, then changes the state to `retained`. Expiry writes `deleting` before deleting. A failed scoped purge can return `{ ok: true, pendingPurge: true }` while the donor remains ineligible and other owners can operate. An unreadable or interrupted sign-out journal returns `retention-unavailable` and blocks entry. `admit(session)` returns a one-use currentness and activation claim for verified authentication. The claim checks the exact old record and current time before cancelling this owner's previous deadline. An old activation may not auto-enter a signed-out owner.
- [DataActions](../../../src/integrations/settings/DataActions.js) uses `iptv_account_retention` schema 1 with opaque owner, style, source and activation IDs, generation, logout time, deadline and state. The journal carries no credential envelope, identity text or style contents. Purge checks the directory's owner/source/style address and the applicable installed records. It removes that owner's account collections, migration journal, preferences, original appearance and recovery marker. The directory association is removed last after verifying the scoped keys. Failed, corrupt or newer records stay quarantined for retry. There is no origin-wide delete.
- [RetainedAccountScope](../../../src/services/RetainedAccountScope.js) is the App composition. It combines the T6 directory, scoped migration, T1 catalogue and verified bridge with `createAccountRetention`. [OwnerProtection](../../../src/integrations/settings/OwnerProtection.js) uses a device-local, nonextractable AES-GCM key held as a CryptoKey in IndexedDB and random IDs and nonces from Web Crypto. A missing or unreadable key with existing associations fails closed. The password is used only by the existing active authentication path. Tests inject a fake key store and use Node Web Crypto. Use the same localStorage instance for credentials, scoped preferences and account records.
- [XtreamAuth](../../../src/api/XtreamAuth.js), [SettingsStorage](../../../src/config/SettingsStorage.js) and [AccountScope](../../../src/services/AccountScope.js) perform verified association resolution after authentication and expiry checks. They recheck the claim at migration and publication. Scoped sign-out also invalidates request generations, account bindings and bridge state, clears credential memory, aborts catalogue requests and invalidates images and navigation through the existing connection-change path. [Splash](../../../src/pages/splash/SplashPage.js), [Login](../../../src/pages/login/login.js) and [App](../../../src/main.js) run recovery before automatic credential use, before login, during foreground activation and at the nearest deadline. A retryable deletion is revisited on a timer while the app is running.
- [AppearanceLibrary](../../../src/settings/application/AppearanceLibrary.js) is exposed only by the authenticated [Settings bridge](../../../src/integrations/settings/SettingsBridge.js) with retention enabled. `list()` returns anonymous ephemeral `{id,label}` cards for eligible customized sources. `preview(id)` returns an immutable sample value object. `currentPreview()` revalidates the source, and `onPreviewClosed(callback)` subscribes to cancellation or expiry. `cancel()` clears sample state. `copy()` submits a serialized replacement to the recipient's T1 appearance writer. The writer rechecks recipient revision, generation, source retention activation and deadline, and donor appearance revision at the durable write. `undo()` restores the previous recipient values while that copy revision remains current. No donor link is written. Copy results use standard Settings outcomes including `revision` and `effectStatus`. A rejected durable write leaves the recipient unchanged. A rejected app effect follows T1's existing rollback and retry contract for the effective view.
- [Appearance policy](../../../src/settings/domain/appearancePolicy.js) contains an exact allowlist for A01–A09 and B03. A field needs an appearance-owned definition, catalogue validation and a supported choice. In the supplied production composition only high contrast has an active consumer. T3 must add concrete supported definitions and verify each new transfer field. A preview renders only a neutral sample and clears without modifying the recipient's live settings.

## Side effects and integration

`RETENTION_ENABLED` in App remains false. The opt-in factory writes an explicit scoped-mode marker before doing scoped work. The current application refuses to start legacy authentication against a previously opted-in store. After activation, use a compatible repair-forward reader. A build predating the marker must not run against an activated store.

The migration gate permits only proven legacy retirement. Unresolved shared collection keys block scoped activation and sign-out. Keep the feature gated for any upgrade path that has ambiguous legacy remnants until a verified disposition exists. Home's fallback high-contrast control still writes the active T1 bridge in scoped mode. All legacy shared service access stays behind the unscoped mode.

Storage and request serialization cover one app document. IndexedDB key persistence, device storage denial and power-loss durability require checks on the supported LG. If the app is off, access is denied when it next runs and deletion is attempted then. No trustworthy external time source is available. Full activation and scoped rollback have no hardware or deployment evidence in this part.

## Verification and review

**AUTOMATED · Node v20.12.2** — Initial contract tests failed on the missing retention and copy API, then passed on implementation. The focused combined command passed 87/87 and the full `node --test tests/*.test.js` passed 207/207 against the 197/197 input baseline. Zero skips or cancellations.

```sh
node --test tests/AccountRetention.test.js tests/AppearanceLibrary.test.js tests/SettingsArchitecture.test.js tests/SettingsContracts.test.js tests/Preferences.test.js tests/PreferencesStorage.test.js tests/AccountIsolation.test.js tests/HistoryMigration.test.js tests/Startup.test.js tests/HomePage.test.js
node --test tests/*.test.js
```

**SIMULATED** — Coverage includes early and exact-boundary return, sign-in verification spanning expiry, failed sign-in, stale activation and missing association key, copy and guarded undo, source revision and recipient changes, donor expiry during preview and queued copy, credential-removal denial, restart before credential use, and purge failure across offline startup with another owner's credential envelope and confirmed copy preserved. Existing tests cover T6 ownership collision, storage quota, migration, private service guards and ordinary playback recovery.

**UNVERIFIED** — Independent review, isolated build and integration QA belong to the Orchestrator. Device performance and real storage, key persistence, remote interaction, playback and release remain pending. No TV, network or real account verification was performed.

## Next agent

Review the candidate source and exact test evidence before the combined gate. Verify the packaged application separately in the isolated build workspace. Keep the production flag false until combined approval and supported-device evidence. For T11b, reuse the authenticated bridge's library and the App's existing sign-out event and command. Subscribe to preview closure while the page is mounted, render a fictional sample, and dispose the subscription on teardown. Store offer behavior with the recipient's preferences when its product UI is implemented. Use the existing local deadline policy and default-Cancel confirmation for the Settings entry point.

The candidate SHA is reported separately to the Orchestrator.
