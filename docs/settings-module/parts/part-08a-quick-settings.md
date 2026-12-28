# Part 08a — Quick Settings

## Status and provenance

Candidate for independent review on 23 December 2026. Branch `codex/settings-part-08a-quick-settings` starts from integration `7cf4a8dc20d392404bb695f52b11a909c4821cbf` (311 automated checks). Direct dependencies are [Appearance](part-03a-appearance.md) at `08d93be`, [Playback controls and resume](part-05a-playback.md), and [Live output](part-07a-live-output.md) through the correction integrated at the part baseline.

Author `quick_author` gpt-6.2-sol medium. Reviewer `quick_review` gpt-6.2-sol high. Usage unavailable. No model escalation.

## Scope and outcomes

| Case | Effective behavior |
| --- | --- |
| NAV5 | The scoped standalone player and embedded fullscreen Live expose a labeled gear. The bilingual panel shows per-item fit and sampled stream information. It suspends control auto-hide and blocks underlying input. Back and Close return to the gear. Nested selection gets the first Back. |
| NAV5 / P04 | Preview changes only the current video presentation and rolls back on timeout, cancel, background, terminal error and source replacement. Keep applies an item fit through same-source retries and mini/fullscreen changes. A new item starts with the saved account default. The separate Save as default action commits `player.fit` under the existing account revision. The initial default remains Contain. |
| M07 | Audio and caption rows require an injected verified switching adapter and at least two available choices in that group. A selection is temporary. A same-item native reload restores the stable logical choice when the adapter reports it again. A new item enumerates its own choices. The current native path has no verified switching adapter. |

The default package keeps its existing player controls. M01–M06, sleep scheduling, caption rendering and external caption lookup remain outside this part.

## Implementation and contracts

- `src/components/QuickSettings/QuickSettings.{js,html,css}` owns the temporary dialog, sampled read-only values, row focus and one History entry. Its row descriptors connect localized choices to `SettingPicker`, which owns selection and a second History entry. The existing picker preserves the restore timer and explicit confirmed choices. Teardown cancels delayed template delivery and releases document listeners, focus, sampling and nested History.
- `src/components/VideoPlayer/VideoPlayer.{js,html,css}` owns the gear, fit precedence, paused/playing state, media source and modal arbitration. Resume readiness waits for Quick Settings and any native Back repair to settle. Terminal callbacks wait for the dialog and picker to close. Retune, Stop, destruction and owner retirement invalidate retired effects. The panel and P09 use the same redacted stream fields.
- `src/services/PlaybackPolicy.js` supplies the shared catalog fit choices and bilingual descriptions. The existing Settings page consumes the same copy. `src/main.js` injects a narrow, owner-bound account fit command into the standalone and embedded players. Preview lives in the mounted player and has no persistence. Keeping fit bypasses no existing validation and uses a catalog value. The account write keeps the existing typed schema, revision conflict and effect behavior.
- `src/services/MediaTracks.js` uses a per-item adapter with `verified: true`, synchronous `read(kind)` and `select(kind, id)`, and optional `subscribe(callback)` returning a disposer. Read returns `{ options, selected, switchable }` with stable source-local IDs. Selection returns true only when switching succeeds. Adapter notifications must describe the current load. Sampled rows show safe language tags, numbered Unknown language, and explicit Default/Off roles. Choices and IDs stay in memory. The only positive switch evidence is synthetic.

## Side effects and integration

Use `VITE_SETTINGS_MODULE=1` under the existing approved scoped mode. No new preferences, migration, account data, dependencies, provider traffic or video requests are introduced by the panel. Stream rows use the existing sanitized media facts and omit unknown fields. The panel runs on the existing video node and does not tune or toggle it. Scoped revert can remove the gear and fit composition while retaining valid saved data, retention and account access guards.

## Verification and review

**AUTOMATED · Node v20.12.2** — The focused red run failed on the missing Quick Settings and MediaTracks modules. The focused candidate passes 138/138. The full suite passes 321/321 against the approved 311/311 baseline, with zero failures, skips or cancellations.

