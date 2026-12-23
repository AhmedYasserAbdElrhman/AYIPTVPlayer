# Part 05a — Playback controls and resume

## Status and provenance

Corrected candidate for independent re-review · 23 December 2026. Branch `codex/settings-part-05a-playback` at approved parent `08d93be6af8a5712cb27cfe65e6a887cb6583b0a`. The parent includes [Part 02 navigation](part-02-navigation.md), including its correction at `d15cd70`, and [Part 03a appearance](part-03a-appearance.md). Author `play_author` gpt-6.2-sol medium. Reviewer `play_review` gpt-6.2-sol high. Usage unavailable. No model escalation.

## Scope and outcomes

| Case | Effective behavior and options |
| --- | --- |
| P01 | Fullscreen controls hide after 2, 4, 6, or 10 seconds while playing, or stay visible. The default is 4 seconds. Pause, errors, and open playback dialogs keep the controls visible. Scoped mini Live has no control timer. |
| P02/P03 | Timeline Left/Right uses 5, 10, 15, or 30 seconds. VOD CH+/− uses 15, 30, 60, or 120 seconds. Defaults are 10/30. A single picker shows valid combinations and commits both values under one revision. Pointer seeks use the clicked timeline proportion and the same valid range boundaries. Episode navigation remains on the episode buttons. Live retains channel navigation. |
| P04 | Contain is the default. Crop to fill and Stretch set the existing video element's object fit, including Live mini and fullscreen. The Settings row explains cropping and distortion. Per-item fit is optional and deferred. |
| P05 | Ask is the default. Resume automatically seeks on the current ready item. Start over skips the automatic seek and leaves saved progress available. Ordinary movies and episodes use the same checks, including manual episode changes. Paused recovery uses the explicit recovery position and bypasses the question. |
| P06 | In Ask, the question defaults to 8 seconds with 15, 30, and Until answered available. Timeout continues from the start as before. Until answered pauses the item and resumes only if it was playing. Back dismisses the question through the existing managed History layer. |
| P09 | The fullscreen Info action opens a modal over the current view. It samples frame dimensions, contiguous buffered time and retry count once a second while open. It can show an allowlisted transport when a source adapter supplies an observation. The current native path does not expose verified transport evidence. |

P07 and P08 belong to Part 05b. Scoped playback capabilities use the existing opt-in. Default builds keep the legacy 4-second and 10/30 controls, contain fit, initial 8-second resume question and no Info button. Control timing, seek values and fit follow the committed snapshot while a player is mounted. Resume and its timeout are read for each newly loaded item. Account-scope reset uses each field's default with the existing coupled validation.

## Implementation and contracts

- `src/services/PlaybackPolicy.js` supplies `playbackPolicy(effective)`, `seekTarget(seconds, duration, ranges)`, `resumePosition(progress, duration, ranges)` and `streamInformation(video, transport, retries)`. Policy and sampling outputs are immutable. The position functions return `null` for unavailable targets. `src/settings/domain/definitions.js` adds fit, resume and prompt duration to the account-scope catalog. Existing cross-field validation rejects invalid seek pairs. No schema or migration change.
- `src/pages/settings/SettingsPage.js` localizes the rows and values in English and Arabic. It exposes the prompt duration under Ask and confirms seek values atomically using the existing picker and writer. Invalid combinations never enter the list.
- `src/components/VideoPlayer/VideoPlayer.{js,html,css}` owns the media observer, control timer and information layer. `seekTo(seconds, { exact })` returns whether the target was accepted. `onSeekReady(callback)` returns a disposer and keys notifications to the current load. `openStreamInformation()` returns whether the action opened. Part 08a may call it after closing its own layer. `getStreamInformation()` delivers a whitelisted snapshot or `null` without an active account and player. `load({ observedTransport })` can accept an adapter's verified HLS or TS observation for that load. The UI omits unknown fields and derives no bitrate. No account details or links enter the panel or its History state.
- `src/pages/player/{PlayerPage.js,player.css}`, `src/components/ResumeAlert/ResumeAlert.{js,html}`, `src/pages/livetv/LiveTVPage.js`, `src/pages/details/MediaDetailsPage.js`, and `src/main.js` wire the owner-bound reader, resume and transient Back. Player cancels its readiness listeners and invalidates a pending answer on background, source switch or terminal playback. Existing recovery retains the active item separately from the furthest episode for Continue. Details Back uses the active episode ID and season. The scoped Details progress fallback checks expiry through the existing progress reader.

## Side effects and integration

The app registers the six account preferences with the existing scoped capability map. P09 is an action with closed initial state and no preference record. The opt-in reader is injected by App into standalone and embedded Live players. No provider requests, dependency changes, stored URLs, or changes to account retention. Existing progress saves still use their owner binding and completion handling. Retry telemetry counts actual retry opens from the current item and resets on a new load. Live reconnects without an error do not count as retries.

Integrate after Part 02 and its Back correction. Part 05b may reuse the shared item preparation and the existing player events. Part 08a may reuse the Info action. Part 07 may provide a verified transport signal if its adapter has evidence. For consumer rollback, remove this part's capability registration and reader injection while retaining the account scope and valid saved records. Keep the scoped storage and retention mode compatible with existing data.

## Verification and review

