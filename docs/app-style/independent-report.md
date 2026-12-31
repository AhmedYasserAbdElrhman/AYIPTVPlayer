# Independent screen styles, Player and Login

29 December 2026 · Local engineering report · [Revision ledger](progress.md) · [Acceptance inventory](acceptance.md)

The combined code at `06fcaaa67021598ba6e9c3bc1c0d019e97da3a38` passed the local code review, automated suite, isolated builds and browser checks. This is the Part 31 worktree on `codex/app-style-part-31-combined`. The [local report handoff](parts/part-32-report.md) describes the subsequent documentation-only part. The protected target remains `codex/app-style-integration` at `e1a5feeaa45987b34c297203731bebe4b737fb57`. No protected branch was modified. No real provider, device, release or remote operations were performed. The owner retains the integration decision.

The evidence directory is `/Users/ahmadyasser/.codex/visualizations/2026/12/29/01a2c08a-0a0c-7dc0-b592-afc3e67fcd64`. Its paths below are relative to that directory. See `preview.html` for actual browser captures and `video-fit-review.html` for the nine-frame comparison. Early `AY-Review.html` studies and the pre-commit `report.md` are historical. All media fixtures are offline and synthetic. No study or QA files ship.

## Implementation and recovery

Six layouts resolve separately at the next eligible mount. The existing three presentations are reused. Home, Live, Movies, Series and both Details types can differ. A reset of one override restores the valid legacy choice, or Sidebar if unavailable. Appearance and full preference reset also remove the legacy fallback. The [decisions](decisions.md) and [architecture](architecture.md) cover disabled behavior and write boundaries.

The original branches and their histories remain isolated. Part 31 starts from Part 28 and carries the reviewed Part 25, 29 and 30 file contents in one scoped local commit. `combined-1/candidate.json` and its manifest identify the six disjoint inputs. The independent reviewer verified all 36 paths by Git blob, mode and SHA-256. Only the handoff was added to that assembly. `combined-final/candidate.json` records the exact committed archive and content digest. The two builds matched. Original main was observed on `e103f18` with nine existing working paths, outside this change.

Before any protected integration, verify the exact owner-approved source and target, clean worktrees, ancestry, path inventory and independent verdict. Use a fast-forward only where authorized and repeat the combined gate. Record the resulting SHA only after that operation. Withhold the candidate to roll back before use. After an independent save, keep the compatible v1 writer and disable the new capabilities as needed. An older writer can remove screen overrides. Retain ownership, expiry, locks and transfer restrictions.

## AUTOMATED and SIMULATED

macOS 26.3.1 arm64, Node 20.12.2, npm 10.5.0, Vite 6.4.1. Focused runs overlap the full suites. The coordinator's early subsets target Settings and routing. Each author also ran the affected component suites. See each directory's `focused.log`, `full.log`, build logs and emitted SHA-256 manifests. Every full run below passed without skips or cancellations.

| Snapshot folder | Focused | Full | Isolated builds |
| --- | ---: | ---: | ---: |
| baseline | 144 | 892 | 3 |
| part26 | 319 | 912 | 3 |
| part27-r3 | 331 | 924 | 3 |
| part28 | 337 | 930 | 3 |
| part29-r3 | 319 | 921 | 3 |
| part30-r3 | 319 | 918 | 3 |
| combined-1, pre-commit assembly | 589 | 945 | 3 |
| combined-final, exact Part 31 | 656 | 945 | 3 |

The coordinator used `node --test tests/*.test.js` or its sorted file equivalent. `verify-final.mjs` unpacks an exact Git archive, checks the manifest, then builds in three isolated scratch directories with copied installed dependencies. Historical pairs of `VITE_SETTINGS_MODULE / VITE_SETTINGS_PLAYLISTS` were 0/0, 1/0 and 1/1 with `npm run build`. Output files were identical across the three invocations of each revision. Capability-off and legacy-only paths were exercised explicitly in Node. All 11 retained artifacts in the protected tree matched their preflight hashes. JavaScript grew from 705,789 to 725,478 bytes and CSS from 140,386 to 154,396 bytes. The output checks covered JS syntax, relative links, manifest and assets. No installer was created.

## BROWSER with synthetic inputs

HeadlessChrome 148.0.7778.97 at 1920 × 1080. External requests were blocked by design. Recorded external attempts and page errors were zero. The browser exercised mounted app modules with local fixtures and actual History. The layout timing runner separately simulated the Details to Player History leg. `combined-final/journeys.json`, `mixed.mjs`, `route-fixture.js` and the matching journey directories document the additional real mounted app transitions.

