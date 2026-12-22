# Player Settings Page

**AY IPTV Player · Design and implementation plan · 21 December 2026**

> Planning only. All tasks describe future work. This document authorizes no code, deployment, account changes or data deletion. When separately assigned implementation, use the repository's `executing-plans` or `subagent-driven-development` workflow and deliver one testable package at a time.

**Goal.** A viewer can customize the app with a TV remote, understand when each change takes effect, and undo it without losing account data, viewing position or navigation context.

**Architecture.** One independent preferences module serves the full Settings page and an in-player panel. The app supplies capabilities and applies effects. Each account owns its appearance. Another account on the same TV can copy appearance alone.

**Existing stack.** Vanilla JavaScript modules with JSDoc, DOM, CSS, Vite IIFE packaging, native HTML video, browser History, Web Storage and Node's test runner. No new runtime library is assumed.

**Contents** · [Decisions](#overview) · [Project baseline](#baseline) · [Architecture and SOLID](#architecture) · [Remote navigation](#navigation) · [Settings catalog](#catalogue) · [HLS and TS](#formats) · [Account and appearance ownership](#ownership) · [Cross-feature effects](#effects) · [Work packages](#work) · [QA and rollback](#qa) · [Sources](#references)

The plan covers 74 setting, information and action cases plus 6 navigation cases across 15 work packages. Start with the account isolation and device capability requirements. A preference is ready to expose only when it has a working consumer and a verified effect.

<a id="overview"></a>

## 1. Scope and decisions

Read sections 1–4 before splitting tasks. Find a case ID in section 5, follow sections 6–8 for interactions and failure behavior, then use sections 9–10 for the file map and acceptance checks. All source paths are relative to the project root.

| Decision | Owner direction or open boundary | Delivery consequence |
|---|---|---|
| D1 · Input vs output | **Confirmed.** Choose HLS or direct MPEG-TS for Xtream first. Import M3U/M3U8 channel lists in an independent later phase. | A format preference changes the output for an existing channel. T14 adds a source. Simultaneous source aggregation is outside the initial release. |
| D2 · Entry points | **Confirmed.** Full page from Home plus a small panel during playback. | Share definitions and selection controls. Preserve the running video. Offer captions only where controllable tracks exist. |
| D3 · Sign-out | **Confirmed.** Warn before sign-out, remove credentials immediately, retain isolated account data for 14 days from explicit sign-out. | Restore the returning owner's appearance and data automatically before expiry. At expiry delete the original and all account data. A completed copy belongs to its recipient. If closed, purge on next launch before use. |
| D4 · Platform coverage | Reference device is LG 43UQ80006LD, webOS 7.6.0, 1920 × 1080. Supported generations beyond that remain a product decision. | Do not change the minimum build target or promise universal support. Verify the oldest and newest generations claimed before rollout. |
| D5 · Sensitive extensions | External subtitle search, cloud sync, account/server changes, backups, PIN recovery and new external services each need an explicit owner decision. | Keep them out of the base delivery. Never transmit viewing titles, credentials or account identifiers to new services by default. |

**Recommended architecture.** Extending the existing Home dialog would be faster for one toggle but would continue coupling appearance writes to credentials. A dynamic plugin framework would add loading and versioning costs to the TV bundle. Choose a small, statically composed core with injected adapters. Both views can use it without owning persistence, authentication or decoding.

**Recommended first release.** Include the Home entry, a quick panel, accessible appearance and typography, controls timeout, seeking, resume, verified Live output options, a safe account summary, preference reset, isolation, the 14-day policy and appearance import. Other defaults and rollout order are recommendations unless D1–D3 specify them.

<a id="baseline"></a>

## 2. Project baseline and affected surfaces

The original inventory came from `fix/lg-webos-ui-and-startup` at `e1098f1` with working-tree changes including recovery and LG reports. Recheck symbols against the checkout used for implementation. Preserve unrelated changes. Previous device results describe the existing app only.

| Area | Observed behavior | Consequence |
|---|---|---|
| [Home controller](../../../src/pages/home/home.js) and [template](../../../src/pages/home/home.html) | `_openSettings` pushes an extra Home state and opens a High contrast / Done dialog. Return focuses row 4, column 0. | Replace the old handler and state entry together. Keep one-action access and restore focus to the Settings button. |
| [App](../../../src/main.js) and [Back handler](../../../src/utils/WebOSBackHandler.js) | Normal navigation destroys the current page and clears image work. Resume and Live fullscreen have distinct Back paths. Logout uses `localStorage.clear()`. | Routing to another page during playback tears down the decoder. Clearing disk leaves singleton memory. Remove raw state logging and separate account cleanup from preference reset. |
| [Settings](../../../src/config/settings.js), [storage](../../../src/config/SettingsStorage.js), [Splash](../../../src/pages/splash/SplashPage.js) | `iptv_settings` version 2 includes credentials. UI updates save a full snapshot asynchronously. Save errors are caught internally. The UI uses `highContrast`. Other legacy properties include theme, language, itemsPerPage and autoplay. | A stored property alone does not implement a feature. Prevent credential writes on appearance changes and guard against out-of-order saves. `Settings.reset()` is unsafe for resetting appearance. |
| [Live TV](../../../src/pages/livetv/LiveTVPage.js), [LiveService](../../../src/api/LiveService.js), [AuthResponse](../../../src/models/AuthResponse.js) | `_play` uses `container_extension` or m3u8. The user record contains `allowedOutputFormats`. First OK starts a preview and second OK enters fullscreen. | Resolve output before building a URL. Enlarging an existing preview must reuse its video. A file extension cannot establish device support. |
| [Router](../../../src/api/router.js), [history entry](../../../src/models/WatchHistoryEntry.js), [recovery](../../../src/services/PlaybackRecovery.js) | Stream paths contain credentials. History persists a URL and Home reuses it. Recovery reconstructs the original URL and requires equality. Its marker expires at 30 minutes. | Verify ownership independently before selecting a new output. Existing Home fallback has no Live favorite branch when history is absent. |
| [VideoPlayer](../../../src/components/VideoPlayer/VideoPlayer.js) and [PlayerPage](../../../src/pages/player/PlayerPage.js) | Shared native player with 4-second overlay, 10/30-second seeks and error-specific retries. `player:ended` is emitted. `subtitle` is descriptive UI text. | Both player instances need the same controls policy. Do not assume HLS.js, captions or automatic next-episode playback. Unknown duration alone cannot identify Live. |
| [Details](../../../src/pages/details/MediaDetailsPage.js), [progress](../../../src/services/PlaybackProgressService.js), [history](../../../src/services/WatchHistoryService.js) | Continue tracks the furthest episode. Progress is per episode, sampled every 10 seconds and on exit. Replays cannot lower saved progress. Completion clears at 95%. Normal reads expire after 30 days. `getLatestByPrefix` bypasses that check. | Starting from the beginning and deleting progress have different effects. Test earlier-episode replays, notification eligibility and restoration. |
| [Global styles](../../../src/styles/global.css), [VirtualList](../../../src/components/VirtualList/VirtualList.js), [cards](../../../src/components/MediaCard/MediaCard.css) | Global tokens coexist with literal sizes. Live rows are 84px. Movie and series grids use six columns and 410px rows. Card CSS assumes six columns. | Update CSS and JS geometry together. Re-anchor focus to the item ID after measurement changes. |
| [EPG](../../../src/api/EpgService.js), [episode notifications](../../../src/services/EpisodeNotificationsService.js), [check task](../../../src/tasks/EpisodeCheckTask.js) | EPG services exist without a complete guide UI. Notifications already have enabled state, subscriptions and results. Startup checks use up to three workers. | Reuse the existing enabled value, discard late results after disabling, and avoid a guide request per row. |
| [Build](../../../vite.config.js) and [manifest](../../../webos/appinfo.json) | Templates are collected from `src/pages` and `src/components`. ES2020 target, History enabled. The tracked file is `router.js` while some imports use `Router.js`. | Place templates in scanned paths. Check filename case on a case-sensitive filesystem. Keep manifest and build target changes out of preference work. |

[Playback observations](../../lg-tv-playback-results.md) reported movement in 9/9 HLS trials after recovery improvements, yet 5/9 had no `canplay` by 7.6 seconds. Native error 4 could be transient. Do not turn that observation point into a cutoff or assume TS is faster. Also inspect [startup](../../lg-tv-startup-results.md), [lifecycle](../../lg-tv-lifecycle-results.md), [UI timing](../../lg-tv-ui-issues.md) and [remote-control results](../../lg-tv-ui-test-results-2026-12-20.md).

<a id="architecture"></a>

## 3. Independent module contract

### 3.1 Clean Architecture

Dependencies point inward. The app composes concrete implementations once and supplies only the contracts each consumer requires. Browser events and raw provider objects stay outside the domain.

| Boundary | Owns | Allowed dependencies |
|---|---|---|
| `src/settings/domain/` | Definition constraints, precedence, pure migrations, appearance eligibility and expiry decisions | Plain JavaScript and domain values. Pass time as data. No DOM, network, storage, timers or session objects. |
| `src/settings/application/` | Read, preview, commit, reset, restore, copy appearance and coordinate expiry | Domain and narrow JSDoc contracts defined in `ports.js`. Inject clock, repositories and capability readers. No concrete service imports. |
| `src/settings/index.js` | Public creation and use-case interface | Domain and application only. No import-time work or leaked mutable internals. |
| `src/integrations/settings/` | Storage adapter, capability detection, account and player adapters, effects and external actions | Public contracts and current app services. Keep browser and provider details here or in the corresponding service adapters. |
| Pages and components | View models, focus, remote actions, accessibility and user intent | Injected queries, actions and presentation utilities. No credential access, storage keys or URL construction. |
| `src/main.js` and `SettingsBridge.js` | Composition, binding lifecycle and disposal | Instantiate adapters and wire pages. Keep expiry, selection and per-setting rules with their owners. |

Media policies live in playback services. Account services own identity and deletion. Settings can ask for a decision or a scoped command. It receives only the minimum result needed for display.

### 3.2 Mandatory design checks

| Principle | Rule | Review evidence |
|---|---|---|
| SRP | Keep eligibility, persistence, application and rendering separate. | Change the retention policy in a test without editing a dialog or storage implementation. Reject an all-purpose bridge or preferences class. |
| OCP | Register sections and consumers by description. | Add a test-only 12-second duration or a new section of existing control types without modifying the router, persistence engine or generic picker. |
| LSP | Memory and device repositories agree on absent data, failures, conflicts and immutability. | Run the same contract suite on both. Neither reports a failed write as successful or returns a shared mutable value. |
| ISP | Separate readers, writers, appearance-copy permissions and destructive account commands. | A player can read playback options without access to account removal. A theme picker never needs Xtream authentication. |
| DIP | Inner use cases own their ports. Concrete adapters are supplied by the app. | Exercise all policies without a TV, DOM or network. Reject cycles and hidden service lookups. |
| DRY | Keep one source for defaults, output selection, expiry, appearance allowlist, clock formatting and grid geometry. | A default changes in the page, quick panel and reset together. Keep unrelated rules such as suspension and sign-out expiry separate. |

**Patterns with a defined purpose.** Use ports and adapters with manual dependency injection, repositories for owner-scoped storage, strategies for output and retry policies, observers for committed changes and disposable subscriptions, and commands for confirmed actions. Model account and preview transitions explicitly. A small public facade exposes the core. Compose ordinary functions for simple values. Apply KISS and YAGNI by avoiding runtime plugins, a second global store and unused abstractions. Document units and outcomes in JSDoc. Copy changed preference data only, never entire catalogs.

**Architecture gate.** Check direct and transitive imports, public entry points, cycles and import-time side effects. Instantiate two independent cores in one process. A write carries its scope and expected revision. It returns the new revision or a typed conflict or failure. Recheck account generation before asynchronous completion. Never surface a raw technical error containing a playback URL.

Design basis: [Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html), [Ports and Adapters](https://alistair.cockburn.us/hexagonal-architecture/), [Dependency Injection](https://www.martinfowler.com/articles/injection.html), [SOLID](https://blog.cleancoder.com/uncle-bob/2020/10/18/Solid-Relevance.html) and [separation of concerns and DRY](https://learn.microsoft.com/en-us/dotnet/architecture/modern-web-apps-azure/architectural-principles).

### 3.3 Data and change flow

Each definition specifies a stable ID, section, ordering, control type, localized name and help keys, owner, default, allowed values, dependencies, availability reason, effective time, consumer and rollback. Validate uniqueness and defaults before display. Render actions and information separately from stored fields.

- `initialize` reads and migrates once per applicable scope. `listSections` returns available view models. `getSnapshot` exposes immutable values. `preview` and `cancelPreview` never persist changes.
- `commit` validates key, type, allowed values, cross-field rules, owner, revision and capabilities. Persist a related set together within its repository. Notify `subscribe` listeners only for actual committed changes, with changed keys, scope and revision. Each subscription returns a disposer.
- `resetSection` and `resetPreferences` reset eligible values only. The app adapter handles `runAction` for one-off operations such as manual checks and deletion.
- Show the difference between **saved**, **temporary** and **effective** values. Enforce safety and device restrictions first, then current-item overrides, the owner's saved preference and finally the default. A film without Arabic audio cannot overwrite the user's preferred language.
- On storage failure, restore the last confirmed view and offer retry. Mark any deliberate temporary-only application. If a runtime effect fails after a durable write, restore a safe effective value and distinguish retry from reverting the saved choice. Delayed playback changes never reload a source implicitly.

### 3.4 Persistence

Use version 1 records with revisions and known values only. `iptv_appearance.<styleId>` belongs to exactly one account. `iptv_preferences.account.<opaqueId>` holds other preferences. Both follow section 7. Before authentication, use a readable neutral view. Session overrides remain in memory.

After `Settings.init()` and verified ownership, migrate legacy boolean `ui.highContrast` only when the new record lacks it. Explicit false wins. Preserve the existing v1-to-v2 credential upgrade. Do not reinterpret dormant autoplay or page-size fields as next-episode or grid preferences. Import only supported theme and language values. Apply the verified owner's appearance before showing authenticated content.

Do not write unchanged preferences at startup or on each arrow press. [Web Storage is synchronous](https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API). Record migration completion so reset cannot resurrect legacy values. Isolate invalid fields. Preserve unreadable or newer-version records until deliberate recovery. Handle quota and access denial without sacrificing favorites or history.

Serialize writes and surface real persistence failures. Do not let an earlier save restore a logged-out account. Save a new account only after authentication succeeds. Keep secrets, PINs, program titles and search queries out of preference records, change events and diagnostics. Reuse `EpisodeNotificationsService.enabled` through an adapter. Reset must preserve subscriptions, lock secrets and account lifecycle records.

<a id="navigation"></a>

## 4. TV interaction and Back behavior

Use a section rail and an active content pane. Start with frequent controls, including High contrast, then appearance, typography and accessibility, language and time, playback, Live TV, audio and captions, library, guide, notifications, privacy and family, account and sources, network and storage, and About. Frequent controls point to the same IDs. Hide unimplemented sections. Keep advanced controls in their own section.

| ID and intent | Viewer action | Required result |
|---|---|---|
| NAV1 · Open and return | Press OK or click Settings in Home. | Save the Home tab and row position before leaving. Start on High contrast. Done or Back restores the Settings button and valid tab even if data changed. No activation of Logout behind it. |
| NAV2 · Navigate | Up and Down move within a pane. Move toward the other pane to change panes. OK selects or toggles. | Stop at boundaries, remember each section's last row during the visit, mirror spatial navigation in RTL and move to the nearest eligible row when one disappears. Support pointer and wheel without color-key dependence. |
| NAV3 · Safely try a choice | Arrows preview. OK confirms. Cancel or Back discards a pending preview. | Use readable Keep and Restore controls independent of the new appearance. Proposed automatic restoration after 15 seconds with extra time and a no-timeout option. Hiding cancels preview. Confirmed toggles persist on Back. |
| NAV4 · Unwind layers | Close the topmost layer first. | One History entry per open layer, none per arrow. Programmatic close requests one Back and completes on popstate. Handle key-only, history-only and combined delivery. Leave the player and Live fullscreen intact when closing a selector. |
| NAV5 · Quick settings | Open the gear from playback for image, tracks, sleep or information. | Preserve the video node, request count and play state. Suspend auto-hide and underlying input. Return focus to the gear. Item changes stay temporary unless the viewer explicitly saves an eligible default. |
| NAV6 · Confirm and recover | Review affected scope and count. Confirm, cancel or retry. | Default to Cancel, suppress repeat OK and click duplication, contain dialog focus and restore the invoker. Keep Back usable during loading. Dismiss the LG keyboard before leaving an input view. |

[LG's checklist](https://webostv.developer.lge.com/distribute/app-self-checklist) requires navigation, pointer support and visible selection. Its 1080p recommendations include at least 20px text and 75 × 75px button images. Start with 80–96px rows, 26–30px labels, 22–24px help and the existing 60px horizontal and 30px vertical margins. Verify at viewing distance. Use explicit text or checkmarks plus visible borders, no focus scaling or expensive blur. Aim for 4.5:1 normal text contrast, 3:1 for large text and essential control boundaries. Test on changing video backgrounds. Provide names, selected states and keyboard focus according to [WCAG 2.2](https://www.w3.org/TR/WCAG22/) and [modal dialog guidance](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

<a id="catalogue"></a>

## 5. Settings and use cases

[Appearance](#appearance) · [Locale](#locale) · [Player](#player) · [Live](#live) · [Tracks](#tracks) · [Library](#library) · [Guide](#guide) · [Accounts and privacy](#privacy) · [Network](#network) · [Playlists](#playlists)

**Bold values** are proposed defaults for new accounts. Preserve existing valid choices. An appearance field can be copied under section 7. Other persistent fields belong exclusively to the active account. Session changes expire with the specified item or session. “Now” means on confirmation. “Next” means on the next relevant load. Capability-dependent controls require evidence before release.

<a id="appearance"></a>

### 5.1 Appearance, typography and accessibility · T3

| ID and need | Appearance key and options | Effect and acceptance check |
|---|---|---|
| A01 · Comfortable background | `appearance.theme` · **Current dark**, black, light | Preview and apply background, text, surfaces and borders app-wide. Keep video letterboxing black. Gate light mode on inputs, dialogs, errors and artwork checks. |
| A02 · Accent | `appearance.accent` · **Purple**, blue, teal, amber | Update gradients, button states and progress with matching foreground colors. Preserve success/error meaning. Test over black and white frames. |
| A03 · Locate focus | `appearance.highContrast` · **Off** or On, migrate existing choice | Apply immediately above theme colors. Preserve yellow focus and readable text. Turning it off restores the previous palette. Test relaunch, ResumeAlert and neutral sign-in after logout. |
| A04 · Focus outline | `appearance.focus` · **Theme**, white, cyan, yellow. `appearance.focusWidth` · **Normal**, thick | Reserve border space to prevent layout jumps. Explain why A03 supersedes customization. Check visibility while scrolling. |
| A05 · Arabic and Latin text | `text.family` · **System** or a licensed local bilingual font | Load only the selected packaged font. Use a system fallback. Hide unavailable faces. Test shaping, diacritics, digits and long labels after font load. |
| A06 · Larger type | `text.size` · **Standard**, 115%, 130% | Preview a card, field and dialog. Update text, line height, rows and columns together. Check long Arabic labels, Cancel and incomplete final rows. |
| A07 · Weight | `text.weight` · **Role default**, stronger | Select an available weight while preserving hierarchy. Check long words on each face. Keep captions and playback timing independent. |
| A08 · Reduced motion | `access.motion` · **Follow system when available**, reduced, normal | Disable decorative movement and blinking. Keep static loading and focus feedback. Splash and dialogs must complete without animation events. |
| A09 · Overscan | `appearance.safeArea` · **Existing margins**, wider | Preview all corners. Recalculate lists and dialogs without shrinking video. Verify pointer hit areas. |

Apply [LG design principles](https://webostv.developer.lge.com/develop/guides/design-principles), [LG sizing guidance](https://webostv.developer.lge.com/distribute/app-self-checklist), [font performance guidance](https://web.dev/learn/performance/optimize-web-fonts) and [WCAG contrast and motion criteria](https://www.w3.org/TR/WCAG22/).

<a id="locale"></a>

### 5.2 Language and time · T4

| ID and need | Key and options | Effect and acceptance check |
|---|---|---|
| I01 · UI language | `locale.language` · **English**, Arabic, TV language | Localize visible strings, login errors, loading, notifications and accessible names. Set lang and dir on confirmation. Restore by ID. Fall back to English when unsupported. Leave provider titles intact. |
| I02 · Clock | `locale.clock` · **12-hour**, 24-hour, locale | Use one formatter in Home, Live, Movies, Series and guide. Refresh without new timers. Check midnight and noon. Keep media durations elapsed. |
| I03 · Numerals and dates | `locale.digits` · **Locale**, Latin, Arabic-Indic | Apply to dates, expiry and counts. Preserve IDs, ports, URLs and raw search values. Isolate embedded LTR runs in RTL text. |

Test horizontal rows and Details scrolling in both directions. Maintain explicit chronological seek and previous/next semantics. See [W3C bidi guidance](https://www.w3.org/International/questions/qa-html-dir), [LG language settings](https://webostv.developer.lge.com/develop/references/settings-service) and [Intl.DateTimeFormat](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/DateTimeFormat).

<a id="player"></a>

### 5.3 Playback and controls · T5

| ID and need | Key and options | Effect and acceptance check |
|---|---|---|
| P01 · Control visibility | `player.controlsSeconds` · 2, **4**, 6, 10, always | Maintain one timer while playing. Keep controls visible during pause, errors and selection. Always mode leaves no hide timer. |
| P02 · Precise seek | `player.seekSeconds` · 5, **10**, 15, 30 | Apply to Left/Right on the timeline only. Clamp to valid ranges. Pointer seeks remain proportional. Leave ordinary Live untouched. |
| P03 · Large seek | `player.fastSeekSeconds` · 15, **30**, 60, 120 | Apply to CH+/− on VOD. Require a value at least as large as P02. Confirm a valid pair together. Preserve Live channel controls. |
| P04 · Image fit | `player.fit` · **Contain**, crop to fill, stretch, optional item override | Change video styling only. Check both player stylesheets and mini/fullscreen with 4:3, 16:9 and ultrawide media. Explain cropping and distortion. No source reload. |
| P05 · Resume | `player.resume` · **Ask**, automatically resume, start over | Ordinary film or episode with a valid position of at least 10s. Wait until seeking is safe. Starting over preserves the previous position. Paused recovery takes precedence. Cover manual episode changes. |
| P06 · Reading time | `player.resumePromptSeconds` · **8**, 15, 30, until answered | Show under Ask. Preserve normal behavior at timeout. Until answered pauses progression and continues only if previously playing. Back dismisses the question alone. |
| P07 · Next episode | `player.nextEpisode` · **Off**, ask, automatic after 10s | Use an actual ended event for the active episode in the same season. Show Play now and Cancel. Block hidden, failed, locked or unknown-next cases. No duplicate starts or movie autoplay. |
| P08 · Sleep timer | `player.sleep` · **Off**, 15, 30, 45, 60, 90 minutes or end of VOD item | One session deadline across channel changes. Show remaining time and a warning. At expiry save allowed progress, stop playback, retries and next episode. Leave TV power alone. Check expiry before resuming. |
| P09 · Stream information | `player.info` · **Closed**, open | Show actual transport, dimensions, available buffer and retry count. Omit unknown fields and account details. Never infer bitrate from resolution. Stop sampling on close. |

Product and API references: [resume](https://kodi.wiki/view/Settings/Media/Videos), [skip steps](https://kodi.wiki/view/Skip_steps), [next video](https://kodi.wiki/view/Settings/Player/Videos), [media ranges](https://developer.mozilla.org/en-US/docs/Web/API/TimeRanges), [object fit](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/object-fit) and [LG resume options](https://webostv.developer.lge.com/develop/guides/resuming-media-with-mediaoption). Proposed timings are product choices.

<a id="live"></a>

### 5.4 Live TV and connectivity · T7 after T6

| ID and need | Key and options | Effect and acceptance check |
|---|---|---|
| L01 · Live output | `live.output` · **Auto**, HLS (.m3u8), verified direct MPEG-TS (.ts) | Resolve on next Live load from list, Home, favorites and recovery. Show actual result and reason. Never rewrite movies, episodes or catch-up. See section 6. |
| L02 · One channel exception | `live.channelOutput` · **Inherit** or a supported output | Key by owner, source and channel. Use global removes the exception. Reopen now requires explicit consent. Never leak into the next channel. |
| L03 · Alternate output | `live.alternate` · **Off**, one attempt under Auto | After eligible retries only, allow a single alternative within a bounded budget. Skip locks, authorization failures, decoder errors and explicit choices. No second history entry. |
| L04 · Open behavior | `live.openMode` · **Mini then fullscreen**, fullscreen on first OK | Match pointer and remote behavior. Keep one video and one fullscreen state. Back returns to preview and list. Focus movement cannot tune a channel. |
| L05 · List boundaries | `live.wrap` · **Stop at end**, wrap | Use current filtered order for CH+/−, arrows and on-screen controls. Zero or one channel cannot restart playback. Hide unusable controls in standalone Live without list context. |
| L06 · Reconnect | `player.retry` · **Current policy**, at most one automatic retry, manual | Next load. Limit only eligible errors. Preserve manual OK in mini and fullscreen even when automatic retries are zero. Back cancels pending work. |
| L07 · Foreground return | `live.onReturn` · **Reconnect if active**, wait for OK | Apply to same-document and recreated sessions. Waiting must not consume a connection in the background. VOD stays paused. |
| L08 · Initial HLS rate | `live.initialRate` · **Auto**, conservative start if verified | Trial `mediaOption` and `bps.start` with multivariant HLS on hardware. Measure motion, stalls and transfer. Withhold if ineffective. This is an initial hint, never a fixed quality guarantee. |

See [LG streaming restrictions](https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm), [mediaOption parameters](https://webostv.developer.lge.com/develop/guides/mediaoption-parameter) and [HLS troubleshooting](https://webostv.developer.lge.com/faq/streaming-http-live-streaming-hls-troubleshooting).

<a id="tracks"></a>

### 5.5 Audio, captions and quick panel · T8

| ID and need | Key and options | Effect and acceptance check |
|---|---|---|
| M01 · Audio language | `audio.language` · **Source default**, UI language, Arabic, English, other tagged languages | If switching works, try exact tag, base language, then default. Manual item choice wins. Verify audible output after retry. |
| M02 · Audio description | `audio.description` · **Standard**, prefer description | Within the chosen language, prefer explicitly tagged description. Missing labels cannot be inferred from order. Preserve playback when unavailable. |
| M03 · Caption activation | `captions.mode` · **Source behavior**, optional off, preferred, different audio language, tagged forced only | Respect forced semantics. Indicate missing metadata and allow manual selection where possible. Burned-in text cannot be switched off. |
| M04 · Language and type | `captions.language` · **UI language** or selected language. `captions.sdh` · **Normal**, prefer SDH | Test delayed tracks, ar versus ar-EG, and missing language. Use numbered Unknown labels. Prevent overlapping active tracks. |
| M05 · Readability | `captions.size` · **100%**, 125%, 150%. `captions.color` · **White**, yellow. `captions.background` · **Translucent**, opaque, transparent | Preview two Arabic lines with numbers. Verify actual rendering on LG. Hide unsupported styles. Warn about transparent-background contrast. Keep UI fonts independent. |
| M06 · Placement and sync | `captions.position` · **Bottom**, top. Session `captions.delayMs` · **0**, −5000 to +5000 by 250 | Only for proven app-managed text cues. Positive means later. Do not accumulate offset after seek/retry. Avoid controls and reset delay for the next episode. |
| M07 · Current tracks | `tracks.choose` · available tracks or default | Preserve logical choice on same-source retries. Re-enumerate on source changes. Closing must preserve pause. No inactive selectors when APIs are absent. |

Verify at least one VOD and one Live source. See [LG's multi-track and WebVTT limits](https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm), [audioTracks availability](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/audioTracks), [textTracks](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/textTracks), [track element](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/track), [language selection](https://kodi.wiki/view/Settings/Player/Language) and [subtitle styles](https://kodi.wiki/view/Settings/Player/Subtitles). The [earlier subtitle design](../specs/2026-09-20-subtitle-button-design.md) is a proposal. The current tree has no CC button or external downloader. External lookup remains under D5.

<a id="library"></a>

### 5.6 Home and library · T9

| ID and need | Key and options | Effect and acceptance check |
|---|---|---|
| B01 · Start screen | `home.start` · **Home**, Live, Movies, Series | After authentication without valid recovery. Seed one Home return destination. Unavailable or failed sections return Home once. Never autotune. |
| B02 · Home content | `home.tab` · **Last Watched**, Favorites. `home.recentCount` · **10**, 5, 15, hidden | Display only. Preserve limits of 50 history and 100 favorites. Skip absent rows. Benchmark 100 favorites and 15 thumbnails. |
| B03 · Card size | Appearance `browse.density` · **6 columns**, 5, 4 | Next list open. Proposed effective caps are five for large text and four for extra large. Share metrics with VirtualList. Restore by ID across incomplete rows. |
| B04 · Sort | `browse.sort` per Live, Movies and Series · **Provider order**, name, newest when dates are reliable | Sort a copy once per change, keep stable ties. Never reorder episodes, Continue or history. Check missing dates and repeated titles. |
| B05 · Start category | `browse.startCategory` per type · **All**, last, favorites where supported, specific category | Restore by ID after categories load. Back state wins. Missing or locked category falls back to eligible All. Do not save search strings as preferences. |
| B06 · Organize groups | `browse.hiddenCategories` · **None**, multi-select and restore | Filter sidebar, All, list search and counts. Preserve favorites and history. Explain possible Home visibility. Organizational hiding does not enforce access control. |
| B07 · Artwork | `browse.artwork` · **Normal**, channel logos only, no external images | Suppress disallowed src, preload and fetch paths including RecentCard and Details. Keep geometry with text fallback. Cancel possible requests and ignore late delivery. |
| B08 · Recently added | `live.recentDays` · 3, **7**, 14, 30 | Rebuild Live Recently Added only on open or refresh. Normalize seconds and milliseconds. Exclude missing dates. Preserve Last Watched. |

Use [startup performance guidance](https://developer.mozilla.org/en-US/docs/Web/Performance/Guides/Optimizing_startup_performance) and [local Home measurements](../../lg-tv-ui-issues.md). Never sort the full catalog per arrow press.

<a id="guide"></a>

### 5.7 Guide, catch-up and notifications · T10

| ID and need | Key and options | Effect and acceptance check |
|---|---|---|
| G01 · What's on | `guide.mode` · **Off**, now/next, channel guide | Call `getShortEpg` after channel selection settles. Call `getFullEpg` only on guide open. Missing data shows Guide unavailable without delaying video. |
| G02 · Time correction | `guide.zone` · **TV**, valid provider zone. `guide.offsetMinutes` · **0**, −720 to +840 by 15 | Prefer valid Unix instants. Separate display zone from ambiguous source parsing. Apply offset once to display and now/next boundaries. Preserve original archive times, TV clock and expiry. |
| G03 · Freshness | `guide.freshness` · **5**, 15, 30, 60 minutes and Refresh now | Set on-demand cache validity, without polling every channel. Cancel or ignore stale replies. Retain last successful data with a stale label on failure. |
| G04 · Catch-up | `guide.catchup` · **Off**, show verified availability | Require archive permission, duration, provider time format and a valid window. Test midnight, zone changes and expiry. Use separate routing and history from ordinary Live. |
| N01 · Episode checks | `notifications.enabled` · **Existing value or On**, Off | Use the current service. Stop new tasks, reject late results and hide the Home row safely. Retain subscriptions and show disabled status in Details. |
| N02 · Schedule | `notifications.check` · **Authenticated startup**, daily on use, manual. Check now action | One scheduler after restore or login. Daily means first opportunity 24 hours after the owner's last successful check. No signed-out or background jobs. No OS notification promise. |
| N03 · Manage subscriptions | `notifications.manage` · remove one or all with confirmation | Update Details, results and Home together. Preserve prior results on individual failures. Late work cannot revive a subscription. Leave progress intact. |

See [guide conventions](https://kodi.wiki/view/Settings/Live_TV/Guide), [date and time formatting](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/DateTimeFormat), [request cancellation](https://developer.mozilla.org/en-US/docs/Web/API/AbortController/abort) and [existing notification design](../specs/2026-10-18-episode-notifications-design.md). Validate raw provider text before decoding any encoded fields.

<a id="privacy"></a>

### 5.8 Accounts, appearance sharing and privacy · T1, T6, T11, T12, T13

| ID and need | Key or action | Effect and acceptance check |
|---|---|---|
| U01 · Subscription | `account.summary` read only | Show status, expiry, active/max connections, declared formats and observation time from the last verified session. Distinguish unknown from zero. Exclude credentials and server URL. |
| U02 · Sign out | `account.signOut` | Warn with the date and scope. Isolate immediately and disable automatic sign-in. Only the verified returning owner cancels the deadline. Apply section 7. |
| U03 · Personal appearance | `appearance.library` | Give each account its own style. When a new account opens Settings, offer available styles anonymously with preview, defer and dismiss. Never apply someone else's style automatically. |
| U04 · Copy appearance only | `appearance.import` · preview, import, cancel | Copy allowlisted values into a recipient-owned record. Cancel or failed persistence restores the previous appearance. Changes to either owner remain independent. Exclude language, history and playback. |
| U05 · Reset preferences | `preferences.reset` · one field, section, all eligible preferences | Summarize affected values. All covers the current owner's own style and ordinary preferences. Preserve credentials, subscriptions, content, PIN and other owners' deadlines. Report partial failures. |
| U06 · Erase local data now | `account.eraseLocal` · separate confirmed action | Explain that provider subscription remains. Remove the authenticated owner's local data and original style. Preserve copies previously imported by others. Report incomplete removal. |
| H01 · Recording privacy | `privacy.record` · **History and progress**, progress only, save neither | Apply to future writes, including exit and background. Preserve old records until deliberate deletion. Progress-only mode cannot create history cards or a recovery marker that relies on stale history. |
| H02 · Clear history | `privacy.clearHistory` · item, type, all for owner | Clear matching history and dependent recovery. Keep progress and favorites. Explain that Continue can still infer an episode from progress. Check Home and Live Last Watched. |
| H03 · Clear progress | `privacy.clearProgress` · movie, episode, series, all for owner | Delete matching positions, pending saves and recovery. Keep history and favorites. Continue may still identify the episode without a timestamp. |
| H04 · Screen privacy | `privacy.hideRecent` · **Show**, hide viewing traces | Hide recent rows, Live Last Watched, progress badges, Continue and revealing episode cards. H01 governs storage. B02 alone changes a Home row. |
| H05 · Favorites | `favourites.manage` · remove one, type or all | Show count and default to Cancel. Update ID sets, Home, Details badges and Live. Preserve history and progress. |
| F01 · Optional family protection | `family.lock` · **Off**, selected categories/items, flagged content, subject to D5 | Enforce before protected data, art or playback from any path. Flags can be absent or inaccurate. Require separate PIN verification, rate limits and approved recovery before release. |
| F02 · Unlock duration | `family.unlock` · **This item**, 15 minutes | Memory only. Revoke on hide, account change or expiry. Test search, favorites, recovery, next episode, reset and style copy. |

See [LG privacy guidance](https://webostv.developer.lge.com/distribute/app-self-checklist), [OWASP client storage](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html), [logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html), [history visibility](https://help.netflix.com/en/node/22205) and [parental controls](https://kodi.wiki/view/Settings/Live_TV/Parental_control). The 14-day policy comes from the owner.

<a id="network"></a>

### 5.9 Network, storage and support · T13

| ID and need | Key or action | Effect and acceptance check |
|---|---|---|
| C01 · API timeout | `network.apiTimeoutSeconds` · **10**, 20, 30 | Next API requests through initial response under current client semantics. Never promise a video or full-body timeout. No infinite setting. |
| C02 · API retry count | `network.apiRetries` · 0, 1, **2** | Snapshot at request start. Preserve cancellation and 4xx exclusions. Avoid authentication loops. Separate from L06. |
| C03 · Catalog freshness | `catalogue.refresh` · **Session**, 6 or 24 hours on use, manual per type | Explicitly handle Infinity on complete lists and categories. Keep catalogs in memory. Share in-flight requests and publish complete results only. Preserve last good data. |
| C04 · Clear cache | `storage.clearCache` · images, catalogs, guide, all | Clear selected app caches, prevent stale repopulation and safely release object URLs. Keep account data and running playback. Warn that future loading consumes bandwidth. |
| C05 · Test connection | `support.connection` · status or explicit test | One cancellable, timed request to the current provider without opening a stream or altering the session. Show error class, duration and time. Do not display raw responses. |
| C06 · About | `support.about` read only | Show build version, platform generation if available, verified capabilities and estimated active-account data size. Avoid other account counts or unsupported TV free-space claims. |
| C07 · Local support report | `support.report` · view locally | Allowlist platform, version, error code and timings. Exclude links, IDs, owner names, content titles and images. Never upload automatically. Test synthetic secrets in paths, queries and errors. |

Use [Web Storage](https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API), [quota handling](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria), [AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController/abort) and [logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

<a id="playlists"></a>

### 5.10 Independent playlist phase · T14

| ID and need | Key or action | Effect and acceptance check |
|---|---|---|
| S01 · Add a list | `sources.addPlaylist` · proposed HTTPS input | Check readable text and preview valid, rejected and group counts. Reject single-channel manifests with an explanation. Leave Xtream unchanged on import or cancel. |
| S02 · Choose source | `sources.active` · **Xtream** or an approved list | Scope identical IDs by source. Stop the prior stream on confirmed change and clear related view/cache state. Show only actual capabilities of the selected source. |
| S03 · Manage list | `sources.manage` · refresh, confirmed removal | Reconcile stable IDs and favorites. Preserve last good version on parser failure. Explain effects on history and favorites before removing this source. Return to Xtream if available. |

Start with import from Settings under an authenticated account. Playlist-only sign-in, USB input, sync or aggregation across multiple sources require a distinct identity and permission decision.

<a id="formats"></a>

## 6. Stream selection and webOS compatibility

| Input | Meaning | Implementation rule |
|---|---|---|
| M3U or M3U8 channel list | Text describing channels and independent URLs, possibly group-title and tvg-id | T14 only. A suffix, `#EXTM3U` or `#EXTINF` alone cannot identify the type. |
| HLS | Multivariant or media playlist for one presentation, commonly .m3u8, possibly identified by MIME | Examine structure and HLS markers such as `#EXT-X-STREAM-INF` and `#EXT-X-TARGETDURATION`. Never import segments as channels. Reject ambiguous input. |
| Direct MPEG-TS | A continuous output some providers expose at .ts. HLS may itself contain TS segments. | Local file or segment playback does not prove support for a continuous HTTP stream. Require provider and target-device evidence. |
| MP4, MKV, WebM and other containers | Container and codec compatibility depends on actual media | Use supplied movie and episode metadata. Renaming a URL cannot transcode content. Keep catch-up separate. |

See [RFC 8216](https://www.rfc-editor.org/rfc/rfc8216.html#section-4), [IPTV list examples](https://kodi.wiki/view/Add-on%3APVR_IPTV_Simple_Client), [LG's generation-specific codec table](https://webostv.developer.lge.com/develop/specifications/video-audio-220) and [LG developer forum discussion on direct TS](https://forum.webostv.developer.lge.com/t/video-video-mp2t-iptv/3485). One generation's table cannot certify every TV.

1. **Authorize.** Validate owner, source, access, lock and channel ID before constructing a URL or recording a view. Preserve validated playlist URLs as provided.
2. **Normalize.** Trim whitespace, leading dot and case. Restrict to known outputs. A nonempty provider list is authoritative. Missing or empty means unknown. A nonempty list containing only unrecognized values does not mean unrestricted. Do not add RTMP.
3. **Resolve.** Try explicit one-time choice, then L02, L01 and Auto. Auto respects an eligible channel-declared output, then permitted HLS, then allowed, proven TS. With no declaration preserve the HLS default. A possible result from `canPlayType` alone is insufficient.
4. **Handle conflicts.** Preserve a now-ineligible saved choice. Explain why and offer Use Auto once if safe. If silent recovery is impossible, return to a safe screen with a reason. No parallel format probes or implicit use of unavailable TS.
5. **Route consistently.** List, pointer, CH+/−, Home, a favorite without history and recovery use the same decision. Supply the actual transport to playback. Reconnect only on explicit Reopen now. Preserve focus and presentation mode.
6. **Bound retries.** Preserve `_retryLimit` and the current webOS behavior. HTTP error 4 on eligible webOS HLS Live or VOD and startup timeout receive up to two retries. Other eligible errors can receive five per the existing function. Delay is two seconds. Decoder error 3 is terminal. Preserve the 25s connection and 12s early-stall checks, including buffer-growth grace. L03 permits one extra source load after eligible exhaustion, no second retry cycle or oscillation. Manual mode disables L03. Cancel stale work on hide, stop, replacement or exit. Error 4 alone cannot diagnose an unsupported format.
7. **Prove playback.** Record visible feedback, metadata, first canplay, sustained movement, stalls, errors and load count. Compare the same permitted channel across formats where available. Redact links and identity. Neither HTTP success nor playing alone proves sustained playback.

[LG's native playback limits](https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm) exclude speeds other than 1.0 and native fast-forward/reverse. A discrete seek is different. Live seeking requires an actual seekable DVR window. Avoid controls that promise a particular native buffer size, forced 4K, transcoding or decoder selection. Leave TV power, volume, HDR and OS settings unchanged. Recording, multiple simultaneous streams and background playback are separate projects.

<a id="ownership"></a>

## 7. Account lifecycle and appearance ownership

**Final owner decision.** Each account owns its appearance. A successful sign-in by the same owner before 14 days restores it automatically. At expiry remove the entire local account, original appearance and identity binding. Completed imports are independent records owned by their recipients. Without a confirmed import nothing survives. Another account's activity never extends the original deadline.

### 7.1 Records and ownership

| Record | Contents | Lifetime and visibility |
|---|---|---|
| Active credentials | Verified server and login data in the account adapter | Active session and existing auto-login only. On explicit logout remove from disk, memory and prefilled login controls immediately. Never copy into retention. |
| Protected owner directory | Opaque account ID, protected matching reference, state, logout and expiry times, style ID and session generation | Account layer only. No reusable login secrets. Delete the matching reference with the expired owner. |
| Private account namespace | Favorites, sanitized history, progress, subscriptions and results, ordinary preferences, family policy and safe source references | Active or isolated until expiry. No raw signed links or reusable source secrets after logout. Never accessible to another account's pages. |
| Personal appearance | One exclusive owner, style ID, schema version and confirmed visual values | Editable by its owner. The library exposes anonymous previews only while eligible. Delete the original with its owner even when other accounts copied it. |
| Transient state | Panel, preview, track override, temporary unlock, timers, requests, in-memory URLs and suspension marker | Remove at logout. A suspension marker is valid for less than 30 minutes in the authenticated session. It never survives into retention. |

**Identity matching.** Prefer a verified stable provider identity. Otherwise use the normalized provider origin and authenticated username under provider-specific case rules through a protected local matching reference. Never match on name alone, password, display label or stream ID. Verify ports, scheme changes, identical usernames across providers and password rotation. Do not merge aliases speculatively. If ownership cannot be proven, deny restoration. Validate safe persistence on target hardware before releasing retention. Key prefixes alone cannot protect data on a shared device.

### 7.2 State transitions and deadline

| Event | Required sequence | Visible result |
|---|---|---|
| Cancel logout | No deadline, session teardown or deletion. | Existing owner stays active and focus returns to Sign out. |
| Confirm logout at T | Block new input, finalize permitted activity and last confirmed style, durably prevent automatic re-entry, invalidate old replies, stop playback, requests and tasks. Remove login secrets immediately, clear memory, recovery and accessible navigation state. | Neutral Login. Owner data remains isolated until T + 336 hours. Only the anonymous style can be previewed and copied. Hide, close and network failure do not start retention. |
| Time advances | Store absolute timestamps. Deadline equals T + 1,209,600,000ms. Use local time only for display. Schedule the nearest deadline while active. Check at launch before auto-login, on foreground and before reads, previews, imports and commits. | Daylight-saving changes cannot alter the interval. Avoid dependence on a continuously running timer. |
| Same owner returns early | After successful authentication recheck identity and time. Cancel only this owner's deadline. Bind its namespace and apply its style before the first authenticated frame. Invalidate older deletion work. | Restore original favorites, progress, history, notifications and style automatically. No replacement-style prompt. A subsequent explicit logout starts a fresh period. |
| Failed login or another owner | Keep the prior deadline. Isolate caches, requests and navigation. New user starts with defaults. | No previous credentials, titles, images, search, history or account details. Offer eligible styles only on entering Settings. |
| At or beyond deadline | Deny access when current time is greater than or equal to the deadline. Mark deletion pending, remove scoped records, resources, original appearance and matching reference. Remove the cleanup marker after verification. Resume safely after interruption. | Even login started before the deadline counts as new if verification finishes at or after it. Never disturb another active owner. |
| App closed or TV off | Purge at first subsequent launch or foreground before exposure or restoration. Cancel an expired source preview and restore the recipient's confirmed view. | Restoration is barred at the deadline. No guarantee of physical erasure while powered off. No extra background service. |
| Write, delete or clock failure | Quarantine unresolved records. Retain minimal cleanup intent where possible and retry. Do not report a successful logout or deletion without evidence. If the clock is invalid or earlier than T, withhold restoration and irreversible deletion until corrected. | Redacted recovery guidance. Never silently extend retention, perform an origin-wide wipe or reauthenticate a pending logout. |

See [LG app lifecycle](https://webostv.developer.lge.com/develop/getting-started/app-lifecycle), [visibility management](https://webostv.developer.lge.com/develop/guides/app-lifecycle-management) and [system time changes](https://webostv.developer.lge.com/develop/references/system-service). A local-only app cannot prove the accuracy of a deliberately manipulated TV clock.

**Proposed logout copy for both entry points**

> Your login details will be removed from this TV now. Sign back in to this account before [local date and time] to restore your appearance, favorites, history and progress. After 14 days, the app deletes your local data and original appearance. If the app is closed, it finishes deletion the next time it opens. Other users on this TV can copy your appearance only during the retention period. Their completed copies remain theirs.

Default to Cancel, with Sign out as the second action. Recalculate the displayed deadline at confirmation if the dialog was open for a long time.

### 7.3 Copy an appearance

1. Proposed visual allowlist: A01–A09 and B03 only, including theme, accent, focus, contrast, font, scale, weight, motion, margins and density. Copy validated value IDs. Never import arbitrary CSS or files. Test the boundary whenever the list changes.
2. Build a new allowlisted value object. Exclude origin owner IDs, URLs, timestamps, deadlines, locale, content, account, lock, channel, audio, caption, playback, notification, browsing history, cache and hidden-category data.
3. At a new account's first Settings visit, after expiry cleanup, offer eligible customized appearances from other owners. Use “Saved appearances are available on this TV. Preview one and copy it to your account?” Offer Browse, Later and Don't ask again. Later defers to the next visit. Dismissal affects only this account. Manual access remains available. Never interrupt sign-in, playback or a restored owner.
4. Label cards Style 1, Style 2, using identical fictional sample content. Do not reveal account names, account counts, provider artwork or subscriptions. Matching visual values do not merge ownership. Avoid download counts and permanent donor relationships.
5. Recheck source validity and revision plus current recipient immediately before committing. If changed, repeat preview. If expired, cancel. Save one independent recipient-owned copy with undo. Failure or Back restores the prior confirmed style. Import never extends donor retention.
6. Deleting A always deletes A's original. B's confirmed copy survives on B's own lifecycle. If B signs out, its deadline is independent. Preview alone creates no retained copy.

### 7.4 Required fake-clock examples

| Scenario | Expected result |
|---|---|
| A signs out at 10:00 Cairo time on 21 December 2026. Authentication completes at 09:59:59 on 4 January 2027. | Automatically restore A's appearance and isolated records. Cancel the old deadline. |
| Same setup, authentication completes at exactly 10:00:00 on 4 January. | Original style, history, favorites, progress, subscriptions, preferences and binding expire. Fresh account. No import of the old appearance. |
| B copies A's style and changes its color. A returns on day 13. | A sees the original color. B keeps the edit. No playback or favorites transfer. |
| B imported, C only previewed, A is absent for 15 days. | B retains the independent copy. A's source disappears. C has no copy or ongoing preview. |
| TV is off for 20 days, or another user has the same username on another server. | Clean before rendering. Never bind the other provider's identity. |
| A returns, signs out again five days later, and the first timer fires while B uses the app. | Stale timer cannot erase A early or touch B. |

### 7.5 Migration from shared storage

- Inventory `iptv_settings`, `iptv_watch_history`, `iptv_playback_progress`, `iptv_favourites`, `iptv_episode_notifications` and `iptv_suspended_playback`. Keep credentials scoped to the active login only. Eliminate broad clears.
- Resolve existing data against the verified legacy context before new login can overwrite it. Quarantine unproven ownership. Do not assign unidentified records to the first new user, infer logout on upgrade or guess a deletion target.
- Verify legacy playback URLs against the correct account before converting to source, type, IDs and a validated extension when needed. Remove URLs in the new representation. Sanitize thumbnails, metadata, search values, history state and image references. Rehydrate safe artwork where available. Missing images must not prevent recovery.
- Make migration resumable. Read, validate, stage a protected version, verify IDs and counts, switch the active index, then retire the old records. Do not create plaintext backups. Exercise loss of power and quota. Resolve sensitive remnants before confirming sign-out. Repeated migration must neither duplicate items nor resurrect reset values.
- Invalidate service memory including `_cache`, `_idSet`, `_lastSaveTime`, in-flight catalogs, images, EPG and episode checks. Scope late results by generation. Prevent access to old history entries even if a new user is authenticated. `isAuthenticated()` alone is insufficient.

<a id="effects"></a>

## 8. Interactions and failure behavior

| Collision | Precedence and side effect | Regression test |
|---|---|---|
| Suspension vs B01 and P05 | Purge expiry, verify session and access, consume valid recovery, otherwise route to start page. Same document leaves VOD paused and uses L07 for Live. | Hide during seek and resume twice. No duplicate seek, request or marker reuse. |
| Continue vs replay | Keep the furthest episode for Continue. Restore the actual episode, position and Details focus. | Watch 7 then replay 3. Recreate the document. Resume 3, keep Continue at 7 and focus 3 on Back. |
| Resume vs quick panel vs error | Prevent overlapping the panel with resume or PIN. Terminal error or end must cancel preview and release listeners before the higher priority action. | One OK causes one action. Back from a nested selector returns through the panel to video. Check pointer and popstate alone. |
| Start over vs reset and H03 | Start over skips only this seek. Existing `_resetHistory` treats movies and series differently. Prevent stale prefix reads and deferred writes from reviving cleared progress. | Test 9s, 10s, 94%, 95% and positions older than 30 days. |
| Privacy and saves | H01 save-neither stops history, progress, final writes, new markers and inference of fresh viewing in checks. Preserve deliberate subscriptions and favorites. | Compare storage before/after mini Live, standalone video, episode changes, hide and destroy. Exercise H04 with two accounts. |
| Sleep vs next | Sign-out, lock, sleep expiry, hide or manual episode change cancels the countdown. | Simultaneous end and sleep stop once with zero next requests. |
| Appearance vs focus | Contrast overrides theme and accent. Geometry safety precedes density. Restore the ID after filters, metrics and counts change. | Six to four columns, partial last row, language change. Keep focused and playing channels distinct. |
| Family vs filters | B06 is organizational. Recheck protection before exposing metadata, art or starting playback. | Test search, Home, notifications, guide, CH+/−, recovery and next episode. |
| Old account requests | Check both session and request generations. Old completion must not remove the new request's controller. | Deliver A's EPG, credential save or episode checks after B logs in. No stale write, redraw or follow-up. |
| Reset vs full storage | Limit reset to its scope. Preserve unrelated records. Handle partial commits explicitly. | Simulate read denial, quota and cleanup interruption. No silent favorite or notification loss. |
| Source vs display | Styling and language changes leave the decoder intact. Explicit source reopen respects one connection. | Style import causes zero source loads. Explicit reopen causes one. Stale retries cannot follow. |

**Adjacent planning work.** If [personalized recommendations](2026-12-21-personalized-recommendations.md) ships, treat signals, results and related settings as account data under H01, H04, isolation, retention and deletion. Never copy them through style import. Neither feature requires the other.

Provide localized copy for no eligible styles, expired previews, missing tracks, changes delayed until next tune, failed writes and incomplete deletion. Always give the safe next action. For example, “This appearance expired. Your previous appearance has been restored.” Return focus to the next valid card or Back. When cleanup fails, say that access is blocked and offer a scoped retry.

<a id="work"></a>

## 9. Work packages for implementing agents

IDs are stable identifiers. Start with T0, T1, T6 and T11's account logic. Follow with T2, T3, T5, T7, the base T8 panel, T11's appearance and reset UI, and T13's U01 summary. Review the base release before extensions. T12 requires a family policy decision. T14 is a separate playlist phase. Appearance import belongs in the base release.

For each package, read the applicable rows first, add one failing behavior test at a time, run it, make the smallest future change and rerun the focused suite. Coordinate edits to `src/main.js`, the player and shared storage through one integration owner. Never ship an intermediate mix of shared keys and isolated accounts.

### T0 · Baseline and capability evidence

- [ ] Read `package.json`, `vite.config.js`, `webos/appinfo.json` and `docs/lg-tv-*.md`. Compare checkout and report revisions. Record future evidence in `docs/player-settings-qa.md`.
- [ ] Establish the existing test result separately. Prepare synthetic same-content IDs across accounts, equal usernames across servers, an injected clock and a failing store.
- [ ] Record HLS, direct TS, audio, captions, pointer and Back on target devices as verified, unsupported or untested. Do not present untested capabilities as working.

### T1 · Core, contracts and persistence

- [ ] Add `tests/SettingsArchitecture.test.js`, `tests/SettingsContracts.test.js`, `tests/Preferences.test.js` and `tests/PreferencesStorage.test.js`. Cover prohibited imports, invalid values, unknown fields, newer schema, failed writes, duplicate listeners, canceled previews and two owners.
- [ ] Define JSDoc contracts in `src/settings/application/ports.js` and the public interface in `src/settings/index.js`. Compose per-section descriptions in `src/settings/domain/definitions.js`. Use `src/settings/domain/resolvePreference.js` for precedence and `src/settings/domain/migrations.js` for pure legacy conversion.
- [ ] Create `src/settings/application/Preferences.js`, `src/integrations/settings/PreferencesStorage.js`, `src/integrations/settings/SettingsBridge.js` and `src/integrations/settings/Capabilities.js`. Bind initialization in `src/main.js` once T6 verifies the owner. No additional startup network round trip.

### T6 · Identity, migration and playback references

- [ ] Add `tests/AccountIsolation.test.js` and `tests/HistoryMigration.test.js`. Extend `tests/Startup.test.js` and `tests/PlaybackRecovery.test.js` for failed sign-in, shared names, interrupted upgrades and replays.
- [ ] Create `src/services/AccountScope.js` for ownership and generation, `src/services/AccountMigration.js` for staged migration and `src/services/PlaybackReference.js` for source-scoped media identities without stored playback URLs. Bind services before their first reads.
- [ ] Update `src/api/XtreamAuth.js`, `src/api/XtreamClient.js`, `src/api/router.js`, `src/config/settings.js`, `src/config/SettingsStorage.js`, `src/pages/login/login.js` and `src/pages/splash/SplashPage.js`. Test candidate login without mutating current account. Persist once after success. Ordinary restore must not resave credentials.
- [ ] Update `src/models/WatchHistoryEntry.js`, `src/services/WatchHistoryService.js`, `src/services/PlaybackProgressService.js`, `src/services/FavouritesService.js`, `src/services/EpisodeNotificationsService.js` and `src/services/PlaybackRecovery.js`. Adapt all writers in LiveTV and PlayerPage, and readers in App, Details, Home and episode checks. Replace URL equality only after verifying migration and equivalent owner, source, media and replay checks.
- [ ] Inspect history, recovery, favorites, navigation and diagnostics for credentials and signed images. Read legacy data only under its proven owner. Exercise full storage and access denial.

### T11 · Sign-out, appearance library and privacy · U02–U06, H01–H05

- [ ] Add `tests/AccountRetention.test.js`, `tests/AppearanceLibrary.test.js` and `tests/ViewingPrivacy.test.js`. Include all section 7 examples, interruption before credential removal and expiry during preview.
- [ ] Create `src/settings/domain/retentionPolicy.js` for deadlines, `src/settings/domain/appearancePolicy.js` for the allowlist, `src/settings/application/AccountRetention.js` for lifecycle orchestration, `src/settings/application/AppearanceLibrary.js` for copying and `src/integrations/settings/DataActions.js` for external cleanup.
- [ ] Replace broad clearing in `src/main.js` with a single sign-out command for both entry points. Coordinate T6, `src/tasks/EpisodeCheckTask.js`, `src/utils/WebOSBackHandler.js` and `src/utils/ImageCache.js`. Check expiry before restore or foreground. Redact history logs.
- [ ] After T2 and T3, wire confirmations, sharing and privacy controls in `src/pages/settings/SettingsPage.js`, `src/pages/home/home.js` and `src/pages/details/MediaDetailsPage.js`. Add `tests/SettingsAccountFlow.test.js` to verify auto-restore, independent copies and row updates.

### T2 · Settings page and navigation · NAV1–NAV4, NAV6

- [ ] Create `tests/SettingsPage.test.js` and update `tests/HomePage.test.js`. Replace dialog-internal assertions with one-action opening and correct return focus.
- [ ] Create `src/pages/settings/SettingsPage.js`, `src/pages/settings/settings.html`, `src/pages/settings/settings.css`, `src/components/SettingPicker/SettingPicker.js` and `src/components/SettingPicker/SettingPicker.html`. Use PAGE_ID, mount, destroy and TemplateEngine. Render only the active section.
- [ ] Add PAGES.SETTINGS in `src/config/AppConstants.js`. Use HOME_NAVIGATE in `src/main.js`, import CSS and separate Home return context from content-list state. Remove old settings ownership from `src/pages/home/home.js`, `src/pages/home/home.html` and `src/pages/home/home.css`.
- [ ] Reuse `src/input/RemoteKeyMapper.js`, `src/input/RemoteActions.js` and `src/utils/WebOSBackHandler.js`. Repeat open/close 20 times without accumulating handlers, accidental logout or app exit.

### T3 · Appearance, typography and geometry · A01–A09, B03

- [ ] Create `tests/Appearance.test.js` and `tests/LayoutMetrics.test.js`. Extend `tests/VirtualList.test.js` for incomplete rows, new geometry and focus by ID.
- [ ] Create `src/integrations/settings/AppearanceAdapter.js` and `src/utils/LayoutMetrics.js`. Apply common tokens in `src/styles/global.css` and remove the old contrast read from `src/main.js` after migration. Provide stable fallback fonts.
- [ ] Audit `src/pages/home/home.css`, `src/pages/login/login.css`, `src/pages/splash/splash.css`, `src/pages/livetv/livetv.css`, `src/pages/movies/media.css`, `src/pages/series/series-extra.css`, `src/pages/details/details.css`, `src/pages/player/player.css`, `src/components/MediaCard/MediaCard.css`, `src/components/VideoPlayer/VideoPlayer.css` and `src/components/ResumeAlert/ResumeAlert.css`. Verify relevant styles reach the bundle. Keep unauthenticated screens neutral.
- [ ] Update row height, grid navigation and card widths together. Check 130% text, help, dialogs and selector controls before exposing the largest size.

### T5 · Player policy · P01–P09

- [ ] Create `tests/PlaybackPreferences.test.js`. Extend `tests/VideoPlayer.test.js` and `tests/PlayerPage.test.js` for options, boundaries, missing duration, suspension and concurrent manual/automatic episode selection.
- [ ] Create `src/services/PlaybackPolicy.js` for seek, resume and next decisions and `src/services/SleepTimer.js` for the session deadline. Update `src/components/VideoPlayer/VideoPlayer.js`, `src/components/VideoPlayer/VideoPlayer.css` and `src/pages/player/player.css`. Preserve explicit content identity.
- [ ] Update `src/pages/player/PlayerPage.js`, `src/components/ResumeAlert/ResumeAlert.js` and `src/pages/details/MediaDetailsPage.js`. Share initial and subsequent episode preparation. Detach stale canplay listeners. Keep episode selection separate from in-episode seek.
- [ ] Add Next UI in `src/components/VideoPlayer/VideoPlayer.html` with decisions owned by PlayerPage. Dispose ended handlers, countdowns and timers.

### T7 · Live output · L01–L08

- [ ] Add `tests/LiveOutputPolicy.test.js` and `tests/LiveEntryPoints.test.js`. Extend `tests/LiveTVRecovery.test.js`, `tests/PlaybackRecovery.test.js` and `tests/VideoPlayer.test.js`. Include old history, changed preferences, manual retries and a single alternate.
- [ ] Create `src/services/LiveOutputPolicy.js` for effective output and reason. Adapt `src/models/AuthResponse.js`, `src/models/Channel.js`, `src/api/LiveService.js` and `src/api/router.js` to distinguish raw declarations from defaults.
- [ ] Integrate `src/pages/livetv/LiveTVPage.js` playback, switching, restoration and pointer/OK paths with `src/main.js` history opening, `src/services/PlaybackRecovery.js` and T6. Preserve the preview on fullscreen.
- [ ] Update `src/components/VideoPlayer/VideoPlayer.js` and LiveTV error handling. Separate manual eligibility from automatic budget. Verify suspension during retry. Gate L08 on hardware.

### T8 · Quick panel and media tracks · NAV5, M01–M07

- [ ] Create `tests/QuickSettings.test.js` and `tests/MediaTracks.test.js`. Cover absent, single, multiple, delayed and non-switchable tracks. Retain image and information controls without captions.
- [ ] Create `src/components/QuickSettings/QuickSettings.js`, `src/components/QuickSettings/QuickSettings.html`, `src/components/QuickSettings/QuickSettings.css` and `src/services/MediaTracks.js`. Share descriptions and picker. Import CSS in `src/main.js`. Never pass a full account to the panel.
- [ ] Update `src/components/VideoPlayer/VideoPlayer.html`, `src/components/VideoPlayer/VideoPlayer.css` and `src/components/VideoPlayer/VideoPlayer.js` for the gear, accessible names and focus order. Prioritize panel Back in `src/pages/player/PlayerPage.js` and `src/pages/livetv/LiveTVPage.js`. Test disappearing controls.

### T4 · Localization · I01–I03

- [ ] Create `tests/SettingsLocale.test.js`, `src/i18n/en.js`, `src/i18n/ar.js` and `src/i18n/formatters.js`. Cover key parity, digits, time, changes during selection and missing LG APIs.
- [ ] Audit `index.html`, `src/main.js`, all affected HTML and JS in Home, LiveTV, Movies, Series, Details, Login, Splash, Settings, VideoPlayer, ResumeAlert and QuickSettings, plus `src/pages/login/AuthErrorMapper.js`, `src/pages/login/LoginValidator.js`, `src/components/RecentCard/RecentCard.js` and `src/components/MediaCard/MediaCard.js`.
- [ ] Test mixed fields, RTL horizontal movement and title scrolling. Release a global language only once all user-facing paths are localized.

### T9 · Browsing and Home · B01–B08

- [ ] Add `tests/BrowsePreferences.test.js`. Extend `tests/HomeCatalogue.test.js`, `tests/HomePage.test.js`, `tests/VirtualList.test.js`, `tests/RecentCard.test.js` and `tests/ImageCache.test.js`. Test absent categories, empty lists, blocked images and repeated names.
- [ ] Create `src/services/BrowsePolicy.js`. Wire `src/pages/movies/MoviesPage.js`, `src/pages/series/SeriesPage.js`, `src/pages/livetv/LiveTVPage.js` and `src/components/VirtualList/VirtualList.js`. Preserve indexing, lazy load and T3 geometry.
- [ ] Update App, Home, both card renderers, Details and `src/utils/ImageCache.js`. Verify no prohibited image requests, including paths outside the cache.

### T10 · Guide and episode checks · G01–G04, N01–N03

- [ ] Create `tests/GuidePreferences.test.js` and `tests/EpisodePreferences.test.js`. Cover adjacent programs, zones, stale requests, unsubscribe during a check and account replacement.
- [ ] Create `src/services/GuidePolicy.js`. Update `src/api/EpgService.js`, `src/models/EpgEntry.js`, `src/pages/livetv/LiveTVPage.js`, `src/pages/livetv/livetv.html` and `src/pages/livetv/livetv.css`. Include start, exclude end. Reject invalid windows. Verify `LiveService.getTimeshiftUrl` and `Router.timeshift` against an authorized provider sample.
- [ ] Update the notification service, episode task, Home, Details and App. Prevent stale publication, notify the UI on enabled changes and preserve subscriptions.

### T12 · Conditional protection · F01–F02

- [ ] Add `tests/ContentAccess.test.js` and `src/services/ContentAccess.js`. Decide unclassified-content treatment and secure PIN recovery under D5.
- [ ] Gate cards and playback across Home, Live, Movies, Series, Details, PlayerPage, recovery, notifications, guide and T14. Never log PINs or store them in preferences. Prevent reset from bypassing restrictions.

### T13 · Summary, connectivity and diagnostics · U01, C01–C07

- [ ] Add `tests/SettingsDiagnostics.test.js` and `tests/NetworkPreferences.test.js`. Cover HTTP 4xx, cancellation, timeout, overlapping refreshes, Infinity and synthetic credential-bearing errors.
- [ ] Build `src/integrations/settings/Diagnostics.js` with allowlisted fields from `src/models/AuthResponse.js` and build metadata from `webos/appinfo.json`. No network request on open.
- [ ] Update `src/api/XtreamClient.js`, `src/api/LiveService.js`, `src/api/VodService.js`, `src/api/SeriesService.js`, `src/api/EpgService.js`, `src/utils/cache.js`, `src/utils/cacheHelpers.js` and `src/utils/ImageCache.js`. Evaluate freshness at request time because service construction precedes settings initialization.

### T14 · Independent playlist phase · S01–S03

- [ ] Add `tests/PlaylistImport.test.js` and `tests/SourceIsolation.test.js` with local fixtures for UTF-8, BOM, Arabic names, quoted commas, relative links, HLS master and media files, large lists, duplicate IDs and source collisions.
- [ ] Create `src/sources/PlaylistParser.js`, `src/sources/PlaylistSource.js`, `src/sources/XtreamSource.js` and `src/sources/SourceRegistry.js`. Integrate App, Live, Home and T6/T7. Always qualify content references by source.
- [ ] Validate size, line count and read time on hardware before setting release limits. Resolve relative links against the trusted list URL. Reject unsafe schemes, executable directives and HTML. Parse incrementally with cancellation. On [CORS failure](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS/Errors), explain the limitation. An [opaque response](https://developer.mozilla.org/en-US/docs/Web/API/Request/mode) cannot be parsed.
- [ ] Preview counts before confirmation. Preserve the old list on error or cancel. Never store a sensitive URL in general preferences or support reports. Base packages must work without T14.

<a id="qa"></a>

## 10. Verification, delivery and rollback

| Stage | Scope | Release gate |
|---|---|---|
| Foundation | T0, T1, T6 and T11 internals | Architecture contracts, protected migration, retention boundary and crash recovery pass. No cross-account leakage or new stored credential URLs. |
| Base | T2, verified A01–A07, P01–P06, P09, L01, L04, L06, NAV5, supported M07 and U01–U05 | Complete Home to settings to viewing to logout to B's import to A's return. Verify HLS. Demonstrate direct TS or document the limitation explicitly. |
| Extensions | Remaining T3, T4, T5, T7, T8, T9, T10, T11 and T13 | Each section ships independently with proven effects. Keep unavailable features out of active choices. |
| Separate work | T12 after policy approval and T14 after stable Xtream | Removing either must leave core settings, migration and Xtream functional. |

### Future verification commands

Use Node directly after the named files exist. The current package has no npm test script. These are instructions for implementation, not results of this planning task.

| Scope | Command | Required result |
|---|---|---|
| Baseline and each delivery | `node --test tests/*.test.js` | Record actual counts and existing failures. No new failures or concealed skips. |
| Boundaries | `node --test tests/SettingsArchitecture.test.js tests/SettingsContracts.test.js tests/Preferences.test.js tests/PreferencesStorage.test.js` | No forbidden dependency, cycle or silent write failure. |
| Ownership | `node --test tests/AccountIsolation.test.js tests/HistoryMigration.test.js tests/AccountRetention.test.js tests/AppearanceLibrary.test.js tests/SettingsAccountFlow.test.js tests/ViewingPrivacy.test.js` | Deadline, isolation, migration, copy independence and failed logout paths pass. |
| Interaction | `node --test tests/SettingsPage.test.js tests/HomePage.test.js tests/QuickSettings.test.js tests/Appearance.test.js tests/LayoutMetrics.test.js tests/VirtualList.test.js` | Shared values, single activation, intact layout and focus. |
| Playback | `node --test tests/PlaybackPreferences.test.js tests/LiveOutputPolicy.test.js tests/LiveEntryPoints.test.js tests/PlayerPage.test.js tests/VideoPlayer.test.js tests/LiveTVRecovery.test.js tests/PlaybackRecovery.test.js` | Consistent decisions at all entry points and bounded connections. |
| Catalog and startup | `node --test tests/Startup.test.js tests/HomeCatalogue.test.js tests/RecentCard.test.js tests/Catalogue.test.js tests/ImageCache.test.js tests/MediaDetails.test.js` | No redundant credential write, stale shared request or lost Details state. |
| Extensions | `node --test tests/SettingsLocale.test.js tests/BrowsePreferences.test.js tests/MediaTracks.test.js tests/GuidePreferences.test.js tests/EpisodePreferences.test.js tests/NetworkPreferences.test.js tests/SettingsDiagnostics.test.js` | Correct scopes, timing, capabilities and stale-response handling. |
| Separate phases | `node --test tests/ContentAccess.test.js` then `node --test tests/PlaylistImport.test.js tests/SourceIsolation.test.js` | Reject unauthorized content and misclassified HLS. Never mix providers. |
| Build | `git diff --check` then `npm run build` in a safe build workspace | Check packaged templates, IIFE, CSS, fonts and paths. The script cleans dist and output. Protect existing user artifacts. |

### Physical TV acceptance

- [ ] Use isolated test accounts, synthetic fixtures and injected time. No changing the TV clock, writing personal keys, logging out a real account or installing without authorization. Use permitted media.
- [ ] At 1920 × 1080 test physical remote, pointer, wheel and LG keyboard separately. Check overlays, focus restoration and 100 favorites. Label real versus simulated input.
- [ ] Use the project's 250ms visible-feedback target for open, navigate and save. Measure first open and ten warm repeats including the long-row case. Report median, worst and misses. Keep media startup latency separate and compare equivalent device and build conditions.
- [ ] Check dynamic backgrounds, RTL and mixed text, largest size, absent chosen font, safe area, neutral Login and the correct owner's first authenticated frame.
- [ ] For each available transport test three channels three times, including Home and list paths, plus movie and episode controls. Record loads, motion and stalls. A local TS file or HLS segment cannot count as direct TS.
- [ ] Test same-document foreground, recreation and explicit logout. Exercise the deadline before, at and after expiry with B active. Check storage and reports for secrets without printing them.
- [ ] Observe listeners, timers, requests and DOM nodes across 20 cycles. Require no sustained growth or video reload caused by an appearance change.

### Rollback

1. Disable a failed consumer at registration, keep valid saved data and use a safe effective policy. Never disable identity, expiry or lock enforcement when hiding a section.
2. Cancel failed previews and restore focus. Offer Auto explicitly after failed TS. Preserve both accounts after a failed import. Avoid changing VOD behavior due to Live failure.
3. Before migration activation, only fall back to protected, owner-verified legacy data. After activation use a compatible reader or forward correction. Never downgrade to a build that wipes the origin, stores raw links or revives expired data.
4. Block release for data loss, ownership leaks, lock bypass, incorrect expiry or broken Back. Record unsupported device features separately.

Each handoff must include case IDs, affected files, changed contracts, old/new defaults, application timing, ownership and recovery effects, test evidence, device generation and rollback instructions. Bring deviations from D1–D3 to the owner before implementation.

<a id="references"></a>

## 11. Evidence and limits

The linked references accompany their relevant cases. The original research date is 21 December 2026.

- Use current code and tests for behavior. [Startup](../../lg-tv-startup-results.md), [playback](../../lg-tv-playback-results.md) and [lifecycle](../../lg-tv-lifecycle-results.md) reports document earlier builds on specific hardware.
- Distinguish [LG review requirements](https://webostv.developer.lge.com/distribute/app-self-checklist) from design recommendations. Verify [Magic Remote](https://webostv.developer.lge.com/develop/guides/magic-remote), [Back](https://webostv.developer.lge.com/develop/guides/back-button), [engine generations](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine) and [native streaming](https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm) for the supported TV matrix.
- Use [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [RFC 8216](https://www.rfc-editor.org/rfc/rfc8216.html), [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html) and the linked MDN references to guide acceptance. Verify behavior in the embedded runtime.
- [Kodi](https://kodi.wiki/view/Settings/Player/Language) and [Netflix](https://help.netflix.com/en/node/121518) are examples of viewer preferences. Proposed colors, sizes, new timings and numerical ranges require product testing. The account lifecycle, entry points and source phasing come from the owner.
- Review section 3 and the architecture tests for dependency direction. Introduce infrastructure only when justified by a concrete requirement and a measurable acceptance test.

**End of plan.** All implementation and device verification remain future work.
