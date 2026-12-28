# Part 19 · Details foundation

28 December 2026 · Implementation by the orchestrator, independent review by review pending. Branch codex/app-style-part-19-details-core in /Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/19-details-core from verified Part 18 at 7caef2fa7c0dbd6ab120d62c0c78178fe9f44882. Local work and synthetic QA only.

DetailsLayout.js defines logical movement and movie progress for AS-A05 through AS-C06 and AS-X07, X10, X12. Four failing assertions against no-op functions precede the implementation in tests/DetailsLayout.test.js. Progress reads are lazy and use the existing resume policy. No new preference, persistence or player behavior. Rollback before composition is to omit these helpers.

## Consumer contract for the following parts

One MediaDetailsPage owns all actions, admission and data. A snapshot of style and metrics selects a view at mount. Undefined style retains the old page. The coordinator wires 19a guarded artwork and 19b episode windows after independent review. Parts 20–22 own separate CSS and mounted tests for the layout below. Part 23 owns the imports, composition and Settings copy, 24 records QA. No shipping a partial set.

- Scoped root .details-page[data-style][data-kind] uses sidebar, cinematic or quick-browse and movie or series. Header, poster and background retain their original IDs. The grid .details-content contains .details-poster and .details-info. The latter uses display contents for styled screens, exposing .details-summary, .details-seasons and .details-episodes to the grid. Summary holds title, metadata, plot, progress, actions and loading. All original IDs remain unique.
- Actions use logical left/right. Down enters seasons. Up enters overflowing text or Back. In Sidebar, Up and Down change season, OK or forward enters the list, reverse returns to the rail. In Cinematic and Quick Browse, seasons run horizontally and Down or OK enters episodes. Up from the strip or first grid row returns to seasons. One horizontal reversal in Arabic. Player return resolves season plus episode ID before restoring scroll.
- Test at 1920 × 1080 in Arabic and English at 100%, 115% and 130% including high contrast and wider safe area. Keep all actions reachable, exactly one visible focus, no focus scaling. Artwork uses admitted info only. No extra provider reads. Use the original screenshot studies outside the application.