| Cases | Evidence and scope |
| --- | --- |
| AS-A01–A06, B01–B06, C01–C06 | The 18 layouts retain their existing controller and layout tests. Browser matrix per run covered 60 Home, Live and catalogue trials and 36 Details checks in both directions with three text sizes across the suites. |
| AS-X01–X08, P01, P03, P04 | ScreenStylePreferences, Preferences, SettingsPage and SettingsAccountFlow cover 729 profiles, legacy inheritance, explicit Sidebar, one-field and bulk reset, retention, compatible rollback, transfer isolation, quota, background, conflicts, inactive and damaged bindings. `final-settings/picker-qa.json` records 108 miniature checks, 36 directed changes, six reload profiles, mirrored arrows, pointer, OK, Back, focus and zero preview storage I/O. |
| AS-X09, X10, X12, X13, P02 | AppStyleRoutes, ContentAccess, Family, History, catalogue and Details tests retain access, masking, withdrawal, artwork, search, focus and episode checks. Family on and off retained the Part 18 call sequence. The 14-step example ran in English at 100% and Arabic at 130%. Visible navigation buttons were clicked. Both Player returns kept their anchors and the third episode regained focus. The six service and media counters matched the legacy Cinematic Part 27 reference at every step, including existing metadata work on return. Separate trips covered direct Movies start, reverse Cinematic navigation, Settings return, and saving Quick Browse Movies from Settings before returning. |
| AS-X11, P05 | `final-player`, `fit-final`, `bright-final` and `archive-first` cover transport, loading, retry, terminal errors, information, Back, fullscreen, paused media continuity, synthetic catch-up and recovery. The Live page returned to preview with unchanged video, source, playback position and load count. Player automation, sleep, resume, captions and track guards also have simulated Node coverage. |
| AS-X14, X15 | See the matched measurements, teardown and builds. The retained outputs remained outside the scratch builds. |
| AS-P06 | `final-login/login-qa.json`, `login-busy.json` in the same folder and LoginPresentation cover both languages, fields, edit and Back, pointer, keyboard traversal, SSL, validation, busy controls, synthetic failure and retry, verified success, stale completion, and storage and erase messaging. Login uses public defaults. |

### Playback observations

The normal entry point in `src/boot.js` calls `createApp()` without a verified media-track adapter. This build offers no manual Audio row. A device integration can supply a verified adapter to read and select available tracks on the current media. The control requires multiple switchable options. A mockup language is illustrative. The catch-up probe likewise supplies its own synthetic verified contract. It does not establish an available service on a real device.

The native browser video used silent local WebM test frames. Five sampled positions per frame distinguished Contain, Crop to fill and Stretch for 4:3 and 21:9 on a 16:9 screen. A matching 16:9 source produced identical samples. Controls were hidden only for those frame captures. Item changes retained the node, source, paused state and position with one media load. An explicit current-item choice wins over the account default. Without an override, saving a default took effect immediately. A white-frame probe sampled the title, subtitle and elapsed time backgrounds in English 100% and Arabic 130%. The lowest sampled foreground contrast was 13.46 to 1. This is a spot check.

## Matched browser measurements

Both snapshots used HeadlessChrome/148.0.7778.97, 1920 × 1080 and local synthetic data. The runners exercise existing mounted screens and simulate the Details to Player history leg. The combined app fixture enables six screen selectors for the Settings timings. Mixed-style navigation and picker interaction are checked separately. Each run covers 60 layout trials, 36 Details checks and 20 teardown cycles for each of four suites. Page errors and external requests were zero.

Each time is in milliseconds. Misses count feedback over 250 ms, search over 500 ms and scroll gaps at or above 500 ms. A dash means no target was defined. One cold measurement is a sample only.

