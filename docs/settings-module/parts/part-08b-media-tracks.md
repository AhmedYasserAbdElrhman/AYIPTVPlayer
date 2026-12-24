# Part 08b — Media tracks

## Status and provenance

Candidate for independent review on 23 December 2026. Branch `codex/settings-part-08b-media-tracks` starts from integration `7abb156b62f20009da78c9bea9600ea43a20c8c9` (395 checks). Dependencies include [Quick Settings](part-08a-quick-settings.md) at `e7ab8cc` and [Localization](part-04-localization.md) at `75863b4`.

Author `tracks_author` gpt-6.2-sol medium. Reviewer `tracks_review` gpt-6.2-sol high. Usage unavailable. No model escalation.

## Scope and outcomes

| Case | Effective behavior with a verified adapter |
| --- | --- |
| M01 · `audio.language` | Source default remains the initial policy. UI language, Arabic, English and additional catalogued tags apply when metadata arrives. Selection ranks an exact tag first, then the base language, then the adapter's default. The adapter supplies only verified choices to Settings. |
| M02 · `audio.description` | Standard is the initial value. Prefer description uses positively tagged tracks within the matching language tier. Missing description metadata never implies description. |
| M03 · `captions.mode` | Source behavior is the initial value. Preferred language, different audio language, optional off and tagged forced only use adapter metadata. Optional off and forced-only preserve explicit forced tracks and preserve playback output when missing metadata makes automatic removal unsafe. Different-language activation uses the actual selected audio tag. Text embedded in the image remains visible. |
| M04 · `captions.language`, `captions.sdh` | UI language and Normal are the initial values. Explicit language or SDH preferences use exact then base tags and explicit metadata. Quick Settings shows numbered Unknown language labels and known type badges. The adapter replaces tracks atomically within each kind. |
| M05 · `captions.size`, `captions.color`, `captions.background` | Defaults are 100%, white and translucent. An Arabic two-line sample previews the selected style within the dialog. Confirm writes the account preference. The player applies the saved style to verified managed cues and displays a transparent-background contrast note in Settings. |
| M06 · `captions.position`, `captions.delayMs` | Bottom is the account default. Managed captions can move to the top or rise above visible controls. Quick Settings shows a temporary delay from −5000 to +5000 ms in 250 ms steps, with positive values showing text later. Delay starts at zero for a new item. Same-item retries and seeks calculate from the media time and original cue timestamps. |
| M07 · `tracks.choose` | Verified switchable groups with meaningful alternatives appear in the existing Quick Settings. A manual choice wins while the selected ID is available and is restored when it returns after a same-item retry. A new item enumerates independently. Track and delay confirmations keep the existing video node, play state and request count. |

## Implementation and contracts

- `src/settings/domain/definitions.js` adds account-owned Audio and captions defaults, validated choices and localized keys. Preferences follow the existing account revision and reset paths. Delay, selected tracks and cues are item-local memory. Settings uses `MediaTrackText.js` and the same caption styles as playback through `CaptionCues.js`. The preview sample has independent typography, and a canceled preview writes nothing.
- `src/services/MediaTracks.js` extends the existing synchronous per-item contract. A source adapter attests `verified: true` and implements `read(kind)` and `select(kind, id)`. A read reports `{ options, selected, switchable, defaultId, forcedKnown }`. A track can report `language`, `role` (`default` or `off`), and explicit `description`, `forced`, `sdh` or `managed` flags. `forcedKnown: true` attests complete forced metadata. An unavailable read returns null. A selector returns true only after changing actual output and enforcing at most one selected track per kind. `subscribe(notify)` may return a disposer and is required for metadata that arrives after native metadata readiness. Optional `beforeLoad(facts)` invalidates stale decoder information. Reads and notifications must describe the current load. Stable source-local IDs remain private to playback.
- A managed adapter additionally attests `managedCues: true` and provides `readCues(trackId, time)` returning a bounded current time window of plain-text cues with finite start and end times in seconds. It owns suppression of duplicate native rendering for managed tracks. The player uses text nodes, renders only the selected managed track, and clears cues across seek, error, end, source change, retirement and disposal. Offsets never mutate the cues.
- `src/main.js` accepts an opt-in `createApp(mediaTracks)` composition with verified `createAdapter(video, facts)` and per-setting capabilities. Style capabilities additionally require the composition's managed-cue attestation. Both standalone `PlayerPage` and embedded `LiveTVPage` pass the factory to `VideoPlayer`. Source facts contain Live status and optional observed/requested transport. Per-item `trackAdapter` remains an injection path for existing callers.

## Side effects and integration

The default app composition has no verified production adapter. It keeps Audio and captions and unsupported selectors unavailable, with existing video controls and stream information intact. A verified deployment uses the existing scoped mode and supplies only capabilities it can demonstrate. Definitions add fields to the existing account preference map with no schema migration. Defaults are refreshed from the ready owner snapshot and applied when source metadata is available. No cues, track IDs or delay are written to storage, records, history, logs or diagnostics. There are no new dependencies, provider lookups or additional source requests.

