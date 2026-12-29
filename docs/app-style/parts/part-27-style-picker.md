# Part 27 · Screen layout picker

**IMPLEMENTED · 29 December 2026.** The Part 27 picker author owns the Settings presentation and handoff. Independent review confirmed the Movie Details correction. Re-review of the TV focus correction is pending. The isolated branch is `codex/app-style-part-27-style-picker` at `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/27-style-picker`. Implementation baseline is `5e868c7c739a4ed615d6bee2c6e35bcedaf73112`, descended from `e1a5feeaa45987b34c297203731bebe4b737fb57`. The owner approved the visual proposal and local implementation. The coordinator owns review, Git writes and integration. Assigned model was GPT‑6.2 Sol with medium reasoning effort. Metered usage and cost are unavailable.

## Changes and dependencies

- Part 27 uses the scoped descriptors and reset plans from [Part 26](part-26-style-core.md) and the inline picker contract from [Part 02](part-02-picker.md). In independent mode Appearance opens on the six screen layout choices. Its focused row shows the active layout in a bilingual local sample and the row adds a saved-for-next-use value when applicable. The other Appearance controls follow those choices in the existing list. Capability-off and legacy-only Settings retain their existing startup focus and selector behavior.
- All six screen samples use static miniature DOM and the bundled Settings artwork. They show sample navigation, channel and guide rows, catalogue and episode badges, or title and episode controls according to the screen and layout. The preview does not invoke a writer or request provider data. It uses the existing mirrored choice stepper, pointer controls, History layer, explicit save and pending feedback. The picker starts at the supported saved override or the inherited target. A conflict retains the draft and uses the refreshed revision and saved target for another confirmation.
- Field reset reviews that screen's inherited target. Appearance and full reset use the core reset plan to show the concrete values of affected screens and allow confirmation when the change removes only hidden stored values. A refreshed conflict updates the review and focuses Cancel before confirmation. A partial write reports the completed scope outcome through the existing account reset flow.
- Part 28 owns activation at each authorized route's mount boundary. Creator and reviewer of that part should verify the exact admitted screen, including Details type, and preserve the pending targets of the other screens.

## Verification and limits

**AUTOMATED · SIMULATED · Node v20.12.2.** The first valid red run produced three intended failures with 35 passes. The focused preview was missing, reset review showed raw IDs and values, and a revision conflict displayed generic feedback instead of the newer saved layout.

- `node --test tests/SettingsPage.test.js tests/SettingsAccountFlow.test.js tests/ScreenStylePreferences.test.js tests/AppStylePreferences.test.js tests/SettingsArchitecture.test.js tests/SettingsContracts.test.js tests/SettingsLocale.test.js` passed 86/86.
- `node --test tests/*.test.js` passed 920/920 with zero failures, cancellations or skips.
- `git diff --check` passed. Reviewed the Settings list, Arabic inline picker and save error proposals offline.

For AS-P01, the mounted Settings harness opens each screen, previews all three layouts through the picker and saves one independent row. Part 26 verifies all 36 directed saved transitions and all 729 explicit profiles. For AS-P03, the picker preserves an explicit Sidebar over inherited Cinematic, saves a layout equal to inheritance, and reviews field, section and full resets including a hidden-only appearance record. For AS-P04, tests cover pointer and mirrored arrows, repeat OK, Back and focus restoration, background while opening and while mounted, stale identity, quota handling in the shared legacy picker path, revision conflict and reconfirmation, recognized unsupported values, corrupt and future records and zero preview storage calls. Earlier Settings cases provide regression coverage for legacy-only and disabled capabilities, quota retry, appearance copy and reset outcomes.

The coordinator reports a preliminary offline browser run with 108 preview checks across six language and sizing profiles and all 36 directed transitions. Exact-candidate browser evidence, actual TV remote and keyboard, physical latency, builds, and mounted screens after route activation remain for the coordinator and Part 28. No study assets ship.

## AS-P01 review correction

Independent review of `792ece57092f2985e0321d9f1d928227ea5fccd4` found that the Movie Details Sidebar and Quick Browse previews used the same poster and summary card and the same plot row. Sidebar now places a tall poster beside a summary containing the plot, progress and playback actions. Quick Browse places the compact poster and action rail in a card above a separately labeled Story region. The story title is localized in English and Arabic. The Cinematic preview retains its navigation and feature artwork.

The new mounted checks produced three intended failures before the correction. Only 17 distinct miniature structures were present across the 18 previews, and Sidebar put the plot outside its summary in both languages. All 18 structures are now distinct, and both localized Movie Details checks pass. The same focused suite passed 89/89 and the full Node suite passed 923/923 on Node v20.12.2 with zero failures, cancellations or skips. Final source whitespace check passed. The coordinator owns the corrected browser comparison and independent re-review.

## AS-P01 TV focus correction

Independent review of `ebf6823dd66794fd0673058ab93c6a82325a7763` found that moving from Home to Live TV could leave the Home sample visible when a TV window updated the active element without dispatching a focus event. The ordinary focus listener and the existing active-element fallback now update the miniature through the same row-memory path. A move paints once, and focus events from replaced rows cannot repaint the current sample.

The regression first reproduced the stale Home sample after ArrowDown. It now verifies the Live TV sample, a normal focus event on the return to Home, one paint per move, and rejection of an event from a replaced row. On Node v20.12.2 the focused suite passed 90/90, the full suite passed 924/924, and the whitespace check passed. There were zero failures, cancellations or skips. Physical TV verification is pending.

## Rollback

Withhold the Part 27 source change or leave the independent capability unregistered while retaining the compatible Part 26 catalogue. In legacy-only mode the legacy choice remains available. The compatible reader and writer preserve independently saved overrides across unrelated writes. Use the integrated candidate and its owner-approved review gate before enabling independent route activation.
