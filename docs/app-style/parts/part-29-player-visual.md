# Part 29 · Fullscreen Player presentation

**IMPLEMENTED · 29 December 2026.** Part 29 author `/root/player` used gpt-6.2-sol with medium reasoning effort. Metered usage and cost are unavailable. The assigned branch is `codex/app-style-part-29-player-visual` at baseline `5e868c7c739a4ed615d6bee2c6e35bcedaf73112`, a descendant of `e1a5feeaa45987b34c297203731bebe4b737fb57`. Owner visual approval covers the Player proposals for this batch. Independent review and integration are pending.

Dependencies are [playback and resume](../../settings-module/parts/part-05a-playback.md), [automation](../../settings-module/parts/part-05b-player-automation.md), [Quick Settings](../../settings-module/parts/part-08a-quick-settings.md) and [media tracks](../../settings-module/parts/part-08b-media-tracks.md).

## Scope

- Fullscreen transport places the title and subtitle over a high-opacity gradient, gives the current time and thumb more emphasis, and keeps the transport timeline left to right. Info and Quick Settings remain capability-bound. Both PlayerPage entry points and embedded fullscreen Live use the existing native video and component. Fullscreen presentation rules use the existing mode class. The Live miniature retains its compact presentation.
- Loading, playback and admission errors, Info, Next and sleep have distinct visual treatments. The visible Retry or Reconnect action uses the existing manual retry eligibility and command. Automatic retry and terminal feedback show the actual status. Next retains Cancel as the initial focus. The existing History and source admission contracts own dismissals and retries.
- Quick Settings uses a trailing side panel that mirrors in Arabic. The existing sampled Stream information section sits below the actionable rows. Audio and caption rows are supplied only by an existing verified switchable group with meaningful alternatives. Existing sleep and output settings remain available when admitted.
- Video Fit still applies to the existing video element. Bilingual help describes why closely matched video and screen proportions can make the three choices look alike. The picker identifies the current-item choice and explains how it takes precedence over the account default. The shared fit help is also consumed by the Settings row. Local fit precedence, timed preview and account confirmation use the existing flow.

## Verification and handoff

**AUTOMATED · SIMULATED · Node v20.12.2.** The focused retry regression first failed because the fullscreen retry button was missing. It now verifies that an eligible paused failure focuses the action, pointer retry loads the same source once on the same video, transport regains focus and terminal errors omit the action. Existing playback tests cover fit preview restoration, real Back handler sequencing with mock media, Quick Settings teardown, automation, and Live recovery.

- `node --test tests/{PlayerPage,VideoPlayer,QuickSettings,PlayerAutomation,MediaTracks,PlaybackPreferences,LiveTVRecovery,LiveOutputPolicy}.test.js` passed 172/172.
- `node --test tests/*.test.js` passed 913/913. Both runs had zero failures, cancellations or skips.
- `git diff --check` passed.

**UNVERIFIED in this handoff.** The Orchestrator owns independent candidate review, package verification, and AS-P05 browser evidence on the exact integrated candidate, including both PlayerPage entry points, miniature to fullscreen Live with the same native element and playback state, priority of error actions, and bright-frame, Arabic, safe-area and large-text checks. Physical LG focus, compositor, decoder, and actual track output require separate evidence.

Rollback is the coordinated revert of the Part 29 presentation and copy changes. Existing saved preferences and fit values stay readable by the baseline. The Orchestrator owns commits and integration.

## Review correction

Independent review of `7ce0479e6bed2dd782f3985c1cd036f15da9a8c7` identified two P2 findings in fullscreen recovery. D-pad input could focus hidden VOD transport controls while Retry was visible. A delayed source admission also kept Retry visible and attempted to restore focus before revealing the transport.

The correction retains focus on the available action and allows Back and Live channel navigation. While admission is pending, the panel displays a localized access status and hides Retry. An admitted source is assigned while the video remains masked. The transport regains focus after the mask clears. A retryable denial restores the action with the mask in place. Back and new source loads retire pending results.

**AUTOMATED · SIMULATED.** Five red checks reproduced the focus transfer and retained Retry action. Corrected coverage observes mask order at source assignment and focus, success, failure, Back, source replacement, and Live channel commands. Focused tests passed 177/177 and full tests passed 918/918 with zero failures, cancellations or skips. Source whitespace checks passed. Independent re-review and browser verification of the corrected candidate are pending.

### Arabic layout and default fit help

Review of `ec8122e7200679d664a041d9d48724c1be394e7d` reproduced a split Arabic Contain label at 130% in mounted Quick Settings. Each value now keeps its natural width up to half of the row, with wrapping for longer values and labels. The English and Arabic Video Fit help now explains that saving the default applies immediately unless a current-item fit takes precedence. The existing fit policy and persistence are unchanged.

Three red cases captured the missing layout declarations and inaccurate help. The corrected Node checks cover the row sizing contract, both locales, an immediate default update, and item fit precedence on the same decoder load. Focused tests passed 180/180 and full tests passed 921/921 with zero failures, cancellations or skips. Source whitespace checks passed. Mounted rendering at 130% and independent re-review are pending.
