# 08 · Visible channel guide service

UNDER_REVIEW · 27 December 2026. Author Guide implementer. Next reviewer integration owner. Branch `codex/app-style-part-08-guide`, worktree `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/08-guide`, base `2de5429a5e4b5494e8b4914e75129a8fc66932bd`. Read the candidate SHA with `git rev-parse HEAD` in the verified worktree. Model and measured usage are unknown.

## Part 09 handoff

| LiveGuide method | Contract |
| --- | --- |
| `setVisibleChannels(channels, onChange)` | Accepts an array of current verified channel objects, in viewport order. Inspects the first eight rows, omitting invalid, conflicting or unauthorized stream IDs. Returns false outside Channel guide mode, while backgrounded, during an explicit full guide dialog, or when multi-row admission fails. Pass an empty array to enter a timeline with zero visible rows. |
| `getVisiblePrograms(streamId)` | Returns null for a missing, unsettled, denied or canceled row. A valid settled row returns a read-only `{ programs, stale }` snapshot. `programs` contains up to eight `{ title, start, end }` items sorted by start time. Start and end are epoch milliseconds with the active guide correction applied. An empty result has an empty programs array and may be stale. |
| `clearVisibleChannels()` | Cancels viewport work, clears its data and returns the preview summary to selected-channel mode. |

Keep the selected channel on the existing `select` path. While viewport mode is active, selection reuses the corresponding visible listing for the summary and Refresh. A selection outside the window gets no short request. A Refresh during settle replaces the selected row's scheduled request. Two shared slots cover all short requests for the mounted LiveGuide, including a selected request still settling after cancellation. The request queue rejects stale work by window, original and verified row permission, account, visibility and abort signal. Ordinary viewport changes settle for 200 ms. Resubmitting the same rows by object identity keeps the current window. A changed channel set clears the old window. The existing EpgService cache can serve an authorized overlapping row without a new transfer.

Use a synchronous `onChange` to reread and paint current virtual rows. Replace program cells and stale states on every notification. Keep no additional listing cache in the view, and use text content with bidi isolation for provider titles. When formatting, use the current guide time zone and the supplied timestamps. Recompute the visible time interval locally. A horizontal time step with unchanged rows needs no request.

The scoped family-aware Live page already obtains a fresh verified catalogue at mount and foreground. Derive rows from that active projection. Supply `allowVisibleChannels` only when the current foreground projection is verified and `!this._family.hasLocks('live')`. With Live family locks, the existing selected-channel verifier reads full catalogue and category data to check provider membership and uniqueness. Keep the selected-only fallback there so a viewport does not multiply those reads. When a verifier is configured, multi-row starts disabled unless the caller supplies an explicit gate. Also supply `remainingChannel: channel => this._family?.remaining(this._familyTarget(channel))` to cover an expiring row grant when a safe verifier permits a viewport. Request and lookup checks consult permission again, independent of the expiry timer.

```js
const paintGuide = () => timeline.renderPrograms(id => guide.getVisiblePrograms(id));
const admitted = guide.setVisibleChannels(verifiedVisibleRows, paintGuide);
if (admitted) paintGuide();
else timeline.renderPrograms(() => null);
```

Feed the window after viewport, category, search or foreground updates. Use actual visible rows and exclude virtualizer overscan. Clear the window when leaving the timeline. `hide()`, `destroy()` and explicit full guide opening already invalidate the window. Re-submit the current viewport after returning from background or the full guide if it is still shown. The established full guide still loads after explicit activation and owns its History and archive actions. Only LiveGuide consumes the new GuideWindow service directly. Its exports are the default `GuideWindow` class and `GUIDE_SETTLE_MS`.

## Evidence and recovery

Automated service coverage for AS-C02, AS-X09, AS-X13 and AS-X14. The first four tests failed on the missing API. The early Refresh test failed with two requests for the selected row and passed after the fix. The focused guide and family suite passed 73 of 73. The full Node suite passed 712 of 712. Both had zero skips. Transport, identity and DOM are simulated in the new tests. Browser rendering, timeline interactions and physical evidence remain for later parts. The integration owner should review the four scoped files and verify the scoped build at the candidate.

Roll back by withholding the part 09 viewport caller and retaining the existing selected-only guide. No persisted data was introduced. Next integrate this candidate with part 07 after review, then wire the viewport using verified foreground rows and test the fallback.

### Independent review correction

Reviewer live_review, gpt-6.2-sol high, fresh context, no model escalation, measured usage unknown. Original independent review halted on credit error. Orchestrator verified exact base 298bc9e1e4f0cd4ee6ed180bb5f56ba0a52216ce and clean status before correction. AS-X09 grant expiry. An expired selected row without a verifier remained named in both control labels. The new timer regression reproduced the stale name. _paintSummary now revalidates identity, foreground and both channel permissions, hiding controls and clearing protected text on failure. Focused Live and Guide suite passed 57/57. Next review corrected exact candidate and gate.
