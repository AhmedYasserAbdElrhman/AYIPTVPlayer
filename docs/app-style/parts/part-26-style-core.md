# Part 26 · Independent screen-style preferences

**IMPLEMENTED · 29 December 2026.** Part 26 author in `codex/app-style-part-26-style-core`, isolated at `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/26-style-core`. Baseline `e1a5feeaa45987b34c297203731bebe4b737fb57`, containing the reviewed ancestor `9c8ec46e85da3822e05cf0d3f395cbcf883eb9df`. Part 25 preflight in the 25-preflight worktree at `docs/app-style/parts/part-25-preflight.md` and [Part 01 preference](part-01-preference.md) give the preceding contracts. Candidate review and integration are pending. The author used `gpt-6.2-sol` with medium reasoning effort. Metered token use and cost are unavailable.

## Settings and storage

The six appearance-owned descriptors are keyed by `appearance.screenStyle.` plus `home`, `live`, `movies`, `series`, `movieDetails` and `seriesDetails`. Each accepts Sidebar, Cinematic or Quick Browse. The internal inherit default has no persisted or selectable value. An explicit value is durable even when it matches the inherited result. Resolution uses a supported explicit override, then legacy `appearance.appStyle` when supported by that screen, then Sidebar. Only the target screen's capability is needed for inheritance. A recognized unsupported choice stays saved. Invalid fields are omitted independently on read.

The compatible off and legacy-only modes continue to use the same v1 catalogue and record. Keep that catalogue in rollback builds. A writer from before Part 26 can discard unknown keys on replacement. All modes keep the same owner, style ID, generation and scope revision checks. A style choice does not change identity. The existing appearance transfer allowlist excludes both legacy and independent styles. Copy and undo preserve the recipient's own layout fields. Existing retention recognizes and purges the same v1 record. No migration is triggered by reading layouts.

## Part 27 picker and reset

- `SCREEN_STYLE_IDS` maps the six screen names to preference IDs. The Appearance adapter exports `screenStyleCapability` separately for explicit opt-in.
- Use the descriptors from `reader.listSections()`. For each style picker, initialize from `snapshot.saved[item.id]` if that value is in `item.allowed`, otherwise from `item.defaultValue`. The latter is the concrete inheritance result for this binding. Render samples locally. The deferred setting rejects `writer.preview`. A confirmed choice uses the standard appearance commit with the reviewed revision. Confirming a choice equal to the inherited style still creates an explicit override.
- The existing `account.resetItems(section, snapshot, false)` lists eligible individual fields. When independent layouts are enabled, the legacy field is hidden from both selectors and direct field reset. Individual reset removes one override. Appearance section or full appearance reset clears the hidden fallback and all six overrides in the same write, including saved choices with no current consumer.
- In independent mode `reader.getResetPlan({ scope, expectedRevision, id?, section? })` returns an immutable plan without I/O. Supply an ID for a field, a section for a section reset, or neither for a full scope. A successful result has `changed` and `items`. Each item carries `id`, `beforeValue` and `afterValue`, using concrete confirmed targets independent of the currently active style. The plan includes affected inheriting screens, including those with no override. A successful plan can have `changed: true` with no visible items when only hidden or disabled stored values are cleared. Present a section or scope confirmation in that case. Preserve independent scope outcomes on all resets. A stale or locked scope returns the existing error code. Confirm using the same reviewed revision and the existing reset writer method. After an appearance storage conflict, the opt-in writer refreshes the current binding from a validated newer record when available. The writer still reports the conflict. Reopen the review at the refreshed revision and confirm again. In disabled mode use the existing reset interface.

## Part 28 route activation

For an admitted route, look up its exact ID in `SCREEN_STYLE_IDS`. When `bridge.screenStyleEnabled(id)` is true, activate only that ID at its load boundary with `bridge.activatePending(id)` and read the active style in `bridge.reader.getSnapshot().effective[id]`. The saved override can disappear on reset while the old concrete style remains active. Read the fresh snapshot after activation and recheck the route and binding before the mount. A locked appearance scope yields safe Sidebar within an already authorized route. Capability-off routes use the existing legacy style only if `appStyleEnabled` is true. With both capabilities off they remain unstyled. Part 26 leaves app composition and route wiring to later parts.

## Independent review corrections

The independent reviewer confirmed the first two corrections on v2 and requested a third medium correction. The corrected candidate awaits confirmation.

| Case | Location | Impact and correction |
| --- | --- | --- |
| AS-P04 and AS-X05 | [Preferences save](../../../src/settings/application/Preferences.js#L442) | A repository conflict left the reset review on its stale revision. The enabled appearance binding now accepts a validated newer revision after either a save conflict or a no-op revision mismatch, keeps active layouts until activation, and requires a fresh confirmation. Corrupt and lower-revision responses are ignored and a retired generation cannot publish the refresh. |
| AS-P03 and AS-X06 | [Preferences activation](../../../src/settings/application/Preferences.js#L251) | A deferred screen failure survived a section reset that returned its target to the already confirmed style. The marker now clears when the target matches, while distinct pending targets, unrelated failures and genuine rollback failures stay visible. |
| AS-X07 and AS-X08 | [Preferences publication](../../../src/settings/application/Preferences.js#L452) | After a conflicting appearance copy, the updated accent was visible in the snapshot while [Settings](../../../src/pages/settings/SettingsPage.js#L267) still rendered the previous accent. A validated newer appearance revision now publishes one immutable event with the externally changed keys. The copy remains conflicted, with the external write intact and deferred layouts held for activation. |

The independent probe reproduced both conflict paths and the obsolete effect flag on v1. The subscriber probe isolated the missed event on v2. Both probes pass on the corrected source. The targeted cases cover changed and no-op conflicts, copy, subscriber disposal, invalid and denied reads, stale generation and rollback-failure recovery.

## Verification and limits

**AUTOMATED · SIMULATED · Node v20.12.2.** The first regressions failed on missing inheritance and missing restoration after a compatible disabled write. A later effect regression failed on a deferred target disappearing after rollback. The final tests cover all 729 explicit profiles, 36 directed transitions, independent activation, field and scoped reset, compatible rollback and re-enable, same-revision conflicts, denied writes, stale generation, corrupt and mismatched records, transfer and undo, matching-owner return, and expiry at the retention deadline.

- `node --test tests/ScreenStylePreferences.test.js tests/AppStylePreferences.test.js tests/AppStyleRoutes.test.js tests/Preferences.test.js tests/PreferencesStorage.test.js tests/SettingsContracts.test.js tests/SettingsArchitecture.test.js tests/SettingsPage.test.js tests/SettingsAccountFlow.test.js tests/AppearanceLibrary.test.js tests/AccountRetention.test.js` passed 223/223.
- `node --test tests/*.test.js` passed 912/912. Both runs had zero failures, cancellations or skips.
- `git diff --check` passed. Source review confirmed that the modified files stay within the Part 26 scope.

This is the core contribution for AS-P01, AS-P03, AS-P04 and AS-X03–08. Combined isolated builds, mounted picker and route outcomes, physical device timing and independent candidate review remain unverified. The write guarantee is one synchronous storage replacement after revision and generation rechecks in the current app document. Cross-document atomicity and power-loss durability remain unverified.