**AUTOMATED · Node v20.12.2** — The first focused run found the missing policy module and reproduced missing consumer behavior for automatic resume, untimed resume and image fit. The final focused run passed 92/92. The final full run passed 258/258 against 243/243 at the parent with zero skipped or cancelled. Source whitespace check passed.

```sh
node --test tests/PlaybackPreferences.test.js tests/PlayerPage.test.js tests/VideoPlayer.test.js tests/LiveTVRecovery.test.js tests/SettingsPage.test.js tests/MediaDetails.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED** — Valid paired confirmation, account revision, seek boundaries, unknown duration, readiness disposal, 9/10s and 94/95% positions, preserved start-over progress, paused recovery, manual episode selection, suspension, overlay timing, decoder load count and redacted stream sampling with Back. Existing legacy and Live recovery suites remain green.

**UNVERIFIED** — Independent review, isolated default and opt-in packages, browser pointer and native decoder behavior, 4:3/16:9/ultrawide visual checks in mini and fullscreen, physical remote/native Back, target LG generation and 250 ms feedback measurements. No physical LG, real account, provider stream or external network was used. Verified transport display requires a source adapter that can attest it.

## Next agent

The last verified checkpoint is green full and focused Node suites and the source whitespace check. The candidate SHA is reported separately after the authorized local commit. The next action is independent review of the exact baseline-to-candidate diff, followed by default and opt-in builds run by the Orchestrator. Check read-only information timing, combined Back with an in-flight prompt or info layer, and scope disablement before integration. Perform browser and authorized device acceptance against a synthetic account when the device stage is approved.

### Correction checkpoint

Independent review of `343882a9d6c026f85d5a1a6a0c9ef9c0ce254cc2` identified three playback defects. Four focused regressions reproduced them on the reviewed revision.

| Finding | Correction and evidence |
| --- | --- |
| P1 · Resume could stack above Info during media readiness. Backgrounding could leave a hidden Info layer consuming input. | Readiness waits while Info is open or closing. The current readiness observer is checked after its History layer has closed. Backgrounding invalidates the deferred observer. The real Back handler tests cover dismissal, background, one active layer, and return to player input. |
| P2 · Paused recovery could seek to the nearest available boundary and lose its original target. | Recovery keeps the exact target through metadata, progress, duration changes and retries until the range admits it. An unconfirmed target stays available to recovery and is excluded from watched progress. The short-range fixture expands in steps and confirms one successful seek while paused. |
| P2 · Unknown VOD duration could leave stale timeline state after a source change. | Each scoped load clears the previous fill and timestamps. Metadata and duration changes report the active source's duration when known. The source-change fixture verifies the placeholder and later update. |

**AUTOMATED** — Corrected focused suite 96/96 and full suite 262/262, zero skips or cancellations. The last verified checkpoint includes source whitespace verification. The next action is independent re-review of the correction and isolated package verification on the reported correction SHA. No browser, physical LG or provider was used for this correction.

### Second correction checkpoint

Re-review of `ab8dbefa0491993601502b707b1140595a8e7f6c` found two remaining cases. Focused tests reproduced both defects before the repair.

| Finding | Correction and evidence |
| --- | --- |
| P2 · After the Info fallback, a late paired native pop could also dismiss Resume. | The follow-up readiness check waits through the native Back repair window when fallback handled the first traversal. The real Back handler test drives the 100 ms fallback, verifies that media readiness cannot open a layer during repair, sends a late native pop, and checks that Resume opens over the repaired player after the window. |
| P2 · Recovery beyond the known duration could leave an impossible target blocking future progress. | A definitive shorter duration retires the pending target before a seek. The test verifies unknown duration retains the target, 90 seconds rejects a 120-second target, and subsequent playback can save progress and supply a fresh suspension position. |

**AUTOMATED** — Focused suite 98/98 and full suite 264/264, zero skips or cancellations. The next action is independent re-review and isolated default and opt-in builds on the reported correction SHA. Native hardware delivery remains unverified.

### Third correction checkpoint

Re-review of `dc3218dbced7c1f60b6f522ae3f16c6a15845bb5` identified a terminal Live transition during native Back repair and a recovery target in a persistent gap. Five focused regressions reproduced the failures before the fix.

| Finding | Correction and evidence |
| --- | --- |
| P1 · Terminal Live error during Info dismissal could navigate before native Back repair finished and restore a stopped fullscreen view. | One settlement now owns both resume-readiness checks and terminal playback notifications after Info. It waits until the repair window ends. The actual Live error binding and real Back handler are exercised with errors before and after Info pops. New source loads, Stop, destroy and loss of the current owner prevent retired work from acting. The tests also deliver an already-queued callback after retune and after destroy. |
| P2 · A target inside a persistent seekable gap could block saves even after playback advanced. | Paused recovery keeps the exact target. When confirmed media playback advances with the target still unavailable, its actual position supersedes that target. The test confirms progress and suspension saves use the actual position and a later range expansion does not jump backward or forward to the retired target. |

**AUTOMATED** — Focused suite 103/103, full suite 269/269, zero skips or cancellations. The last checkpoint is green source and test verification. Independent re-review and the Orchestrator's isolated builds are next on the reported correction SHA. Browser and native LG delivery remain unverified.
