# 07 · Live page layouts

UNDER_REVIEW · 27 December 2026. Orchestrator, independent reviewer review. Branch codex/app-style-part-07-live in /Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/07-live. Based on 8abe9a7e564969108c9c1a41f98c49d8683c4cf8. Contracts [03](part-03-composition.md) and [04](part-04-primitives.md). AS-A02, AS-B02, AS-C02 compact fallback. Scope limited to Live page, its layout and own tests. Guide service belongs to part 08. Part 09 consumes both.

## Handoff to 09 and QA

LiveTVPage.js calls mountLiveLayout in LiveLayout.js once after caching the template, before mounting the same player. Live-layout styles enter via livetv.css. Undefined style bypasses it. Sidebar retains the three columns. All styled pages share one action area, a clickable favourite and original Red key, family, full guide, output decision, History, stop and fullscreen behavior. Cinematic uses sectionHeader filtered for playlist and pending or active video, a wider preview and inline categories. Quick Browse moves the existing channel input to the top and keeps the preview above the virtual list. Its idle title uses the current permitted label. Masking and background invalidate labels. No storage changes, no new network or video operations.

For 09, keep .livetv-channels, .live-selector, #channel-list and the same VirtualList. Restrict the timeline to Quick Browse plus guide.mode channel and an admitted viewport. Use actual visible rows and reset the selected time on category changes. Override horizontal actions in region 4 only when a real program exists. Keep regions 0–10, 11 category selector (OK enters searchable and lockable list, Back returns), 12 navigation. Use the existing logical _left and _right, already mirrored. Test native input, lifecycle and player separately. Restore via getState, preserving focused ID and category. Hide and destroy must revoke the viewport. Roll back with the scoped capability withheld.

## Evidence

AUTOMATED. Five red cases in tests/LiveStyles.test.js before their respective fixes. First run found a bad Sidebar fixture which supplied a compact selector. Corrected that fixture and verified 18/18 with LiveTVRecovery. Full suite passed 713/713 with zero skips. No device or browser claim. Remaining AS-C02 programs and media lifecycle checks belong to 09 and 10. Against the exact candidate, run the scoped archive gate, independent review then combine with 08. Parent model and usage unknown.

### Review correction

CHANGES_REQUESTED at 061137f by review, high. The active preview inherited a width-based padding and overran the available height. BROWSER headless Chromium with the native video element idle and the active class simulated reproduced overflow in Cinematic English and Arabic and Quick Browse English. The Arabic Cinematic action bar reached y=1187 inside a panel ending at y=1028. Raised the specificity of the scoped preview and header rules and used the button palette for fullscreen text. All six 1920×1080 cases passed the geometry check, English 100% and Arabic 130% high contrast with wider margins. The Arabic Cinematic bar ends at y=1028 and the Quick Browse preview now stays inside the panel at 282px high. Synthetic layout checks only. Player transport and physical TV are unverified. Await independent review on this correction.

### Independent review correction

Reviewer live_review, gpt-6.2-sol high, fresh context, no model escalation, measured usage unknown. Original independent review halted on credit error. Orchestrator verified exact base 6d2a0d110e502602fbf6a6626271e4a627ffde72 and clean status before correction. AS-B02/C02 startup. The initial compact list focus requested a selected guide without interaction. New test failed on region 4 and passes with initial region 11, keeping the idle label without selecting a channel. Focused Live and Guide suite passed 56/56. The part 09 viewport remains a separate opt-in behavior. Next review corrected exact candidate and gate.