To roll back exposure, omit the media registration or its affected capability choices. Existing valid account records and owner enforcement remain usable. External lookup remains under D5.

## Verification and review

**AUTOMATED / SIMULATED · Node v20.12.2.** The initial focused run failed on absent track policy and delay APIs. Follow-up red cases covered absent Settings choices, source behavior overriding native output, and unsafe forced-metadata fallback. The focused gate passed 217/217 and the full suite passed 404/404 against the 395/395 baseline, with zero failures, skips and cancellations. Fixtures cover unavailable, single and multiple tracks, late metadata, selection failure and retry, exact and base tag matching, missing forced metadata, temporary precedence, safe cue text and timing, Arabic previews, VOD item replacement, and an embedded Live reconnect with the player paused.

```sh
node --test tests/{MediaTracks,PlayerPage,VideoPlayer,LiveTVRecovery,LiveEntryPoints,QuickSettings,SettingsPage,SettingsArchitecture,Preferences,SettingsContracts}.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**UNVERIFIED.** Independent review, default/scoped package builds, visible-feedback timings, browser rendering and native events, audible audio switching, caption placement and timing on physical LG hardware. No physical LG generation, real provider, production account, or verified production track adapter was used.

## Next agent

Last verified checkpoint is green focused and full automated testing with whitespace, ownership and staged sensitive-pattern checks. The handoff SHA is reported separately. Review the exact candidate from the approved base and run both isolated builds through the Orchestrator. Before enabling a real adapter, verify audible switching and retry behavior on an authorized VOD and Live source, verify delayed metadata and no overlapping native/app captions, and exercise positive and negative offsets, seek, controls, large text and changing video backgrounds on each claimed physical LG generation.

### Independent review correction checkpoint

The initial candidate `f49d3f1c7721e82f0a72187f9b153ebbe88daa7e` passed 404 automated tests and both isolated package builds. Independent review identified defects in caption policy, cue rendering cadence, adapter replacement on a Live alternate, and the composition import's startup side effect. The clean assigned candidate and integration base have been verified. Next action is to reproduce each defect with a focused test.

- The UI-language token now resolves to the active interface locale. Forced-only and optional-off modes keep an active forced or potentially forced track when an unrelated forced track is offered. Returning to source behavior can restore an explicit Off option when the initial selection was null. The Settings help links language and SDH preferences to automatic caption activation.
- Managed captions use one cancellable video-frame callback, with a browser animation-frame fallback. They read the media clock on each rendered frame and discard queued work after stop, buffering, disposal, source replacement or play rejection. A rejected play clears displayed cues.
- The alternate transport replaces the source adapter and retires source-local IDs. The factory receives the alternate's requested transport. Same-source reloads keep the adapter and manual choice.
- The side-effect-free composition import remains in `src/main.js`. The HTML entry now loads `src/boot.js` to initialize the default app. The script entry line uses LF for the repository whitespace check, with the other HTML lines kept as they were.

**AUTOMATED / SIMULATED · Node v20.12.2.** Five red checks reproduced the reported regressions. The correction passes 243/243 focused checks and 409/409 full checks with zero skips or cancellations. The short-cue fixture drives a video frame between native time updates and verifies that a late frame callback cannot revive a cue after play rejection. The alternate fixture reuses the same ID on both transports and observes a fresh adapter, the saved preference, and retirement of the HLS subscription.

The last verified checkpoint is green focused and full suites plus owned-path, staged whitespace and sensitive-pattern checks. Re-review the separately reported correction SHA and repeat both isolated builds because the entry module changed. Browser cadence, visible feedback, physical LG playback and authorized VOD and Live track output remain unverified. Hardware-specific options remain gated.

### Second independent review checkpoint

The assigned branch is clean at `edd091a0ea0fa3d9292c030fada988c0cd545528` and retains the approved integration baseline. Remaining findings cover forced-caption precedence and optional Off, an omitted initial caption selection, audio description's default track language, and safe defaults in capability registration. Next action is to reproduce these cases, including a synthetic login through the actual application composition.

Preferred and different-language caption activation preserve active forced and potentially forced output. Optional Off can suppress a classified ordinary track when only unrelated forced tracks are offered. Returning to source behavior recognizes an explicit Off choice when the initial selection is null or omitted. The audio description policy resolves the actual default track language before considering a Default shortcut or the active track. Composition includes safe catalog defaults alongside demonstrated values and ignores capability lists with no supported alternatives.

**AUTOMATED / SIMULATED · Node v20.12.2.** Five focused findings reproduced before correction. The new composition regression signs in via the actual account-binding path with a synthetic provider, reaches a ready Settings bridge, verifies Source default and Arabic are offered, and commits Arabic. The broader focused gate passed 247/247 and the full Node suite passed 413/413 with zero failures, skips or cancellations. This checkpoint also includes the staged file ownership, whitespace and sensitive-pattern checks. Send the separately reported correction SHA for independent re-review and fresh isolated builds. Physical LG verification and production capability registration remain pending.