| Measure | Samples per version | Base median | Worst | Misses | Combined median | Worst | Misses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Settings cold | 1 | 42 | 42 | — | 18 | 18 | — |
| Settings warm | 10 | 16.0 | 17 | — | 16.0 | 17 | — |
| Input | 60 | 17.0 | 23 | 0 | 14.0 | 23 | 0 |
| Scrolling | 45 | 17 | 21 | 0 | 17 | 27 | 0 |
| Search | 45 | 224 | 225 | 0 | 222 | 224 | 0 |
| Mounts | 60 | 17.0 | 28 | — | 17.0 | 20 | — |
| Sidebar details mounts | 6 | 14.6 | 15.2 | — | 14.25 | 14.8 | — |
| Sidebar details input | 12 | 7.5 | 7.7 | 0 | 7.0 | 7.9 | 0 |
| Sidebar details scrolling | 120 | 7.1 | 8.2 | 0 | 6.6 | 7.6 | 0 |
| Cinematic details mounts | 6 | 15.4 | 16.3 | — | 14.95 | 15.7 | — |
| Cinematic details input | 12 | 7.55 | 8 | 0 | 7.15 | 8.5 | 0 |
| Cinematic details scrolling | 120 | 7.6 | 9.5 | 0 | 6.8 | 8.2 | 0 |
| Quick Browse details mounts | 6 | 15.3 | 16.7 | — | 14.2 | 14.8 | — |
| Quick Browse details input | 12 | 7.5 | 7.7 | 0 | 7.2 | 7.7 | 0 |
| Quick Browse details scrolling | 120 | 7.1 | 7.8 | 0 | 6.3 | 7.8 | 0 |

Deltas compare the last and first process measurements in each run. Heap movement includes browser and garbage collection noise. These short runs cannot establish long-term memory stability.

| 20-cycle suite | Nodes Δ base / part | Listeners Δ base / part | JS heap Δ bytes base / part |
| --- | ---: | ---: | ---: |
| app | 0 / 0 | 0 / 0 | 11552 / 17684 |
| sidebar | 0 / 0 | 0 / 0 | 7132 / 6076 |
| cinematic | 0 / 0 | 0 / 0 | 2372 / 2372 |
| quick-browse | 0 / 0 | 0 / 0 | -880 / -2344 |

The comparison uses the same machine and browser against the baseline archive and the exact Part 31 archive. Historical navigation and measurement logic were retained, with the current first Settings selector and scoped picker used for the candidate. `baseline/browser.json` and `combined-final/browser.json` contain the aggregates. The latter identifies the content digest mapped to the exact commit in `combined-final/candidate.json`.

On the earlier byte-matched assembly, the worst scroll gap was 89 ms, versus 21 ms at baseline and 27 ms on the exact commit. All three medians were 17 ms. The first assembly's one cold Settings sample was 47 ms. See `combined-1/measurements.md`. Neither a single cold mount nor the largest scroll gap establishes a sustained change. No measured threshold misses in either candidate run.

## Independent review and retest

All code findings below are closed by their original authors and reviewed again. Part 26 was reviewed at the exact working content, matched after commit and verified in the combined manifest. The Part 31 reviewer independently passed 239 focused tests. The final reporting revision is subject to separate read-only verification.

| Severity | Area and effect | Correction and evidence |
| --- | --- | --- |
| Medium | Preferences could show stale reset values after a conflict, leave an obsolete failed effect, or miss a subscriber update after rejected copy. | Adopt a validated newer revision, retire superseded failures, notify current subscribers. Four regression boundaries, copy probes and 720 alternating conflicts in `candidate-v3`. |
| Medium | AppStylePreview duplicated two Movie Details layouts. SettingsPage could keep a stale miniature without a native focus event. | Separate story and summary layouts. Use shared row memory for focus events and active-element fallback. All 18 structures and both text directions passed. |
| Medium | VideoPlayer Retry could lose directional focus or remain actionable during delayed access. A short Arabic Quick Settings value wrapped mid-word at 130%. | Keep the available action focused, mask pending admission and restore controls after admission. Allocate intrinsic value width with a safe cap. Six browser profiles and focused retry tests passed. |
| Medium | Login could clip validation, leave editing active while busy, and desynchronize keyboard and remote focus. | Compact error placement, guarded disabled fields and synchronized focus. Bilingual keyboard and busy probes passed. |
| Low | Default fit help misstated timing and Login could still show Connecting after success. | Bilingual timing help and synchronized verified success, covered by both browser and Node checks. |

## Limits and model allocation

The coordinator used the active Codex model. Five gpt-6.2-sol medium implementation assignments each had independent gpt-6.2-sol high review. The route reviewer also checked the combined code. There was no model escalation. Interrupted work resumed from its checkpoint. During Part 26 review an additional isolated full run exceeded the focused request without changing repository files. Metered usage and cost are unknown. The shared foundation comprises validation, activation and one picker contract. Each screen adds one binding, three sample layouts and six directed transitions plus ongoing bilingual focus, return and performance checks.

**PHYSICAL_DEVICE · UNVERIFIED.** Native LG keyboard, remote, lifecycle, compositor, decoder, track switching, live provider data and transport performance need separate device evidence. Local times measure UI work with synthetic data. No network or video delivery times are inferred. Release remains blocked pending required device evidence and owner approval.
