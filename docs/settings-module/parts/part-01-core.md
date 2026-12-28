# Part 01 — Settings core

## Status and provenance

**VERIFIED at staged review · 22 December 2026.** Author `core_author`. Reviewer `independent_reviewer`. The approved [T1 assignment](../../superpowers/plans/2026-12-21-player-settings.md#work) uses `codex/settings-part-01-core` at `/Users/ahmadyasser/Documents/AYIPTVPlayer-settings/parts/01-core`. The parent is `codex/settings-integration` at `8b75d245c7b955e6860a9b38a4f6b008085cef13`, including [Part 00](part-00-baseline.md) and its [QA baseline](../../player-settings-qa.md). The [execution rules](../../superpowers/plans/2026-12-21-player-settings-execution-prompt.md) keep startup and lifecycle activation behind the combined foundation gate.

T1 resumed with `core_author_sol` (`gpt-6.2-sol`, medium) continuing the author role and `independent_reviewer_sol` (`gpt-6.2-sol`, high) continuing the independent reviewer role. No escalation occurred. Pre-interruption model and reasoning effort, and token and cost usage, are unavailable.

## Scope and outcomes

T1 supplies reusable contracts and simulated consumers. The existing Home contrast toggle still writes the legacy settings snapshot and the player still uses its existing constants. No new controls, account operations, runtime imports, startup work or shared-file edits. The following descriptors preserve current defaults. They declare immediate application on confirmation when an enabled consumer is present.

| Case | Key | Owner | Default | Intended consumer |
| --- | --- | --- | --- | --- |
| A01 | `appearance.theme` | Appearance | Dark | Palette |
| A03 | `appearance.highContrast` | Appearance | Off | Palette |
| I01 | `locale.language` | Account | English | Locale |
| P01 | `player.controlsSeconds` | Account | 4 s | Controls |
| P02 | `player.seekSeconds` | Account | 10 s | Timeline |
| P03 | `player.fastSeekSeconds` | Account | 30 s | Timeline, at least P02 |

T3, T4 and T5 own the actual effects. The field, section and scope reset contracts support future U05. T11b owns confirmation and reporting across scopes. No feature or NAV case closes in T1.

## Implementation and contracts

All paths are new. [The public entry](../../../src/settings/index.js) exports `createCatalog`, `createSettings` and `validSession`. Under `src/settings/domain/`, `definitions.js` validates descriptions and scalar choices, including disjoint minimum pairs with one dependent per lower bound. `resolvePreference.js` applies capability restrictions and overrides, and `migrations.js` converts allowlisted legacy fields. Under `src/settings/application/`, [ports.js](../../../src/settings/application/ports.js) defines the JSDoc contracts and `Preferences.js` coordinates each isolated session.

The three files under `src/integrations/settings/` serve different consumers.

- [SettingsBridge.js](../../../src/integrations/settings/SettingsBridge.js) composes one verified generation. Pass `reader` alone to a player. Give `writer` only to authorized editors. Separate `runAction(id)` handlers own confirmation and receive a current-session guard. There are no built-in account commands.
- `Capabilities.js` accepts an explicit map from preference ID to `true` or an array of verified choices. Missing entries are unavailable. The default map hides every control. Enable a field only once its safe default and real consumer work.
- `PreferencesStorage.js` exports `createPreferencesStorage(storage, catalog)` and `createMemoryPreferences(map, catalog)`. Supply a storage object or a thunk if access may throw. Missing data reads as revision 0. Each successful write replaces one scope with a v1 record holding `ownerId`, a positive revision, `legacyMigrated` and known scalar values. Only `iptv_appearance.<styleId>` includes `styleId`. Other values use `iptv_preferences.account.<ownerId>`. Mismatched owners or styles, unreadable records and future schemas block writes. Invalid individual values are omitted on read. No cleanup of unrelated keys.

`initialize({ legacyUI })` coalesces reads. It imports a missing supported high-contrast boolean including false, and supported non-default theme or language choices. Existing explicit values win. Each migration writes only its own changed scope. The completion flag survives a reset to an empty record. No autoplay or page-size conversion. A failed scope reports `errors[scope]` and stays locked. The other can succeed. Inspect both errors and `effectStatus`. Retry initialization with a fresh binding after correcting the cause.

`reader.listSections()` returns available controls. `reader.getSnapshot(itemOverrides)` separates immutable saved values, temporary choices, effective values, revisions and pending IDs. Current-item overrides apply to one read. `writer.preview({ scope, expectedRevision, values })` applies a reversible patch in memory. `cancelPreview()` restores the confirmed view. `commit` takes the same request. `resetPreference`, `resetSection` and `resetPreferences` take the same scope and revision with an ID, section or neither. Use `appearance` or `account`. Multi-scope operations require two explicit outcomes.

Writes serialize per instance. Both adapters recheck the persisted revision immediately before writing synchronously in one app document. There is no cross-document transaction. An asynchronous replacement must recheck the current guard at its mutation point. A conflict requires a fresh binding and review of the latest values. Failed writes restore the confirmed view. Successful outcomes report revision, changed keys and effect status. Only durable changes notify `reader.subscribe` with scope, revision and changed keys. Call the returned disposer on teardown.

Use synchronous idempotent `apply(values)` for immediate effects. Returning false or throwing triggers an attempt to restore the previous values. A durable choice remains saved on failure. Check `failed` or `rollback-failed` before trusting the visible state. Use `writer.retryEffects()` after recovery or commit a different choice. Delayed choices wait for `activatePending()` at the intended load boundary. No implicit media reload.

## Side effects and integration

T1 has no import-time storage, DOM, media or network effects. Explicit initialization may migrate supported values. Scoped writes are synchronous in the Web Storage adapter. Keep them off arrow-navigation paths. Opaque keys alone cannot authenticate an owner or enforce expiry. Before activation, withholding this part leaves existing behavior intact. After activation, preserve scoped data and repair forward with a compatible reader. Never fall back to broad clearing or unverified shared records.

## Verification and review

**AUTOMATED · Node v20.12.2** — The clean baseline passed 127/127. On the final T1 candidate, the Orchestrator reran all five commands below with zero failures, cancellations or skips. The full suite passed all 127 existing tests and 50 new tests. The three existing focused runs overlap the full suite.

| Command | Passed |
| --- | ---: |
| `node --test tests/SettingsArchitecture.test.js tests/SettingsContracts.test.js tests/Preferences.test.js tests/PreferencesStorage.test.js` | 50/50 |
| `node --test tests/HomePage.test.js tests/VirtualList.test.js` | 33/33 |
| `node --test tests/PlayerPage.test.js tests/VideoPlayer.test.js tests/LiveTVRecovery.test.js tests/PlaybackRecovery.test.js` | 60/60 |
| `node --test tests/Startup.test.js tests/HomeCatalogue.test.js tests/RecentCard.test.js tests/Catalogue.test.js tests/ImageCache.test.js tests/MediaDetails.test.js` | 34/34 |
| `node --test tests/*.test.js` | 177/177 |

**SIMULATED** — Node exercises synthetic owners, delayed writes, stale generations, quota and read failures, effect rollback and a test-only 12-second choice. The boundary checks inspect source imports, cycles and import-time global access. No credentials or personal storage used.

**AUTOMATED · build** — For the initial T1 candidate, the Orchestrator checked that `dist` and `output` were absent and reused local Vite 6.4.1 tooling in the isolated worktree. No installation. `npm run build` exited 0 with 55 modules, 188.44 kB of app JS and 45.07 kB of CSS. `node --check dist/app.js` passed. The output included all nine template keys, relative asset paths and a non-module script. Manifest, icons and splash matched their originals. This app build does not import the new core. After the final catalog fix, the Orchestrator reran the build and confirmed identical app distribution output. The Orchestrator repeated the separate bridge bundle check with `node_modules/.bin/esbuild src/integrations/settings/SettingsBridge.js --bundle --format=iife --global-name=SettingsIntegration --platform=browser --target=es2020 | node --check`.

**UNVERIFIED** — Real Web Storage durability, startup binding, other account data, 336-hour retention, physical LG behavior and visible latency. Preserve the T0 device limitations. No TV, deployment or release claim.

**Independent review** — Initial review by `independent_reviewer` found four issues. The following fixes passed the regression runs above.

| Priority | Finding and fix |
| --- | --- |
| Medium | `Preferences.js` retried a failed effect on an unrelated commit and could roll back a valid preview. Failed choices now stay at their confirmed values until an explicit retry or replacement. A further regression checks that a dependent seek cannot violate the retained seek bound. |
| Medium | `definitions.js` permitted different application times for related seek choices. The catalog now rejects these descriptions. |
| Medium | A partial capability list could exclude the default. `Preferences.js` rejects inconsistent bindings before applying values. |
| Low | `listSections()` included controls for locked scopes. It now excludes scopes with initialization errors. |

The resumed review by `independent_reviewer_sol` requested four corrections. Each new regression failed on the prior implementation. The focused suite then passed 49/49 and the full suite passed 176/176.

| Priority | Finding and fix |
| --- | --- |
| Medium | Filtering capabilities could make the effective seek pair invalid. The pair now falls back together after filtering, and independent effective choices and saved values are preserved. |
| Medium | A write could acquire two stores from the same thunk and compare the revision in one before mutating the other. Each write now acquires one store for both steps and rechecks the current session before mutation. |
| Low | A successful preview cancellation could retain a previous rollback failure. A confirmed rollback now restores the status while retaining unresolved saved effects. |
| Low | The outside-consumer architecture scan omitted literal dynamic imports. The scan now checks those imports, including static template literals. |

Re-review found one Medium issue. Multiple dependents sharing a lower bound could expose an invalid seek pair after an effect failure. The catalog now rejects a second dependent for the same bound. The contract regression verifies that the catalog rejects a shared lower bound and accepts disjoint pairs. The focused suite passed 50/50 and the full suite passed 177/177.

`independent_reviewer_sol` approved the staged code and tests with SHA-256 `1f3a52e3b59e6c7dc70255173113b742decaa853efe4861e5fff4073843ccdc6` and found no blockers. The Orchestrator will verify the final handoff and local commit separately before requesting owner approval for integration.

## Next agent

After confirmed integration and a T6 assignment, start with ownership and startup tests. Authenticate first. After `Settings.init()`, pass only proven legacy UI fields. Quarantine ambiguous ownership. Preserve the credential upgrade in the account layer. Bind `createSettingsBridge` with an exclusive opaque `ownerId`, `styleId` and nonnegative integer `generation` in `session`. Its synchronous `isCurrent(session)` must verify the same owner, style, generation and durable lifecycle eligibility. Reuse the verified context without another login request. Apply the correct appearance before exposing authenticated content.

Dispose before retiring a live binding so a preview can roll back. A stale binding returns a neutral view and suppresses late effects. Explicitly restore neutral styling at sign-out. Stage and verify migration before retiring legacy records. Keep activation disabled through T6 and T11a until identity, retention, interrupted recovery and the full suite pass together. The Orchestrator records the exact reviewed local commit SHA separately.
