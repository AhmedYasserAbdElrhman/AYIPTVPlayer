# Part 28 · Independent screen layout routes

**IMPLEMENTED · 29 December 2026.** The routing author owns `src/main.js`, the route regressions and this handoff. The owner approved local implementation. The coordinator owns Git writes, independent review and integration. The branch is `codex/app-style-part-28-style-routes` in `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/28-style-routes`. The implementation baseline is `bc9a87d2889567bd844e40708bddfccefa9363fc`, descended from `5e868c7c739a4ed615d6bee2c6e35bcedaf73112` and `e1a5feeaa45987b34c297203731bebe4b737fb57`. The batch assigned GPT‑6.2 Sol with medium reasoning effort. Metered usage and cost are unavailable.

## Composition and dependencies

- The production App enables the six capabilities from [Part 26](part-26-style-core.md) for the [Part 27](part-27-style-picker.md) selectors and mount consumers. The router reads the active value through the Settings bridge and targets only the pending layout for the screen it mounts. Details selects the preference from the admitted type after notification or Family admission when those paths apply.
- Readers with unreadable appearance records fall back to Sidebar for an eligible style consumer. Legacy-only bindings apply the existing shared layout. Style-off bindings use the existing unstyled pages. Failed application keeps the last confirmed style for the next retry. Density remains tied to poster-grid entry and pending media defaults keep their own activation boundaries.
- The current page's style still determines Cinematic peer navigation. Catalogue and Details style choices travel through existing constructors. History, source restrictions, admission, [Part 18](part-18-series-session.md) receipts and exact episode checks remain owned by their existing paths.

## Acceptance evidence

| Case | AUTOMATED · SIMULATED evidence |
| --- | --- |
| AS-P01 and AS-X02 | The route matrix exercises all 18 screen and style outcomes and all 36 directed transitions. It checks that activating a layout does not consume the other five targets. |
| AS-P02, AS-X03 and AS-X12 | The example profile exercises Sidebar Home, Cinematic Live, Quick Browse Movies, Sidebar Series and the independent Details layouts. Peer trips replace a History entry when their source is Cinematic, including the reverse Movies-to-Live trip after choosing Cinematic Movies. Movie and episode Player round trips preserve the exact Details and list return arguments. A direct Movies start after rebinding the stored profile leaves Home pending until Back. |
| AS-P02, AS-X09 and AS-X10 | The existing request-count tests exercise guarded series admission with Family on and off. The notification payload's type differs from the verified Series Details type. Play, Next, Previous and Back retain the exact provider call sequence, including only one full catalogue observation in the journey. An independent layout save while Player is open takes effect on Back with the same episode focus. The separate mixed route fixture makes zero provider requests. |
| AS-P03, AS-X06 and AS-X08 | Reloading a legacy Cinematic profile preserves explicit Sidebar for Home. Home reset restores inheritance on its next mount and retains the other five overrides. Legacy-only and style-off bindings can reopen the same stored record and the six choices become active again after re-enabling. Scoped resets, transfer and owner/source isolation remain covered by the Settings core and picker suites. |
| AS-P04, AS-X04, AS-X05 and AS-X07 | A failed effect can retry at the next eligible mount. Invalid values and storage denial preserve the active layout. Corrupt and future records fall back safely. Pending Live open mode and Player sleep stay deferred during layout activation, and density still activates on the poster-grid boundary. No preference writes occur during the six route mounts after restart. |

The focused regressions first returned 69 passes and 10 intended failures against production code at the baseline. Failures identified missing production capability or missing independent layouts, including both guarded Part 18 scenarios.

- `node --test tests/AppStyleRoutes.test.js tests/ContentAccess.test.js tests/ScreenStylePreferences.test.js tests/AppStylePreferences.test.js tests/DetailsStyles.test.js tests/AppStyleCatalogue.test.js tests/LiveStyles.test.js tests/HomeStyles.test.js` passed 169/169.
- `node --test tests/*.test.js` passed 930/930. Both runs used Node v20.12.2 with zero failures, cancellations or skips.
- `git diff --check` passed. The three modified source and test files and this handoff are the complete candidate scope.

The App route tests stub template mounts and playback. The Part 18 coverage uses the actual admission and provider-facing services with a synthetic client boundary. Independent review, browser rendering, the three isolated builds, performance and physical LG behavior are pending separate verification. The coordinated gate should retain the full AS-A, AS-B, AS-C and AS-X inventory and exercise real layout controls, focus, Settings return and supported preview/fullscreen behavior.

## Rollback and next action

The coordinator reviews the exact local candidate and runs the combined gate. If needed, revert Part 28 while retaining Part 26's compatible catalogue and storage handling. Independent choices remain in the v1 record for re-enable. A writer from before Part 26 can discard those fields. The owner controls integration and release.
