# Part 20 · Sidebar Details

This part implements AS-A05 and AS-A06 on branch `codex/app-style-part-20-details-sidebar` in `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/20-details-sidebar` from `a475669db5d6a07398c273e68c003ea56972f355`. The Sidebar agent owns the stylesheet, its tests, and this handoff. Model gpt-6.2-sol, medium reasoning effort. Measured usage is unknown.

The movie uses a 552 × 736 poster beside a vertically centered summary. The series uses a 392 px poster and places an independently scrollable season rail and one-column episode viewport below its summary. The document direction places the poster at inline start in both languages. Existing appearance tokens supply surfaces, text sizes, and focus. Series actions stay in reading order on one row. Labels can wrap within their buttons and a long Continue preview can shorten to two lines. Heading and synopsis overflow remain reachable through the shared Details controller.

## Checks and composition

- The stylesheet checks failed before the layout and action-row rules were added. The mounted tests used the existing Details fixture to verify both navigation directions, single-column movement, one active and focused season, empty-season recovery, episode activation and all four enabled series actions at 130% text.
- `node --test tests/DetailsSidebar.test.js tests/DetailsStyles.test.js tests/DetailsLayout.test.js tests/EpisodeWindow.test.js` passed 32 checks.
- Part 23 should load `src/pages/details/sidebar.css` with the shared Details styles. The stylesheet depends on the Part 19 template, controller, artwork owner, episode window and inherited safe-area and appearance tokens. The branch is ready for independent review by the review agent.
- The composition owner will check real browser geometry at 1920 × 1080 in English and Arabic, at 100%, 115% and 130% with high contrast and both 60 × 30 and 96 × 54 safe-area insets. Include long title and synopsis, all enabled series action labels, empty-season recovery, and focus near the top and bottom of each scrolling panel. Device checks remain pending.

Before composition, rollback can omit this commit. After composition, roll back the stylesheet with its import and the styled Details exposure as a set. This part adds no storage changes.
