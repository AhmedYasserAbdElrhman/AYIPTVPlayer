# 01 · Preference handoff

UNDER_REVIEW · 27 December 2026. Orchestrator. Reviewer review. codex/app-style-part-01-preference at /Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/01-preference. [00](part-00-baseline.md), base 53f319f2df2c8f9d37fb6b3447e085e3af7f7cce.

Added appearance.appStyle to src/settings/domain/definitions.js with sidebar, cinematic and quick-browse. The new appStyleCapability export in AppearanceAdapter.js is deliberately separate from appearanceCapabilities until part 10. Consumers must opt in. Deferred activation is by exact ID. The record styleId is unchanged. No writes on default, schema change or new transfer field. Existing reset paths and independent donor copy work unchanged. To roll back, keep the descriptor and withhold registration.

AUTOMATED PASS. AS-X03–08 preference layer. Newly added tests/AppStylePreferences.test.js failed all four cases before implementation. Updated the expected neutral snapshot in Preferences.test.js and added a customized donor to AppearanceLibrary.test.js. node --test tests/AppStylePreferences.test.js tests/Preferences.test.js tests/SettingsContracts.test.js tests/AppearanceLibrary.test.js tests/SettingsArchitecture.test.js passed 49/49. Full Node suite passed 703/703 with no skips. UI, device and combined builds remain pending.

Next 02 should opt into appStyleCapability in its fixture, initialize the local sample from saved or default, update via the inline picker preview callback with noPreviewTimer, and never invoke deferred writer.preview. 03 should activate the ID before reading effective. Parent model and usage unknown, no escalation.