```sh
node --test tests/QuickSettings.test.js tests/MediaTracks.test.js tests/PlayerPage.test.js tests/VideoPlayer.test.js tests/LiveTVRecovery.test.js tests/LiveEntryPoints.test.js tests/PlaybackPreferences.test.js tests/SettingsPage.test.js tests/SettingsArchitecture.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED** — Twenty panel and picker cycles on the same playing video retained one load and one play call, no active sampling interval or mounted panel after each dismissal, and no sustained History or timer growth. Coverage includes remote, pointer and popstate input, RTL preview and explicit default save, pause preservation, late template cancellation, Resume readiness, terminal error and preview restoration, fullscreen Live and an already queued retry. Track fixture coverage includes absent capabilities, one choice, multiple choices, non-switchable options, delayed retry restoration and new source disposal.

**UNVERIFIED** — Independent review, isolated default and opt-in Vite builds, visible-feedback timings, real browser layout and focus, LG remote/native event timing and track output on physical devices. No authorized physical LG generation or verified production track adapter has been established. No real account, provider or physical TV was used.

## Next agent

The last checkpoint is green focused and full Node verification and the source whitespace check. Review the exact baseline-to-candidate diff on the separately reported SHA. Run both isolated packages and verify template and CSS bundling, then exercise Arabic and 130% sizing, changing video backgrounds, native Back repair, focus after auto-hide, and paired preview and account-write failure paths. The later sleep part can supply another row descriptor to the Quick Settings chooser and keep its countdown and cancellation in the player lifecycle. Add native track rows only when an adapter can attest actual selection and stable retry identity.

### Review correction checkpoint

Independent review of `9a4c0aa95940d7b06c5a6fc39ea382f7f1222914` identified five reproducible checks that failed against that source.

| Finding | Correction and evidence |
| --- | --- |
| Terminal playback after picker Back fallback could clear pending native History repair. | All automatic Quick Settings traversals wait through the repair window. The real Back handler regression drives the picker fallback, terminal error and paired late pop, then observes one panel traversal and one terminal notification. |
| An outstanding Live admission could dismiss a newly opened panel instead of exiting fullscreen on failure. | Scoped Live prevents new playback layers while the channel check is in flight. The embedded Live fixture attempts to open the gear and confirms that failure traverses fullscreen once and leaves the reason available. |
| The retry overlay could cover the panel. | The panel stacks above player error feedback. The shared selection dialog remains above the panel. |
| Dynamic track changes left a stale picker. | Track rows withdraw while the decoder reloads and reappear on a current adapter signal. Removed or changed choices retire the picker and restore the closest available panel row. |
| Two dark backdrops obscured fit previews. | The shared picker uses a lighter playback backdrop and the parent card is hidden during fit preview, keeping the playing image visible behind the selection. |

**AUTOMATED / SIMULATED** — The focused suite passes 142/142 and the full suite passes 325/325, with zero failures, skips or cancellations. The last author checkpoint is green Node verification and whitespace and staged sensitive-pattern checks. Next action is re-review of the correction SHA and both isolated package builds. CSS layering is checked from source. Browser rendering and physical LG behavior are unverified.

### Second review correction checkpoint

Re-review of `8721059ed704711018e0a61aa5b17bdb39598987` found that a terminal error or media end could close Quick Settings between a nested pop-first Back and its paired native key. The shared History handler now retains the pop-first key window across programmatic traversals. Explicit input and navigation resets still clear the window. The existing fallback repair handles key-first delivery.

**AUTOMATED / SIMULATED** — Both new cases failed on the reviewed candidate. Each now verifies the paired key is consumed after the panel closes and a later explicit Back still works. The focused suite passes 144/144 and the full suite passes 327/327, with zero failures, skips or cancellations. The final author checkpoint is the green focused/full suites, staged whitespace and sensitive-pattern checks. Re-review and both isolated package builds are next on the separately reported revision. Physical LG delivery remains unverified.
