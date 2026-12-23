# Part 07a — Live output

## Status and provenance

Candidate for independent review · 23 December 2026. Branch `codex/settings-part-07a-live-output` at approved baseline `808b893242aa44088011c78369e25e361e0196b9`. Dependencies are [Playback controls and resume](part-05a-playback.md) and [Account isolation](part-06-account-isolation.md). Author `live_author` gpt-6.2-sol medium. Reviewer `live_review` gpt-6.2-sol high. Usage unavailable. No model escalation.

## Scope and outcomes

| Case | Effective behavior |
| --- | --- |
| L01 | Auto uses the eligible channel declaration or permitted HLS. A provider's nonempty output list is authoritative. HLS can be selected explicitly for the next tune. Direct MPEG-TS remains gated on provider permission and target-device evidence. A conflict shows the reason and offers Use Auto once when eligible, preserving the saved choice. |
| L04 | Remote OK and pointer share the same activation. Mini then fullscreen is the default. The fullscreen option promotes the same video on the first selection. CH changes the channel in place and Back returns to preview. |
| L06 | Current policy is the default. One automatic retry and manual reconnect apply from the next load. Manual OK is available after eligible network and timeout failures. Decoder errors are terminal. Back cancels a pending automatic retry. |

L02, L03, L05, L07 and L08 remain assigned to a later part.

## Implementation and contracts

- `LiveOutputPolicy.js` resolves known Xtream Live outputs and localized format and reason labels. `LiveService.resolvePlayback` checks the current owner, verified provider session, expiry, channel ID and explicit channel lock before constructing a selected URL. `AuthResponse.js` preserves the provider list for this decision. Raw channel declarations come directly from the catalogue. The existing router builds the final URL without altering movie, episode or catch-up URLs.
- `LiveTVPage.js` and its template and styles share activation for list OK and pointer. Embedded CH and restoration go through the same preparation. The current filtered list remains the navigation context. The preview status and fullscreen subtitle and Info expose the selection and reason. The selected format is a source choice. Media observations remain on the separate P09 contract.
- `main.js` routes scoped Home history and favorites without history through `PlayerPage.js`. Standalone playback resolves the current catalogue against the active source before loading. A blocked selection keeps Back available and shows one-time Auto when eligible. The standalone page keeps its existing fullscreen presentation.
- `PlaybackReference.js` and `PlaybackRecovery.js` verify matching owner, source and channel separately from the old Live extension. Recovery can tune the same channel with current preferences after an output change. Recovery markers still contain scoped references and safe list state. No URL or output-selection reason is persisted in the marker.
- `definitions.js`, `SettingsPage.js` and App compose account-scoped `live.output`, `live.openMode` and `player.retry` controls with English and Arabic names, choices, and help. The existing account revision and default reset behavior apply. The playback boundary activates pending settings. Direct TS remains a recognized stored value so an older selection can be explained and recovered without altering the account record.
- `VideoPlayer.js` snapshots reconnect policy on load. Existing HTTP error-4 eligibility uses the selected Live format where available. Automatic budget and manual retry eligibility are independent. Retry callbacks are guarded by the currently scheduled timer. Existing source replacement, suspension, Stop, destruction and Info layer settlement retain their cancellation behavior.

## Side effects and integration

The default package uses existing unscoped tuning. The opt-in scoped package activates the controls and the provider decision together. No dependencies, migration version, startup probes, parallel format requests, logs with source links, or hardware capability claims were introduced. To roll back the consumer, remove its capability registration and scoped Live session injection together while preserving the account-owned records and the T6 guards.

## Verification and review

**AUTOMATED · Node v20.12.2** — The first focused run reproduced absent resolution and two retry defects. Standalone coverage reproduced the missing guarded preparation. The final focused suite passed 112/112 and the full suite passed 283/283, up from 269/269. No skips or cancellations. Source whitespace check passed.

