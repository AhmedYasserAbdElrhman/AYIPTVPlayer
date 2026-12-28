# Part 22 · Quick Browse Details

AS-C05 and AS-C06 apply the Quick Browse row of the approved Details study. Movies have a poster and controls in a single card followed by a full-width, scrollable story. Series have a compact poster and summary above horizontal seasons with a full-width virtual episode grid. The grid reads the column count from Part 19b. It has four columns at 100% text and three at 115% and 130%. Action labels can wrap in a single button row, and focus uses the shared inset outline.

## Handoff

- The Quick Browse implementer (`/root/quick`) owns Part 22. Independent review belongs to `/root/review`. The dispatch used gpt-6.2-sol with medium reasoning effort. Token usage is unknown.
- Branch `codex/app-style-part-22-details-quick` in `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/22-details-quick` from `a475669db5d6a07398c273e68c003ea56972f355`.
- The stylesheet and focused tests are ready for independent review and Part 23 integration. Load `quick-browse.css` after the shared Details stylesheet. The shared template needs a localized `.details-story-label` immediately before `#details-plot` in `.details-summary`. Keep it hidden in the shared stylesheet and use the `hidden` attribute when the plot is empty. The Quick Browse movie rule makes the populated heading visible.
- Uses the Part 19c controller, Part 19a poster slot, Part 19b virtual row metrics and the existing appearance and safe-area tokens. The layout uses the original artwork fallback, progress hint and episode actions.
- To roll back, omit this part from integration or revert its commit and remove Part 23's stylesheet import. No data migration is needed.

## Verification

Two layout checks failed before implementation because the Quick Browse stylesheet was absent. Mounted checks cover the movie story and initial focus, four-column standard text movement with playback, RTL season navigation through an empty season, and clamping the final partial row at 130% text.

`node --test tests/DetailsQuickBrowse.test.js tests/DetailsStyles.test.js tests/DetailsLayout.test.js tests/EpisodeWindow.test.js` passed 29 checks. Node emitted its existing JSON module experimental warning. A static headless Chrome fixture measured 24 combinations of movie or series, Arabic or English, 100%, 115% or 130% text, and 60/30 or 96/54 px safe areas at 1920 × 1080. It checked long story viewport bounds, four synthetic action labels in a single row, and the minimum episode viewport. Integrated browser QA with real mounted data and appearance presets belongs to Part 23. Device checks remain outstanding.
