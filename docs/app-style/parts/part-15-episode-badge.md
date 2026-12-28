# 15 · New Episodes series count

IMPLEMENTED · pending independent review · 28 December 2026 · Orchestrator author. Independent review pending. Base 9c947d3389d22e0396abc019e48fa59c2e6d8ed7 from codex/app-style-integration. Branch codex/app-style-part-15-episode-badge at /Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/15-episode-badge. The owner approved the red count from the Cinematic preview, measured in distinct series, and equivalent placements in the other Home layouts. [Home contract](part-05-home.md) and [integration record](../integration-report.md). Applies to AS-A01/B01/C01.

Owned paths src/pages/home/HomeStyles.js, src/pages/home/home.js, src/pages/home/home-styles.css, tests/HomeStyles.test.js and this handoff. No code changes to the feed, checks, playback, privacy, persistence, network or other pages. Reuse only verified display results. Keep masked series outside the count. N15-1 distinct and localized series, N15-2 hide zero and refresh without losing focus, N15-3 retain count across tab selection and clear on ineligibility, N15-4 verify the three placements in Arabic and English. Test on this clean baseline and on an isolated copy of the earlier preview. No approval to launch or install on the device. Leave held revisions 12–14 untouched.

## Implementation

- [Home](../../../src/pages/home/home.js) counts distinct series IDs after the existing episode feed applies account access, preferences and watch history. Numeric and string forms of an ID are counted once. Masked cards stay outside this count. Existing family placeholder and click behavior are unchanged.
- [HomeStyles](../../../src/pages/home/HomeStyles.js) mounts one non-focusable span in the existing Cinematic or Sidebar tab, or beside the Quick Browse row title. The count clears on empty, failed or disabled results, background and access loss. Selecting the section leaves the count in place. It updates on the next feed result, including Home return. The translated accessible name states the series count. The visual uses locale numerals and [scoped CSS](../../../src/pages/home/home-styles.css). No separate counter, storage, polling or read state was introduced.
- Existing generation checks and subscriptions remain the source of truth. No service or route changes, no new external dependencies or migrations. The unstyled legacy path is unchanged. Work on the earlier held parts was stopped before this assignment.

## Tests and recovery

AUTOMATED · The [Home tests](../../../tests/HomeStyles.test.js) failed in four new cases before implementation. Run node --test tests/HomeStyles.test.js tests/EpisodePreferences.test.js. Focused 33/33, full 768/768 on the standalone change. The isolated overlay with earlier parts 12, 13 and 14 passed 38/38 focused, 776/776 full and three build configurations. Node 20.12.2. All inputs were synthetic.

BROWSER · The combined copy ran 48 size, style, language and count combinations in Chromium. English 100% and Arabic 130%, then English 130% and Arabic 115% with wider safe area and high contrast. Checked 1, 3, 12 and 127 series, masked and duplicate cases, RTL, single focus, pointer activation of tabs, complete bounds and clearing. See /Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/qa/episode-badge-9c947d33 for reproduction, branch gate logs and review. Counter captures use three sample series.

PHYSICAL_DEVICE · Unverified. The owner controls installation and launch. Check actual D-pad, native narration, pointer, provider refresh timing and watch-return on LG. On a dedicated test profile also exercise disabled notifications, privacy, inaccessible series and account switches.

Next review this exact part including handoff, then verify integration eligibility and the composite separately. Preserve previous work and hold any unreviewed revision. Rollback prior to integration means omitting part 15 from composition. No data reversal. Orchestrator author, effort and metered usage unavailable. Exact SHA and final review state belong to the external tracker.
