# Architecture and contracts

Composition root resolves one validated style at entry to Home, Live, Movies or Series. Use the existing facade, immutable snapshot and targeted deferred activation. Initial authenticated reads activate saved values. Keep Account, Login, Settings, Details, Player and Quick Settings on their current lifecycle. Preserve their actions and History behavior. One controller per mounted screen owns data, event listeners, focus and teardown. Views own presentation, spatial transitions and localized intent only. Share Movies and Series rendering through type-specific ID and action adapters.

Use authorized projections before rendering any text, badge, guide, thumbnail or hero. Family, source, privacy and artwork eligibility must hold before starting a request and again before painting its result. Authorization to select a group is separate from item access. Do not pass provider URLs to persistent history or state. Reset stale work on identity, foreground, category and selection changes.

Use stable region and content IDs for focus. Preserve relevant search and anchors, clamp on removal, skip hidden elements, mirror spatial input in RTL and isolate mixed titles. One history entry per layer. Preserve current native video ownership, play state, source, position, permissions and recovery. Keep tuning separate from guide focus.

Maintain bounded visible DOM and fixed row geometry, cap columns for 115% and 130% text, use the existing four-transfer image queue, cancel detached images and keep card previews distinct from large art. Clean up timers, subscriptions, observers and requests on destroy. Preserve ES2020 IIFE, inline templates, native DOM and CSS tokens.

Every part must record actual exported names, consumers, behavior on missing inputs, tests, rollback, open limits and next action in its handoff before review.
