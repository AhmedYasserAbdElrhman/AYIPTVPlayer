# Part 05b — Player automation

## Status and provenance

Candidate for independent review on 23 December 2026. Branch `codex/settings-part-05b-player-automation` starts from `75863b49b2fa96bc0df8ca366e5f9a1fc576b977` (358 checks). Dependencies include [playback controls](part-05a-playback.md) through `808b893`, [Quick Settings](part-08a-quick-settings.md) through `e7ab8cc` and [localization](part-04-localization.md). Author `automation_author` gpt-6.2-sol medium. Reviewer `automation_review` gpt-6.2-sol high. No model escalation. Usage unavailable.

## Scope and outcomes

- P07 adds the account default `player.nextEpisode` with Off, Ask and Automatic after 10 seconds. A genuine ended event for the current episode can offer Play now and Cancel when an immediately adjacent episode is known and eligible in the same season. Cancel receives initial focus. The choice takes effect at the next eligible end. Hide, an interruption, a manual item change, owner loss and sleep expiry cancel pending advancement. Movie and Live playback never offer a next episode.
- P08 adds the account default `player.sleep` with Off, 15, 30, 45, 60, 90 minutes and End of this video. Settings applies the default to a new viewing session. Fullscreen Quick Settings changes only the active session and omits the end option in Live. Choosing a duration starts a fresh deadline. Channel and episode changes retain the deadline. End of this video uses the active VOD item's ended event. The final minute shows a localized warning and remaining time. Expiry releases playback and saves allowed progress through the existing progress service. TV power remains under system control. Account reset restores both stored defaults.

## Implementation and contracts

- `src/settings/domain/definitions.js` declares both account preferences. `src/services/PlaybackPolicy.js` registers their scoped capabilities and validates current and next episode identity, same-season membership and explicit hide, lock and failure flags. P07 uses the same catalogue order as Details. It uses the currently loaded season and issues no lookup or playback request to determine eligibility.
- `src/services/SleepTimer.js` owns one absolute deadline per mounted player session. It uses injectable wall time and exposes start, restore, check, status, checkpoint and destroy. A check consumes an expired deadline before calling the expiry callback. Timed settings preserve their original deadline on visible and cold recovery. Session Off also survives cold recovery. An invalid or expired scoped marker is consumed before playback restoration.
- `src/pages/player/PlayerPage.js` owns the episode decision and invalidates it on source or lifecycle change. `src/components/VideoPlayer/VideoPlayer.{js,html,css}` owns the UI, layer disposal, countdown and playback stop. Quick Settings and information close before the next prompt opens. A Play now or elapsed countdown settles the managed layer before authorizing one next load. The player rechecks owner, source, end, sleep and eligibility before advancing.
- `src/pages/livetv/LiveTVPage.js` clears current and pending tune state at expiry. `src/services/PlaybackRecovery.js` and `src/main.js` carry the validated choice and deadline through the existing owner-scoped recovery marker. No separate persistent record, URLs, credentials, or storage schema change. `src/pages/settings/SettingsPage.js` and `src/i18n/{en,ar}.js` supply localized choices and notices using the selected numerals.

## Side effects and integration

The existing scoped composition enables P07 and P08. Legacy packages have neither option. Existing valid stored preferences and recovery records can be read after integration. Integrate after 05a, 08a and localization. To roll back the consumer, withdraw the two scoped capabilities and revert their mounted consumers and optional recovery checkpoint wiring. Keep the account store compatible with existing records.

## Verification and review

**AUTOMATED / SIMULATED · Node v20.12.2.** The initial targeted run failed on the missing sleep module. Final focused verification passed 157/157 and the full suite passed 369/369 against 358/358 at the baseline, with zero failed, skipped or cancelled cases. Tests cover an active same-season item, absent and restricted candidates, fake end versus native end path, Play now, cancelled Back, automatic expiry, background during a pending activation, absolute deadline across Live source changes, expiry and end collision, progress and source release, Arabic Live choices and scoped cold recovery. Source whitespace check passed.

```sh
node --test tests/{PlayerAutomation,PlaybackPreferences,PlayerPage,VideoPlayer,LiveTVRecovery,PlaybackRecovery,QuickSettings,SettingsPage}.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**UNVERIFIED.** Independent review, both isolated package builds, native webOS retry and visibility timing, physical remote and pointer input, 1920 × 1080 focus and layout, RTL and large type, and 250 ms feedback. No device, real account, provider stream or external network was used.

## Next agent

The last verified checkpoint is the green focused and full Node suites and clean source whitespace check. Review the separately reported candidate SHA against `75863b49b2fa96bc0df8ca366e5f9a1fc576b977`, focusing first on sleep expiry while the nested Quick Settings picker or Next is returning through Back. Run both isolated package builds after review and collect physical acceptance separately.

### Independent review correction checkpoint

Review of `6b3ee7cbd33706e24670123c62809dc0c31b96cb` found five playback and navigation gaps. Back now withdraws an advance even after a Play now or automatic dismissal has requested History traversal. End waits for the Resume layer to close and for native Back repair before mounting Next. Genuine playback of an ended item re-arms its ended handler for replay. Restoring sleep normalizes untimed checkpoints and propagates expiry, including a deadline crossed during restoration. Mini Live announces expiry on its visible details panel after the preview is released.

**AUTOMATED / SIMULATED · Node v20.12.2.** The first focused run reproduced all five findings. The corrected focused suite passed 144/144 and the full suite passed 376/376, with zero failures, skips or cancellations. Additional cases verify the native Back fallback delay and count one release and zero source opens when a cold deadline crosses during restore. The checkpoint is green Node suites and source whitespace. Next action is independent re-review of the correction SHA and both isolated package builds.

```sh
node --test tests/{PlayerAutomation,PlayerPage,LiveTVRecovery,VideoPlayer,QuickSettings,PlaybackRecovery}.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

### Visibility and cold recovery re-review checkpoint

Re-review of `07fb8469183f0aaedc43658897e82d5ee8006443` reproduced a queued native end crossing suspension. Player checks the current media's ended state before suspending, staging recovery or resuming. If the ended event follows a successful stage, sleep expiry removes only the unchanged marker from the same session and producer. An in-memory association identifies that producer until the marker is consumed or cleared. Account switching and a replacement player's marker remain protected, including identical serialized replacement data.

**AUTOMATED / SIMULATED · Node v20.12.2.** The failing tests covered an already-ended video before staging, a queued end after staging, and an identical marker superseded by a replacement player. The cross-owner control confirms an old owner's late expiry leaves the current owner's marker intact. The corrected focused run passed 141/141 and the full suite passed 380/380, with zero failures, skips or cancellations. The last checkpoint is green focused and full Node verification and source whitespace. Next action is independent re-review and isolated package builds.

```sh
node --test tests/{PlaybackRecovery,PlayerPage,VideoPlayer,PlayerAutomation}.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```
