# Part 03b — Appearance options

## Status and provenance

Author candidate, 23 December 2026. Author `options_author`, gpt-6.2-sol medium. Reviewer `options_review`, gpt-6.2-sol high. Model usage unavailable. No escalation. Branch `codex/settings-part-03b-appearance-options` starts from `581762931c4eecd7cef9a841582a115c3f167e8a` with 337 recorded tests. Direct dependencies are [03a](part-03a-appearance.md) at `08d93be`, [11b](part-11b-account-ui.md) at `ae9b493`, and the [Base review](part-00g-base-records.md).

## Scope and outcomes

| Case | Values and effect |
| --- | --- |
| A08 Motion | `access.motion` defaults to `system` and offers `reduced` and `normal`. A moving marker reflects the current policy during preview. Reduced stops entry animations, pulsing and spinner rotation. Text, static loading, Live markers and focus feedback stay visible. |
| A09 Screen margins | `appearance.safeArea` defaults to `existing` at 60 × 30 CSS pixels and offers `wider` at 96 × 54. The illustrative TV frame displays all four inset corners. Safe-area changes reflow content, dialog bounds and player controls in place. |
| B03 Card size | `browse.density` defaults to 6 and offers 5 and 4 columns. Save records the choice. Movies and Series use it the next time a list opens. 115% text caps the grid at five columns and 130% caps it at four. Returning to standard text reveals the saved density again. |

Controls, choices and affected reset labels are available in English and Arabic. Existing appearance picker preview, confirmation, restoration and focus behavior apply. Density selects and saves without a temporary appearance preview.

## Implementation and contracts

- [Catalogue](../../../src/settings/domain/definitions.js) and [AppearanceAdapter](../../../src/integrations/settings/AppearanceAdapter.js) publish the three typed appearance-owned fields through the ready account snapshot. The adapter applies validated motion and margin tokens, responds to preview/commit/reset, and removes all owned tokens on the neutral boundary. Existing old records fill the defaults without a migration.
- [LayoutMetrics](../../../src/utils/LayoutMetrics.js) takes an optional numeric column preference and returns immutable effective geometry. App already snapshots metrics when mounting Movies and Series. VirtualList rows, CSS widths and pointer indices stay aligned with the same capped column count. This keeps next-list timing at the list boundary without activating queued media policy. Existing stable-ID restoration finds the card in the new row and column.
- [SettingsPage](../../../src/pages/settings/SettingsPage.js) and [Settings styles](../../../src/pages/settings/settings.css) supply the temporary motion and overscan samples. Copy and reset use the existing validated appearance allowlist, owner checks, revision guards and confirmation UI. The author test copies the three visual IDs and verifies that the donor's viewing preference is absent and the donor's values survive a recipient reset.
- [Global styles](../../../src/styles/global.css) resolve Follow system through the CSS media query when available. Explicit Normal restores the standard animations and explicit Reduced suppresses them. Splash and Login use the system query before account publication. Splash dismissal and picker close use their existing timer and History paths.

## Side effects and integration

Scoped choices are available in the authorized isolated `VITE_SETTINGS_MODULE=1` mode. The unscoped Settings screen still exposes its existing High contrast control. System reduced motion also applies to neutral Splash and Login. CSS affects Home, Live, Movies and Series, Details, VideoPlayer controls, Quick Settings and ResumeAlert. Wider geometry moves UI inward. The Live sidebar and channel list absorb the horizontal padding so the inline preview retains its width. Fullscreen video, decoder and source paths keep their existing dimensions and behavior.

No dependencies, record versions, retention policy, data migration, provider requests or decoder effects were added. Keep the existing compatible scoped reader and retention repair-forward procedures for rollback. An older catalogue can discard unrecognized values if it rewrites an appearance record.

## Verification and review

**AUTOMATED · Node v20.12.2.** The starting checkpoint verified the clean branch and dependency ancestry. Four intended focused red failures covered unavailable controls/transfer and the unchanged density cap. Focused suite 111/111. Full suite 340/340, up from the approved 337/337 baseline. Zero failures, skips or cancellations. Source whitespace check passed.

```sh
node --test tests/Appearance.test.js tests/AppearanceLibrary.test.js tests/LayoutMetrics.test.js tests/Preferences.test.js tests/SettingsPage.test.js tests/SettingsAccountFlow.test.js tests/VirtualList.test.js tests/SettingsArchitecture.test.js tests/Startup.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED.** Coverage includes Arabic 130% picker direction, all four corner nodes, pointer choice, D-pad Back, focus on the restored invoker, unsaved density selection and confirmed commit, scope preview and logout restoration, copy and recipient reset, and six-to-four-to-five-column focus restoration by ID on Movies and Series.

**UNVERIFIED.** Independent review, both isolated builds, computed browser motion and layout, pointer hit areas on real rendering, performance, and physical LG behavior remain pending. No provider network, real accounts, personal storage or TV were used.

## Next agent

The latest verified author checkpoint is the focused and full Node suites plus source whitespace verification. The exact candidate SHA is reported after commit. Independently review its diff against `581762931c4eecd7cef9a841582a115c3f167e8a` and run both isolated package builds. Exercise 1920 × 1080 at Arabic 130% with Wider margins, check mouse targets in lists and dialogs, and compare the inline Live and fullscreen video dimensions before and after the change. Emulate the OS motion query and check Follow system, Reduced and Normal plus splash and picker completion. Record browser timing and any physical LG evidence through the Orchestrator.

### Independent review correction

The Orchestrator exercised the original candidate `1a1e456` at 1920 × 1080. It recorded a working first Settings OK input, five columns with English standard type, and four columns with Arabic 130% type and Wider margins. This evidence is for the original candidate.

Review found two remaining issues. Saved appearance samples needed their own motion and geometry. Density needed a deferred effective value and geometry scoped to each mounted catalogue. Four targeted red failures reproduced the missing sample, the accepted density preview, and the missing local grid properties in Movies and Series.

- [AccountControls](../../../src/pages/settings/AccountControls.js) now shows the selected style's moving or static marker, all four corners, and effective poster columns. The detached sample applies its own validated motion, system preference, safe area, and type cap. Back, expiry, and failed copy clear the sample while the recipient keeps their confirmed style.
- [Preferences](../../../src/settings/application/Preferences.js) rejects density preview and keeps writes and resets pending. Opening Movies or Series activates only the density ID. Existing media entry points activate account-owned deferred values. The mounted grid uses one snapshot for CSS column count, poster size and type scale, VirtualList geometry, and pointer indices. The real App scenario verifies both list opens and an unrelated queued playback retry.

The correction was verified on Node v20.12.2 with 112/112 focused and 341/341 full tests, zero cancellations or skips, and a clean whitespace check. The next exact action is independent re-review of the correction commit, followed by isolated builds and browser checks of donor versus recipient motion, corner and column previews, and pending density versus already-mounted grid geometry. Physical LG verification remains pending.
