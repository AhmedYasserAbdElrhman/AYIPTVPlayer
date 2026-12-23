# Part 07b — Live options

## Status and provenance

Candidate for independent review on 23 December 2026. Branch `codex/settings-part-07b-live-options` starts at approved integration baseline `5d3e440869282716ae9c8c16a4eaa1dfed60608a` (380 checks). Dependencies are [Live output](part-07a-live-output.md), [Quick Settings](part-08a-quick-settings.md) and [player automation](part-05b-player-automation.md). Author `live_options_author` gpt-6.2-sol medium. Reviewer `live_options_review` gpt-6.2-sol high. No model escalation. Usage unavailable.

## Scope and outcomes

| Case | Effective behavior |
| --- | --- |
| L02 | Fullscreen Quick Settings can save a supported output for the active channel or choose Use global to remove its exception. Saving defers application to the next tune. Reopen now is a separate confirmation when the saved exception differs from the current tune. One-time Auto takes precedence, then the channel exception and global output. |
| L03 | Off by default. The bounded player path can attempt one proven alternate after eligible automatic retries under Auto. Production capability registration withholds the control while there is one proven output. Synthetic capability exercises both formats. |
| L05 | Stop at the end by default. Wrapping uses the filtered order for channel switching in both directions. Empty and singleton results cannot tune. Standalone scoped Live hides channel buttons without navigation context. |
| L07 | Reconnect if active is the default. Wait for OK releases the previous source on hide and requires confirmation on same-document return or recreation. Cold recovery renders an actionable prompt before any media load. VOD stays paused under its existing rules. |
| L08 | Conservative initial HLS rate remains withheld. Physical LG evidence for the initial HLS rate hint is pending. |

## Implementation and contracts

- `LiveChannelOutput.js` and the scoped account data cleaner store supported exceptions in the existing owner- and source-bound account data collection as a channel ID to output map. Use global removes the ID. Guards retire editors from a previous account generation. Account retention and purge cover the collection. Global preference reset restores the registered defaults. Existing records without the collection inherit.
- `LiveOutputPolicy.js` and `LiveService.js` resolve output after current account, source, lock, provider and channel admission. A previously valid exception that has become unavailable remains saved and can offer one-time Auto. A verified alternate rechecks current catalogue and output permissions before building a URL. Explicit choices, manual mode, authorization or lock failure, decoder errors and ambiguous source error 4 skip alternate selection. The startup timeout and network error path is bounded by the existing retry policy. The alternate uses the current video and history entry and cannot start a second automatic cycle.
- `main.js`, `PlaybackRecovery.js`, `LiveTVPage.js` and `PlayerPage.js` route scoped list, Home history, favorites and both recovery surfaces through the same output decision. A standalone recovered Live reference can be staged again while waiting. Pending cold waits retain the existing sleep deadline. No URL or output choice is added to persistent recovery markers.
- `VideoPlayer.js` owns source release, foreground consent, explicit reopen after Quick Settings history settlement, and alternate load cancellation. The current media and attempt checks discard stale retry work. The CSS toggles standalone channel controls. Settings and playback status provide English and Arabic labels.

## Side effects and integration

Integrate after 07a and 05b. The scoped composition enables channel controls and return options. The legacy playback path retains its prior default policy. Existing legacy and scoped data remain readable. The scoped channel map uses the existing storage version and account deletion route. Rollback should remove the new consumers and capability registrations together. Preserve the owner-bound records and T6 admission guards.

## Verification and review

**AUTOMATED / SIMULATED · Node v20.12.2.** Red fixtures reproduced missing precedence, alternate selection, wrap, cold wait, bounded player fallback and source release. Focused verification passed 219/219 and the full suite passed 388/388, up from 380/380. Zero failures, cancellations or skips. Fixtures cover explicit choice precedence, synthetic direct TS evidence, bounded loads, owner/source isolation and stale editor, filtered wrap, singleton suppression, standalone deferred confirmation, embedded recreation, playback recovery, and sleep and VOD regressions. Source whitespace and added-line sensitive-pattern checks passed.

```sh
node --test tests/{LiveOutputPolicy,LiveTVRecovery,LiveEntryPoints,PlaybackRecovery,VideoPlayer,PlayerPage,SettingsPage,QuickSettings,PlayerAutomation,Preferences}.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**UNVERIFIED.** Independent review, default and opted-in isolated package builds, native webOS visibility and History timing, physical remote and pointer input, 1920 × 1080 focus and layout, RTL and large type, and 250 ms visible feedback. Direct continuous MPEG-TS and the conservative HLS initial rate remain without physical evidence. No real accounts, provider streams, devices or external network were used.

## Next agent

The last verified checkpoint is green focused and full Node suites plus clean source whitespace. Review the separately reported candidate SHA against the approved baseline. Start with wake then Back during playback admission, sleep expiry while waiting, nested Quick Settings reopen and cancellation of the alternate. The Orchestrator should then run both package builds on the reported SHA. A verified, permitted physical continuous MPEG-TS test is required before enabling its choice and alternate capability. L08 requires a separate authorized multivariant HLS trial measuring initial motion, stalls and transfer.

### Independent review correction checkpoint

Review of `27cb90003f52b3252a3aebc8aa8061bab7cb4e75` found gaps in explicit reopen, fullscreen wait, interrupted cold recovery and verified alternate admission.

- A denied embedded reopen releases the old source. Reopen carries the accepted channel choice through fresh admission. Standalone reopens hold retries and playback layers while admission is pending and use the current sleep checkpoint.
- The fullscreen wait status includes a focused Reconnect button that shares the remote OK action. A suspended standalone reopen uses that action while the old player is mounted. Successful admission clears the pending return intent.
- An embedded cold recovery retains the pending channel, presentation, reference and sleep state through another suspension during admission. The pending attempt is retired. A new consent can cause at most one fresh admission.
- Both player routes pass the device capability through alternate selection and later reconnect admission. The production capability remains HLS-only. The exercised TS route used a synthetic reader and catalogue.

**AUTOMATED / SIMULATED · Node v20.12.2.** Four focused fixtures reproduced the findings before correction. The focused suite passed 224/224 and the full suite passed 393/393, without skips or cancellations. The added integration fixture passes the verified synthetic alternate through both player routes and their subsequent admission checks. Last verified checkpoint includes the two green Node suites, whitespace and sensitive-pattern checks. Next action is independent re-review of the correction SHA and isolated default and opted-in builds. Physical LG evidence remains pending.

### Reconnect focus re-review checkpoint

Re-review of `7dccbd5981d3353663186b141e108c20c94751e3` found two L07 interaction gaps. A transient catalogue failure now retains the embedded recovery reference and Reconnect action. Foreground restores focus to that action after another hide, so OK still requests the retained channel when the channel is outside the current filter. In-place fullscreen reconnect returns focus to the player controls after fresh admission and the source reload.

**AUTOMATED / SIMULATED · Node v20.12.2.** Both regressions failed before the correction. The focused run passed 226/226 and the full suite passed 395/395 with zero failures, skips or cancellations. Last verified checkpoint includes both Node suites, whitespace and sensitive-pattern checks. Next action is independent re-review of the correction SHA, then default and opted-in package builds. Physical LG focus and connection timing remain pending.
