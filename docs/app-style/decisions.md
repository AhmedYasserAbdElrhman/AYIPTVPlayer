# Owner decisions · 27 December 2026

- One owner-scoped appearance.appStyle choice under Appearance. Stable values sidebar (default on upgrade and new account), cinematic and quick-browse. Do not reuse styleId, which identifies a storage record. No migration write just to install a default. Keep appStyle out of visual transfer. Existing field, section and account resets apply.
- English and Arabic names are Sidebar / أقسام جانبية, Cinematic / سينمائي and Quick Browse / تصفّح سريع. Preserve the existing Settings rail, focus on High contrast at entry, step through local samples with arrows, save with OK, cancel with Back. Apply on the next eligible mount. No per-page choice or additional style.
- Keep scoped Settings opt-in, legacy behavior intact, playlist restrictions intact. Preserve independent color, typography, spacing, accessibility, artwork and privacy policies. Include all four screens per exposed style. Never expose partially implemented styles in a shippable build.
- Sidebar has a Home rail, three-column Live and category grids. Cinematic has a top bar, restrained hero, compact Live list and a horizontal catalogue. Quick Browse has section cards, recent items and episode rows, dense category grids and an optional program timeline.
- Channel guide mode permits limited visible-channel short listings. Cap at two simultaneous requests. Keep full guide loads explicit. No background video, new data providers, synthetic production titles, automatic tuning from focus or unconditional detail downloads.
- Roll back by disabling the affected presentation in the compatible reader, retaining valid values and locks. No storage clears, schema downgrades or retention deactivation.

## Details scope · 28 December 2026

The owner approved six additional layouts through local integration, with parallel authors and independent review. This extends the four original screens per style to six. Movie Details and Series Details follow the same App Style setting at their next mount. There is no extra choice, dependency or migration. Keep the existing admission, playback, notification, history and library contracts. The local studies and all QA data remain outside the shipping application. Keep main, push, TV and deployment outside this work.
