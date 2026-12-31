# Architecture and contracts

Composition root resolves one validated style at entry to Home, Live, Movies, Series, Movie Details or Series Details. Use the existing facade, immutable snapshot and targeted deferred activation. Initial authenticated reads activate saved values. Keep Account, Login, Settings, Player and Quick Settings on their current lifecycle. Preserve their actions and History behavior. One controller per mounted screen owns data, event listeners, focus and teardown. Views own presentation, spatial transitions and localized intent only. Share Movies and Series rendering through type-specific ID and action adapters.

Use authorized projections before rendering any text, badge, guide, thumbnail or hero. Family, source, privacy and artwork eligibility must hold before starting a request and again before painting its result. Authorization to select a group is separate from item access. Do not pass provider URLs to persistent history or state. Reset stale work on identity, foreground, category and selection changes.

Use stable region and content IDs for focus. Preserve relevant search and anchors, clamp on removal, skip hidden elements, mirror spatial input in RTL and isolate mixed titles. One history entry per layer. Preserve current native video ownership, play state, source, position, permissions and recovery. Keep tuning separate from guide focus.

Maintain bounded visible DOM and fixed row geometry, cap columns for 115% and 130% text, use the existing four-transfer image queue, cancel detached images and keep card previews distinct from large art. Clean up timers, subscriptions, observers and requests on destroy. Preserve ES2020 IIFE, inline templates, native DOM and CSS tokens.

Every part must record actual exported names, consumers, behavior on missing inputs, tests, rollback, open limits and next action in its handoff before review.

## Details extension

The App passes the admitted item and receipt through the existing Details route. MediaDetailsPage receives the existing artwork preference and Family context followed by appStyle and a snapshot of layout metrics. Undefined style keeps the legacy presentation. The view owns one guarded artwork object and at most one episode window. The provider admission check, user access and source context govern rendering. Confirmed removal or a category mismatch clears the matching receipt's view. A transfer error invalidates receipt reuse without authorizing another title or clearing a newly admitted view.

The controller maps a single mirrored input to a movement in logical reading order. Sidebar has a vertical rail and a one-column VirtualList. Cinematic uses a horizontal CatalogueStrip. Quick Browse uses a multi-column VirtualList. Button indices always refer to the authoritative season array. On return, resolve the episode ID before selecting the visible window. Preserve provider text as text, the existing History payload and native Player ownership. Movie progress is display-only and follows privacy and resume policy.

DetailsArtwork uses the shared ImageCache, absolute HTTP(S) artwork, and the admitted listing and single metadata response. No secondary detail request is made for artwork. Cross-origin servers must permit cache fetches. The local film graphic, gradient or text-only cards handle missing and failed assets. Cancel subscriptions when recycling rows and destroy both owners at teardown.

## Independent layouts · 29 December 2026

The composition root registers six scoped layout capabilities. Each eligible mount resolves one ID via the Settings facade. Movie and series details use the admitted type after existing access checks. A Cinematic source still owns sibling replacement. Page roots consume only the active style. Membership, History, explicit tuning, media timing, search and semantic anchors remain with their original owners.

Each screen has one scalar descriptor and one sparse override in the existing v1 appearance record. An internal inherit value is never persisted. Effective targets resolve from a supported explicit choice, a supported legacy value and finally Sidebar. The existing generation, revision and owner gates guard writes. Conflicts require a fresh review. Saved changes defer until that screen mounts. Settings renders local, screen-specific miniatures with no preview storage or provider work.

The same VideoPlayer serves Live and PlayerPage. The current-item fit takes precedence over the saved default. A verified media adapter must offer more than one switchable choice for a track row. Login uses public styling and synthetic QA only. The controls stay locked through a verified transition.
