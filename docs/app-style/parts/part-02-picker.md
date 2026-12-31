# 02 · App Style picker

UNDER_REVIEW · 27 December 2026. Owner · picker author. Reviewer · implementation approved at the Picker SHA. Localized label update pending review. Model, effort and token usage · unknown.

| Git reference | Value |
| --- | --- |
| Branch | `codex/app-style-part-02-picker` |
| Worktree | `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/02-picker` |
| Base SHA | `dd1dbff15809e1f0cb8e40784bb767543be5dbaf` ([01](part-01-preference.md)) |
| Picker SHA | `73cd7ffa1780f34926069e0e8cbcbe00725e9c7a`. |
| Localized label follow-up SHA | The containing handoff revision. Resolve with `git log -1 --format=%H -- docs/app-style/parts/part-02-picker.md`. |

## Changes and contracts

- Existing `SettingsPage` shows one row labeled App Style / تصميم التطبيق in Appearance when `appStyleCapability` is registered and the preference is readable. Settings entry still focuses High contrast. Names are Sidebar / أقسام جانبية, Cinematic / سينمائي and Quick Browse / تصفّح سريع.
- `createAppStylePreview(translate, value)` in `src/components/AppStylePreview/AppStylePreview.js` returns `{ sample, show }` for the Settings page. Supply a translation callback and a validated style. The static Home miniature shows side navigation, a top-nav hero, or direct section cards and episode rows. It inherits appearance tokens, uses the bundled Settings artwork, and exposes a localized layout summary. An unknown preview value returns `{ ok: false }` and preserves the last sample.
- `SettingPicker` supplies the inline rail, mirrored arrows, pointer controls, focus restoration, and a single history layer. The sample starts on the latest supported saved value or Sidebar, including a reset awaiting activation. The preview callback changes local DOM synchronously. Cancel, Back and hide dispose the sample. A hide while the template is loading invalidates the pending layer.
- Keep or OK uses the bridge writer to commit only `appearance.appStyle` under the expected appearance revision. The normal pending row distinguishes active and next style. Repeat OK is guarded by the picker while saving. Quota and stale-session failures remain on the picker. A conflict with a newer published revision names the latest saved style and requires another confirmation. For a storage conflict ahead of the reader, the picker surfaces the normal conflict status and preserves the stored value.
- Registration and activation belong to the composition root. The picker sample is independent of live app style, provider content, previews in the writer, and preview countdowns. Existing field, section and full Appearance reset operations come from Part 01.

## Verification

- Settings simulation · four expected failures before implementation and two baseline checks already passing. Final focused command `node --test tests/SettingsPage.test.js tests/AppStylePreferences.test.js` passed 30/30. This covers capability gating, RTL and pointer stepping, deferred Keep, repeat OK, Back, hide, quota retry, stale sessions, and a pending field reset with a revision conflict.
- Full automated suite · `node --test tests/*.test.js` passed 709/709 on the implementation commit. Its scoped archive build passed the bundle, syntax and package-file checks. The final label correction adds exact English and Arabic assertions within the same focused cases.
- Visual and device evidence · reviewed the supplied English and Arabic Settings references and the three layout boards. Browser rendering, physical remote latency and the combined build are pending.

## Rollback and next action

Withhold `appStyleCapability` in the composition root to hide the row while retaining saved values. If rolling back the source, revert the picker commit and retain the Part 01 descriptor.

Review the picker, then register its capability when Home, Live, Movies and Series have all three compatible consumers. Run the scoped and combined release gates plus English and Arabic visual and TV verification before enabling the capability in a shippable build.