```sh
node --test tests/LiveEntryPoints.test.js tests/LiveOutputPolicy.test.js tests/LiveTVRecovery.test.js tests/PlaybackRecovery.test.js tests/VideoPlayer.test.js tests/PlayerPage.test.js tests/SettingsPage.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED** — Output normalization and restrictions, displaced saved TS, explicit Auto consent, admission before URL construction, old history and favorite input, stale catalogue, list activation and CH mode, recovery extension and source checks, deferred preference activation, zero and one retry, and Back with a queued timer. The existing Info and standalone playback regressions also pass.

**UNVERIFIED** — Independent review, default and opt-in package builds, simulated browser pointer and physical LG remote acceptance, decoder and hardware compatibility, and visible-feedback timing. No provider stream, real account or physical TV was used.

## Next agent

The last verified checkpoint is green focused and full Node suites and a clean whitespace check. The next action is independent review of the reported baseline-to-candidate SHA, especially channel access checks, fullscreen and Info Back interactions, and recovery with changed output. The Orchestrator should then run isolated default and opted-in builds on that SHA. Physical HLS and direct MPEG-TS acceptance remains pending authorized device testing.

### Independent review correction checkpoint

Independent review of `684ad0ad2d225e89854f9cd5e094f3667b4ab345` found issues in consent, Back, terminal playback, fullscreen intent and admission. Nine focused regressions reproduced the defects.

| Finding | Correction and evidence |
| --- | --- |
| Repeated activation implicitly accepted Auto | A denied channel stays denied when its card is activated again. The dedicated Auto control requires a fresh input. Standalone failure focuses Back and offers Auto through a separate action. |
| Native Back could traverse twice | The active scoped Live list, fullscreen and standalone views register with the existing History handler. The originating key reaches the handler. Paired pop-first, key-first and late-pop fixtures cover embedded preview and standalone exit. |
| Info dismissal could leave an automatic reconnect queued | Info key and History dismissal invalidate the pending timer. The fixture delivers an already queued callback and verifies zero additional native loads. |
| Terminal playback could restart | Decoder failure blocks manual OK, pointer Play, later autoplay and same-source foreground recovery. Error 4 displays a load failure without diagnosing the format. |
| A blocked CH or recovery tune lost fullscreen intent | Explicit Auto retains the attempted presentation. Removed or mismatched restored channels leave the list focused with a reason. |
| Warm Home data and recorded extensions could enter Live admission | Scoped Live list entry and standalone opening refresh the catalogue and share any in-flight list fetch. Current catalogue data drives admission. Scoped history and recovery carry validated identities without rebuilding their recorded Live URLs. |

The last checkpoint is green `node --test` verification. The focused suites above passed 126/126 and the full suite passed 297/297, with zero skips or cancellations. The whitespace and sensitive-pattern checks passed. The next action is re-review of the reported correction SHA, followed by both isolated package builds. Physical LG and direct MPEG-TS evidence remain pending.

### Second independent review correction checkpoint

Re-review of `da7033e428726adbac572be0c09340bc92113f70` found lost Live intent when suspending Info with an eligible retry and stale access across tunes or reconnects. Seven focused tests reproduced the findings.

- Both pages pause before closing Info so the pending retry contributes to foreground intent. Background invalidates pending work. An Info pop belonging to a close that started in the background preserves the newer foreground check.
- Scoped explicit list and CH activation and Auto consent check the current provider catalogue before constructing a URL or recording history. Initial Live recovery consumes the fresh list from that mount. Concurrent requests share in-flight catalogue work. Last intent wins, and background, Back, destruction and owner changes retire old results. Focus movement leaves playback and catalogue requests alone.
- A scoped foreground, automatic or manual reconnect checks the same live channel, selected output, current account generation, source and actual provider session expiry before opening the existing URL. A removed channel, explicit lock, unavailable catalogue, expiry or format restriction ends the attempt with the relevant reason. A pending check cannot reopen after Back, hide or source replacement.

Final focused Node suites passed 136/136 and the full suite passed 307/307 with zero skips or cancellations. Whitespace and added-line sensitive-pattern checks passed. The next action is re-review of the exact correction SHA, then both isolated package builds. Physical LG and direct MPEG-TS remain unverified.

### Third independent review correction checkpoint

Re-review of `6bc2e89fa7e8ee8fbaadec24a3695b980daded17` found that transient catalogue failures could disable manual reconnect and an interrupted embedded tune could leave a stale checking message. Three tests reproduced those failures before the correction.

Live admission distinguishes a catalogue failure from a confirmed unavailable channel, provider access denial and expiry. A temporary failure reports that channel availability could not be checked and retains manual OK. Every subsequent attempt still requires fresh admission before opening the existing URL. Pending embedded availability checks restore the preceding status when canceled on Back, background or an explicit return to the playing channel. Late results cannot redraw or tune after cancellation.

Final focused Node suites passed 140/140 and the full suite passed 311/311 with zero skips or cancellations. Fixtures cover temporary error followed by successful manual reconnect, a malformed response shared with Home, provider denial, and canceled initial and CH checks whose results arrive late. The last checkpoint includes whitespace and added-line sensitive-pattern checks. The next action is independent re-review and both isolated package builds. Physical LG and direct MPEG-TS evidence remain pending.
