# Part 21 · Cinematic Details

28 December 2026. Standalone candidate for AS-B05 and AS-B06. Implementation owner is `/root/cinema` (gpt-6.2-sol, medium). Metered usage is unknown. Independent review belongs to `/root/review`. The orchestrator owns Part 23 composition and browser verification.

Branch `codex/app-style-part-21-details-cinematic` in `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/21-details-cinematic`. Baseline is `a475669db5d6a07398c273e68c003ea56972f355`. Status is pending independent review and composition.

## Layout

- The shared Details template keeps the controls inside the safe area. Admitted backdrop images cover the viewport beneath a scrim that mirrors with the text direction. A decoded cover occupies a portrait slot at the far edge when the backdrop is unavailable. A local gradient fills the screen when no artwork decodes.
- Movies use a vertically centered, large heading and retain the shared synopsis, progress and actions. Series keep the synopsis and actions above horizontal seasons and a single row of episode cards. The existing episode window mounts five, four or three cards at 100%, 115% and 130% text size. Still images share a common frame and missing stills use a local gradient.
- Long titles and synopses retain the shared text scrolling. Continue allows two lines and truncates exceptionally long episode names. The action row retains the shared focus-revealed overflow for longer control combinations. Focus uses the selected appearance color and width. The episode ring is drawn over its artwork without changing card dimensions.
- This style assumes DetailsLayout, DetailsArtwork, EpisodeWindow, the Part 19c template and controller, and the existing appearance and layout tokens. Part 23 loads `cinematic.css` after the base Details stylesheet. Existing data supplies all artwork and text.

## Verification

`node --test tests/DetailsCinematic.test.js tests/DetailsStyles.test.js tests/DetailsArtwork.test.js tests/EpisodeWindow.test.js` passed 45 tests. The new stylesheet contract failed first because the stylesheet was absent. Mounted checks cover horizontal season navigation in English and Arabic, preserving selection on an empty season, size-based strip windows, recycled artwork disposers, single focus and no implicit playback.

A synthetic Chromium layout probe used the shared template and the candidate CSS at 1920 × 1080. It covered English and Arabic at 100%, 115% and 130% with the 60 × 30 and 96 × 54 safe areas. The wider cases used high contrast. With long titles, synopses and Continue labels, the cover slot and all four series controls fit inside the safe area with no horizontal action overflow. The smallest action-to-season gap was 13.77 px in Arabic at 130% with the wider safe area. This probe checked geometry and used no provider data. The mounted browser review after Part 23 covers actual artwork painting and the combined remote flow. Physical TV verification is pending.

To roll back, omit the Cinematic stylesheet from Part 23 composition and revert this part with its incoming integration references. There is no stored data migration.
