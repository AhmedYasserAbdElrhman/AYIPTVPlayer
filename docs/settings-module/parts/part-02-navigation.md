# Part 02 — Settings page and navigation

## Status and provenance

**Corrected candidate prepared for independent re-review · 23 December 2026.** Branch `codex/settings-part-02-navigation`. Approved parent and integration target `4441122d6d612b0e9979880b33587a0f5115e768`. Dependencies are [T1 Settings core](part-01-core.md), [T6 account isolation](part-06-account-isolation.md) and [T11a retention](part-11a-retention.md). [NAV cases and T2 work package](../../superpowers/plans/2026-12-21-player-settings.md#navigation)

Routing — `nav_author` gpt-6.2-sol medium, `nav_review` gpt-6.2-sol high, no escalation, usage unavailable.

## Scope and outcomes

- NAV1 moves Home Settings to a dedicated page using `HOME_NAVIGATE`. OK and click share the entry point. Done and Back restore the selected Home tab and visible card anchor at its saved offset, fall back to the nearest surviving position, and focus the Settings button. High contrast is the first focused row.
- NAV2 uses a rail and one active section pane with bounded spatial navigation, remembered row IDs and index fallback. Direction follows the rendered writing direction. Buttons support pointer, remote and keyboard input. The rail and content pane use native scrolling. The English and Arabic page strings cover currently exposed controls. The full language setting and app-wide localization belong to T4.
- NAV3 provides reversible previews, Keep and Restore, a 15-second default, an extended interval and an untimed path. Backgrounding cancels an active preview. A committed toggle applies immediately and survives Back.
- NAV4 uses one History entry for the page and one for each transient picker. Programmatic close requests one traversal and disposes the layer on popstate. A native Back key gives the platform 100 ms to deliver its own popstate before the fallback traversal. For 400 ms, the handler pairs a history-first pop with its native key or repairs a late extra pop after fallback. Captured pointer or independent keyboard input ends the pairing window. Editor dismissal consumes the same paired delivery. Forward reopens the live Settings page or skips a retired picker entry. The transient layer retains the parent page and fullscreen state. The physical remote delivery window remains unverified.
- NAV6 provides a confirmation surface with descriptive scope and count supplied by the caller, default Cancel, contained focus, retry feedback, repeat suppression and Back while a command is pending. Back blurs an active editor before leaving. Existing Home sign-out remains available and its confirmation rejects clicks from a retired prompt. Settings sign-out, appearance-library offers and privacy command wiring belong to T11b and T11c. Playback quick-settings integration belongs to T8.

## Implementation and contracts

- [Settings page](../../../src/pages/settings/SettingsPage.js) loads [its template](../../../src/pages/settings/settings.html) after App opens the route. `new SettingsPage({ reader, writer, applyAppearance, translate, navigation })` takes the existing narrow reader/writer and presentation functions. Rendered sections come from `reader.listSections()` and the active controls use validated descriptions and `reader.getSnapshot()`. New sections and choices use existing render paths. Only High contrast has a real consumer in this delivery. The renderer sends the owner scope and expected revision with every commit. The picker uses the saved value to initialize a choice and shows effective and pending choices in the pane. A read/write or application failure gets localized feedback, with an explicit effect retry for a durable choice that failed to apply.
- [SettingPicker](../../../src/components/SettingPicker/SettingPicker.js) and [its template](../../../src/components/SettingPicker/SettingPicker.html) support a list of `{ value, label }` entries or a confirmation with a descriptive `detail`. Call `open(host, { title, detail, items, value, preview, cancelPreview, confirm, confirmLabel, invoker, background, onClose })`. `preview(value)` is synchronous and reversible; `confirm(value)` may be asynchronous and returns a typed outcome. Back can dismiss the dialog while approved work is pending. The command owns its external cancellation and account generation checks. Picker teardown clears local preview state, temporary timers and document handlers. The controls use a fixed readable palette.
- [Home](../../../src/pages/home/home.js) emits the return context as `{ showFavourites, position }`. Position contains the visible anchor ID, fallback index and offset when measured. The card ID and fallback index stay in App memory, separate from content-list restoration and outside History. On connection change the App clears the return context. Home retains ownership of its sign-out and other navigation intents.
- [WebOS Back handler](../../../src/utils/WebOSBackHandler.js) exposes `pushLayer(onClose, dismissEditing)`, `watchPage(dismissEditing)`, `expectEditorBack(event)` and `requestBack(event?)`. The registration returns a disposer. The state inherits the parent page, navigation ID, fullscreen flag and opaque details entry ID where present. It carries no preference values or account data. A consumed layer pop bypasses the existing App Back routing so a player or Live view stays mounted. [App entry and composition](../../../src/main.js)

## Side effects and integration

The default package uses the dedicated Settings screen with the existing unscoped High contrast preference. [The legacy UI writer](../../../src/config/settings.js) waits for the existing storage commit before publishing the changed value. It returns a typed failure on denial or a superseded session and refuses writes in scoped mode. `VITE_SETTINGS_MODULE=1` at build time enables the combined verified scope, retention factory and authenticated Settings bridge for an isolated synthetic build. The retention default remains false. Each run uses its selected storage mode from startup. A previously activated scoped store requires a compatible scoped build and the T11a repair-forward procedure. Use a disposable origin/profile when packaging or exercising the opt-in. [Storage and rollback notes](part-11a-retention.md#side-effects-and-integration)

The route remounts Home and starts its regular queries using the existing caches. Settings makes no provider requests. There are no dependencies, schema changes or new migrations. CSS uses existing colors, spacing and 30 × 60 px TV margins. [Settings styles](../../../src/pages/settings/settings.css)

## Verification and review

**AUTOMATED · Node v20.12.2** — The initial focused run reproduced the old Home dialog behavior and missing Settings route. The initial candidate passed 13/13 focused and 223/223 full against the approved 217/217 baseline. Six subsequent focused regressions failed against the initial candidate. The correction passed 32/32 focused and 229/229 full, with zero skips or cancellations.

```sh
node --test tests/HomePage.test.js tests/SettingsPage.test.js tests/Startup.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED** — Coverage includes Home OK, tab return and focus, 100 favorite cards, RTL, rail boundaries, missing-row recovery, 20 mount/picker/open/Back/Done cycles with balanced listeners and subscriptions, native-key fallback, combined delivery, separate history-only delivery, persisted toggles, cancelled previews, preview timing controls, single confirmation, retry, keyboard dismissal, fullscreen state and Back during pending work.

**UNVERIFIED** — Independent re-review of the correction, isolated bundle, real browser pointer and wheel, measured feedback timing and supported LG remote, layout, storage and playback are pending. No TV, external network, or real account was used.

## Next agent

Review the candidate against the approved parent and run the isolated default and opt-in build checks. Exercise 1920 × 1080 pointer, wheel, remote, focus return, marker isolation and native Back timing with the authorized synthetic setup. T3 can add presentation definitions and consumers through the existing bridge. T8 and T11b can mount the shared picker with their own invocation and approved action text. The candidate SHA is reported separately to the Orchestrator.

The last verified checkpoint is green focused and full suites plus the source whitespace check. The next action is independent review and isolated build on the committed candidate.

### Correction checkpoint

Independent review of `2363528296c1f3396c57d05f15ceeebfca1dae80` identified the following issues. These changes passed the corrected focused and full suites and diff whitespace check.

| Finding | Correction and evidence |
| --- | --- |
| High · NAV4/NAV6 paired native Back could leave the parent layer, and an editor's key and pop could close two layers. | Window capture consumes a paired key before the underlying player sees it. The handler restores the current History entry for the editor's first Back and repairs a late second pop after the JS fallback. Simulated tests cover both orderings, keypad repeat and protected playback. |
| Medium · Forward into a disposed picker or Settings page left History and Home out of sync. | Retired layers are skipped. A live Settings page entry remounts the route without pushing a duplicate. Simulated History verifies the retired layer and live page events. Browser route verification remains pending. |
| Medium · A wheel-scrolled Home list without D-pad movement lost its viewport. | Snapshot the first visible card's ID and offset. A synthetic Favorite removal test verifies scroll restoration after the anchor moves. |
| Medium · Legacy contrast reported success before storage accepted the update. | Return the storage outcome and publish only on success. The tests cover a denied write, successful retry and a completion superseded by sign-out. |

Next, run isolated default and opt-in packages against the correction SHA. Reproduce Forward → Done, pointer scroll → return and delayed native Back under independent browser or device QA.
