# Part 03a — Appearance

## Status and provenance

Corrected for independent re-review on 23 December 2026. Branch `codex/settings-part-03a-appearance` uses approved integration baseline `d15cd7093330c6190d0f78a78d874bc5156707ec`, which includes the corrected [Part 02 navigation](part-02-navigation.md) and [Part 11a retention and visual transfer](part-11a-retention.md). [Appearance cases and T3 plan](../../superpowers/plans/2026-12-21-player-settings.md#appearance)

Routing — `appearance_author` gpt-6.2-sol medium, `appearance_review` gpt-6.2-sol high, usage unavailable, no escalation.

## Scope and outcomes

| Case | Shipped choices and effect |
| --- | --- |
| A01 Background | Current dark and Black update scoped page, card, input and dialog surfaces. Video and letterboxing stay black. |
| A02 Accent | Purple, Blue, Teal and Amber update headings, buttons, highlights and progress. Semantic colors stay independent. |
| A03 High contrast | Off by default. The original verified migration preserves an explicitly saved false. On overrides the theme and accent with a high-contrast palette and yellow focus. Off restores the saved theme, accent and focus palette. |
| A04 Focus | Theme, White, Cyan and Yellow plus Normal or Thick. Focus paints inside reserved dimensions or uses a shadow ring on video controls, with dark separation against video. |
| A05 Family | System only. The bundle has no licensed bilingual face. The scoped stack uses native system and Arabic-capable fallback candidates. The single-choice control stays hidden. |
| A06 Size | Standard, 115% or 130%. Larger sizes grow text, cards and rows while reducing catalogue columns from six to five or four. The sample contains a focused card, field and dialog and uses localized mixed-script copy. |
| A07 Weight | Role default or Stronger. Scoped weight tokens step up by role in text, labels and headings. Caption tracks and playback timing use their existing paths. |

Appearance and Text controls are localized in English and Arabic. Choice previews and restoration use the existing Settings layer. Confirmed choices apply immediately. The High contrast toggle still opens as the first focused row. Light remains gated pending contrast checks across inputs, artwork, dialogs and errors. A08–A09, B03, app-wide locale selection and T11b transfer UI are separate parts.

## Implementation and contracts

- [AppearanceAdapter](../../../src/integrations/settings/AppearanceAdapter.js) publishes explicit capability choices to the [App composition](../../../src/main.js). `createAppearanceAdapter(root, layoutMetrics)` binds the published reader through `sync(reader)`, reapplies the ready effective snapshot, subscribes to committed changes and exposes `metrics()`. The Settings preview and restore callbacks call `sync` for temporary values. `sync(null)` disposes the old subscription and removes owned appearance attributes and CSS properties. The app resets it on the connection boundary and before Login, then reads the ready owner before mounting authenticated content. Only recognized values become DOM properties.
- [The catalogue](../../../src/settings/domain/definitions.js) keeps the A01–A07 values appearance-owned with typed defaults. [The existing bridge](../../../src/integrations/settings/SettingsBridge.js) filters active choices and applies the same capability map to [the library](../../../src/settings/application/AppearanceLibrary.js). A copied style fills validated visual fields in the recipient record without retaining a source link. Gated saved values are kept in the record and fall back in the effective view. The picker selects an allowed effective value when the saved value is unavailable. Storage keys, schema, revision checks, retention deadlines and private collections use their existing contracts.
- [LayoutMetrics](../../../src/utils/LayoutMetrics.js) is the shared source for the text scale, Home width, virtual row dimensions and poster columns. [Movies](../../../src/pages/movies/MoviesPage.js) and [Series](../../../src/pages/series/SeriesPage.js) use the same geometry for rendering, remote navigation and pointer indexing. Scoped state preserves the focused item ID across a layout change. [Live](../../../src/pages/livetv/LiveTVPage.js) uses the scaled virtual row height. [VirtualList](../../../src/components/VirtualList/VirtualList.js) rejects a column outside its own row. [MediaCard CSS](../../../src/components/MediaCard/MediaCard.css) consumes the matching width and poster values.
- [SettingsPage](../../../src/pages/settings/SettingsPage.js), [SettingPicker](../../../src/components/SettingPicker/SettingPicker.js) and [Settings styles](../../../src/pages/settings/settings.css) add the sample alongside the dialog's protected controls. The sample follows the active appearance and is purely illustrative. Existing focus restoration and pending-write handling remain in the picker.

## Side effects and integration

Enable with `VITE_SETTINGS_MODULE=1` only in an authorized isolated profile. The default package continues to offer legacy High contrast. A scoped appearance uses the existing T6/T11a mode marker, ownership proof and retention workflow. Revert by using a compatible scoped reader and the [retention repair-forward procedure](part-11a-retention.md#side-effects-and-integration). Use a disposable origin/profile for every build-mode comparison.

[Global tokens](../../../src/styles/global.css) feed Home, Settings, Movies and Series, Live TV, Details, MediaCard, VideoPlayer and ResumeAlert. Their scoped values are removed for Login and Splash. `series-extra.css` contains old selectors with no JS or template consumers. The current Series grid uses `media.css`; its episode selector uses `details.css`. `player.css` continues to provide the fixed player dimensions and black background. The Play UI's readable text gradient is separate from dark button fills. No new package, font asset, provider traffic, history entry, write-on-preview, or storage migration was added.

## Verification and review

**AUTOMATED · Node v20.12.2.** The first expanded red run had 30 passes and five intended failures. Follow-up red tests reproduced the fixed six-column catalogue, untranslated Arabic percentage, dark headline gradient and saved gated value selected in the picker. Focused checks pass 103/103 and the complete suite passes 239/239 against the approved 229/229 baseline. Zero failures, skips or cancellations. Whitespace check passed.

```sh
node --test tests/Appearance.test.js tests/AppearanceLibrary.test.js tests/Preferences.test.js tests/SettingsArchitecture.test.js tests/LayoutMetrics.test.js tests/VirtualList.test.js tests/SettingsPage.test.js tests/HomePage.test.js tests/Startup.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED.** Coverage includes preview, Back/cancel and confirmed selector behavior, restoration after reopening the bridge, owner switching and removal of scoped appearance, gated values, value-only visual transfer and donor expiry, Arabic mix and 130% picker navigation, short final rows and focus by ID in four-column Movies and Series grids. The sourced palette checks verify 4.5:1 or greater for the tested foreground and background endpoint pairs. The contrast ratios are computed from CSS tokens.

**UNVERIFIED.** Independent source review, isolated default and opt-in Vite builds, real browser layout and font shaping, white/black video frames, startup and open/save timing, and physical LG controls are pending. No TV, provider network, real account or personal storage was used. **UNSUPPORTED.** Light mode and extra packaged font faces are unavailable in this candidate.

## Next agent

Start by confirming the exact candidate SHA and its parent, then independently inspect its baseline diff and run the two focused/full Node commands above. The candidate SHA is reported separately after commit. Run both Vite modes in the Orchestrator's safe build workspace, verify CSS and template bundling and scoped-mode isolation, and exercise 1920 × 1080 with 130% Arabic/Latin text, wide help lines, Home with both content rows, poster grids, ResumeAlert and contrast rings over light/dark frames. T11b can reuse the existing appearance library and picker sample pattern. T3b owns motion, margins and density. The last author checkpoint is the passing focused and full test runs plus source whitespace check.

### Independent review correction checkpoint

The Orchestrator passed both isolated build modes for the initial candidate `b12253908e335f9776e536a3ba7297282f105a51`. Independent review identified four gaps. The new focused cases failed on that revision, with seven passes and four expected failures in the two appearance files.

| Finding | Correction and evidence |
| --- | --- |
| A02 · Progress could disappear over light video. | Scoped video progress uses an opaque dark track with light and dark edges. Automated endpoint checks verify at least 3:1 contrast for every accent against the track and for the relevant edges against white and black. |
| A03 · High contrast overrode focus while retaining the selected theme and accent. | Scoped high contrast now takes precedence for the shared surface and accent tokens. Automated tests verify the overriding rules and that disabling High contrast reveals the saved theme, accent and focus. |
| Appearance copy · Undo rejected a previously saved Light value. | The successful verified recipient replacement captures the exact prior validated values and exposes a private undo operation to the library. Undo checks the same owner and the copy revision at its durable write. Appearance capability checks still apply to ordinary copy and preference writes. The real bridge test verifies donor expiry, one successful undo, a later revision and a retired owner. |
| Input and focus · Search and Details had fixed colors or width. | Catalogue search now uses the scoped input and text colors. Details title and plot use the selected focus thickness. Automated source checks verify both paths. |

The corrected candidate passes 107/107 focused checks and 243/243 full checks, with zero skips or cancellations. The source and staged patch pass the whitespace check. The next exact action is independent re-review of the reported correction SHA, then isolated default and opt-in builds of that SHA. Browser rendering checks on white and black frames and physical LG checks remain pending for the correction.
