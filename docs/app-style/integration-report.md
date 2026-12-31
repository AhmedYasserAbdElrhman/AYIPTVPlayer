# App Style integration report

## Movie and Series Details · 28 December 2026

**Local integration passed.** Code revision `9c8ec46e85da3822e05cf0d3f395cbcf883eb9df` on `codex/app-style-integration` extends Part 18 at `7caef2fa7c0dbd6ab120d62c0c78178fe9f44882`. The last reporting commit changes documentation only. The integration workspace's PROGRESS.md records its final SHA. Physical LG and real provider checks remain outstanding. Release is blocked pending that separate evidence.

Choose **Settings → Appearance → App Style** or **الإعدادات ← المظهر ← تصميم التطبيق**. One choice now covers six screens. Arrows preview the choice, OK saves and Back cancels. The new layout applies on the next eligible mount. Each of the three styles includes a movie and a series detail view. The same entry controls artwork, watch progress, favourites, resets, episode notifications and Family Lock when eligible. Player retains its resume and seek rules.

### Verification by screen

The [inventory](acceptance.md) has **33 cases with local evidence** across 18 layouts and 15 shared cases. The table adds the six screens to the earlier 27. The original evidence below is dated separately. Current Node checks covered the full suite. The current browser matrix exercised all 18 layouts, including 36 Details combinations and 60 original layout trials. The browser uses a synthetic Player history round trip, without a decoder.

| Case | Mounted behavior | Local evidence |
| --- | --- | --- |
| AS-A05 | Poster, synopsis, privacy-aware watched percentage and Play | PASS · DetailsLayout, DetailsStyles, DetailsSidebar and browser Sidebar movie |
| AS-A06 | Vertical rail, bounded list, empty-season recovery and return by ID | PASS · DetailsSidebar, EpisodeWindow and browser Sidebar series |
| AS-B05 | Backdrop or decoded cover, gradient fallback and text contrast | PASS · DetailsArtwork, DetailsCinematic, gallery and bright-backdrop probe |
| AS-B06 | Mirrored horizontal seasons and a scrolling strip of 5, 4 or 3 cards with optional stills | PASS · DetailsCinematic, EpisodeWindow and gallery plus browser Cinematic series |
| AS-C05 | Compact movie card and separate scrollable story with conditional heading | PASS · DetailsQuickBrowse, DetailsStory and browser Quick Browse movie |
| AS-C06 | Horizontal seasons and 4, 3 or 3 episode columns by size with a partial last row | PASS · DetailsQuickBrowse, EpisodeWindow and browser Quick Browse series |

All six cases use MediaDetailsPage through the existing App route. AppStyleRoutes verifies every directed style transition for both title types, disabled and corrupt settings and unrelated pending defaults. The existing Home, Live, Movies and Series checks cover AS-A01–04, AS-B01–04 and AS-C01–04. AS-X01–15 retain the named tests in the historical table. The extension adds mounted input, access, privacy, same-episode return, failed images and performance evidence to X02, X04, X07 and X09–15. X15 includes the inactive capability in tests. The current default composition is enabled, so the three environment invocations produce identical assets.

### Results on the reviewed code

- 892/892 Node tests passed with no skips before and after integration, up from 830 on the verified Part 18 baseline. The three isolated builds and JavaScript syntax, asset and HTML reference checks passed. All generated files matched across build invocations and integration. The existing dist and package were left intact.
- Headless Chrome 148.0.7778.97 on the workstation at 1920 × 1080. English and Arabic at 100%, 115% and 130%, with standard and wider safe areas, high contrast and long mixed text. At 130% both languages include five series actions with Family controls. Tests cover D-pad, OK, Back, pointer, wheel, an inserted episode before return, a missing season list and failed images. Six further Arabic screenshots use local artwork. No intercepted external requests or page or console errors.
- A 96-episode season previously mounted all 96 buttons. The new windows mount only a subset. A separate mounted test returns by episode ID after reordering a 1,201-episode season. The three layouts each completed 20 mount and destroy cycles. Each destroy left zero app nodes and no added active document listeners. The process deltas below follow garbage collection. Heap deltas are diagnostic.
- Details timings use three trials per layout in English at 100% and Arabic at 130%. Input and movement measure a trusted key event to the first frame showing a DOM change. The other screens use a separate two-frame harness and include five trials per layout. Local thresholds are 250 ms for input and 500 ms for movement and search. Mount timings describe local fixtures. No end-to-end device startup or network speed is implied.

| Synthetic measure | Samples | Median ms | Worst ms | Misses |
| --- | ---: | ---: | ---: | ---: |
| sidebar Details mount | 6 | 14.2 | 15.1 | — |
| sidebar Details input | 12 | 7.4 | 9.2 | 0 |
| sidebar Details scroll | 120 | 6.5 | 9.3 | 0 |
| cinematic Details mount | 6 | 14.6 | 17.7 | — |
| cinematic Details input | 12 | 6.7 | 8.6 | 0 |
| cinematic Details scroll | 120 | 6.6 | 9.3 | 0 |
| quick-browse Details mount | 6 | 13.5 | 14.9 | — |
| quick-browse Details input | 12 | 6.7 | 8.2 | 0 |
| quick-browse Details scroll | 120 | 5.8 | 8.6 | 0 |

| Series | Episode buttons on entry | Mounted nodes | Nodes after destroy | Process nodes change | Listeners change | JS heap change, bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| sidebar | 4–6 | 107 | 0 | 0 | 0 | 7064 |
| cinematic | 3–5 | 91 | 0 | 0 | 0 | 2372 |
| quick-browse | 9–20 | 171 | 0 | 0 | 0 | -476 |

| Existing screens | Samples | Median ms | Worst ms | Misses |
| --- | ---: | ---: | ---: | ---: |
| Settings cold | 1 | 18 | 18 | — |
| Settings warm | 10 | 15.0 | 16 | — |
| input | 60 | 16.0 | 24 | 0 |
| scrolling | 45 | 18 | 23 | 0 |
| search | 45 | 223 | 227 | 0 |
| mounts | 60 | 16.0 | 20 | — |

The other screens completed a separate 20 teardown cycles with zero residual app nodes or video elements. Browser process counts held at 471 nodes and 72 listeners from cycle 1 to 20. The JS heap increased by 15,056 bytes.

### Review, evidence and rollback

The independent reviewer approved the combined SHA above. The author fixed stale denials and disposal of already admitted art, counted actual virtualized buttons, removed an empty story for whitespace-only text and kept short Arabic labels intact. The Cinematic overlay now covers the full summary width. A pure white background at the edge of the text measured 5.25 to 1 in normal mode and 8.72 to 1 in high contrast in both directions, up from a minimum of 1.88 to 1. This is one targeted contrast measurement.

The [handoff](parts/part-24-details-report.md) identifies the local evidence and reproduction steps. No new setting or migration is needed. To remove this extension, revert the three style imports and styled Details route together before removing the presentation helpers. Keep the access fixes, stored settings and Family protections. Returning to Sidebar in Settings selects the new Sidebar presentation.

Real provider artwork requires compatible fetch and CORS behavior. Failed images use local fallbacks. Physical remote, Magic Remote, native Back, suspend and resume, memory limits, real video, PIN flows on hardware and decoder timing are **UNVERIFIED**. The [device plan](../lg-tv-ui-test-plan.md) requires separate authorization. No release, remote push, main change or TV deployment was performed.

## Historical record · 27 December 2026

27 December 2026 · Local code PASS · Release BLOCKED pending device and transport evidence

The [approved implementation](progress.md) is `ffaadb99ca582a38043f72f7ceffaa631dd1fe93` on codex/app-style-integration. Baseline `293c71dd9cb39cda8bec9197c3a3301520c7856b`. The documentation commit that contains this report is the final candidate if it passes exact review and combined checks. Resolve its SHA and verify the outcome using [progress](progress.md). Every case below refers to that code tree. No publication, package installation, provider account access or test on physical hardware occurred.

## What changed

In the existing scoped Settings build (`VITE_SETTINGS_MODULE=1`), choose **Settings → Appearance → App Style**. The Arabic path is **الإعدادات ← المظهر ← تصميم التطبيق**. Step through the local sample with the arrows. OK saves and Back discards. The next eligible screen mount uses the saved choice. The default is Sidebar on new and existing readable profiles without a choice. The optional playlist build keeps its restrictions. With Settings disabled, existing screens continue to mount as before.

One account preference coordinates Home, Live, Movies and Series. It is independent of color and accessibility controls. One controller owns the mounted screen. Settings, Details, playback and History keep their existing contracts. Previewing never requests provider data. The shipped page layouts read existing authorized sources. The QA channels and artwork live outside the application.

## Local acceptance record

12/12 layouts and 15/15 cross-cutting cases have passing local evidence for the observations below. A local pass is limited to the listed checks. No physical sign-off is implied. **A** is AUTOMATED Node or archive verification, **S** is SIMULATED service, storage, DOM, time or session behavior, and **B** is BROWSER Chromium on the workstation. Test names resolve to `tests/<name>.test.js`. For each screen, the browser matrix verified an in-frame focus target on entry and following interaction. Follow-up actions such as Details and PIN are covered separately by the indicated suites.

| ID | Mounted consumer and verified behavior | Local result and evidence |
| --- | --- | --- |
| AS-A01 | HomePage rail, eligible resume, favourites, visits, episode actions, Settings and sign-out | PASS A/S/B HomeStyles, HomePage, home-sidebar |
| AS-A02 | LiveTVPage categories and channel list, searches, preview panel, playback controls | PASS A/S/B LiveStyles, LiveTVRecovery, live-sidebar, video |
| AS-A03 | MoviesPage via CataloguePage, rail, local sort, search, virtual grid and Details target | PASS A/S/B AppStyleCatalogue, Catalogue, movies-sidebar |
| AS-A04 | SeriesPage, category and series IDs, badges, existing Details and seasons route | PASS A/S/B AppStyleCatalogue, MediaDetails, series-sidebar |
| AS-B01 | HomePage featured item or fallback, resume policy, tabs and top navigation | PASS A/S/B HomeStyles, StyleViews, home-cinematic |
| AS-B02 | LiveTVPage compact list, admitted category arrows, large preview, fullscreen return | PASS A/S/B LiveStyles, live-cinematic, video |
| AS-B03 | MoviesPage selected metadata, protected art, bounded strip, Details and hero anchor | PASS A/S/B AppStyleCatalogue, StyleViews, movies-cinematic |
| AS-B04 | SeriesPage selected title strip, verified badges, Series Details route | PASS A/S/B AppStyleCatalogue, MediaDetails, series-cinematic |
| AS-C01 | HomePage direct cards, recent and favourite items, async episodes and footer | PASS A/S/B HomeStyles, HomePage, home-quick-browse |
| AS-C02 | LiveTimeline and LiveGuide, visible time blocks, cursor, missing rows and compact fallback | PASS A/S/B GuideWindow, LiveTimeline, LiveStyles, live-quick-browse, router |
| AS-C03 | MoviesPage horizontal categories, dense bounded cards and filtered empty state | PASS A/S/B AppStyleCatalogue, Catalogue, movies-quick-browse |
| AS-C04 | SeriesPage horizontal categories, grid, retained selection and episode entry route | PASS A/S/B AppStyleCatalogue, MediaDetails, series-quick-browse |
| AS-X01 | SettingsPage inline sample, RTL and LTR arrows, pointer, Back, OK, background disposal | PASS A/S/B SettingsPage and picker captures |
| AS-X02 | App composition across all six directed changes, focus on return | PASS A/S/B AppStyleRoutes and router |
| AS-X03 | SettingsBridge restart, App startup, direct entry and recovery paths | PASS A/S/B AppStylePreferences, Startup, LiveEntryPoints, PlaybackRecovery and mounted pages. Device cold launch unverified |
| AS-X04 | SettingsBridge and App defaults for absent, invalid, unavailable, unreadable and future records | PASS A/S AppStylePreferences, AppStyleRoutes |
| AS-X05 | SettingPicker and writer guard quota, retry, stale generation, conflict and repeat OK | PASS A/S SettingsPage, AppStylePreferences |
| AS-X06 | SettingsBridge field, section and complete reset, deferred activation | PASS A/S AppStylePreferences, SettingsPage |
| AS-X07 | Appearance adapter, LayoutMetrics and focused controls. Palette, contrast, size, motion, spacing and safe area | PASS A/S/B Appearance, LayoutMetrics, StyleViews, matrix variants. No exhaustive combination sweep |
| AS-X08 | Account scope and SettingsBridge isolate owner and source, retain existing copy and retention rules | PASS A/S AccountIsolation, AccountRetention, AppearanceLibrary, AppStylePreferences |
| AS-X09 | FamilyCatalogue, CategorySidebar and guide admission, PIN, lock expiry, visibility and denial ordering | PASS A/S/B ContentAccess, LiveStyles, GuideWindow, router background return |
| AS-X10 | HomePage and CataloguePage apply progress, privacy, history, favourite and episode eligibility | PASS A/S HomeStyles, HomePage, ViewingPrivacy, EpisodePreferences, AppStyleCatalogue |
| AS-X11 | VideoPlayer identity, paused position, source, fullscreen round trip and recovery callbacks | PASS A/S/B VideoPlayer, LiveTVRecovery, PlaybackRecovery and video. Physical decoder unverified |
| AS-X12 | Home, Live and catalogue restore a semantic selection after filtering, reordering, removal or layout change | PASS A/S/B HomeStyles, LiveTimeline, AppStyleCatalogue, AppStyleRoutes, router |
| AS-X13 | Delayed or missing artwork, metadata and guide, stale results, denied access and timed fallback | PASS A/S/B ImageCache, StyleViews, GuideWindow, LiveStyles, partial guide fixture |
| AS-X14 | Page mounts, long lists, keyboard timings, local filtering and 20 teardown cycles | PASS A/S/B AppStyleCatalogue and measurements below. TV timing unverified |
| AS-X15 | Legacy, scoped and combined packaging paths | PASS A, three archives and AppStyleRoutes |

## Checks and performance

macOS 26.3.1 arm64, Node 20.12.2, npm 10.5.0, Vite 6.4.1. `node --test tests/*.test.js` passed 764 of 764, up from 699, with zero failures, cancellations, skips or todos. Each `npm run build` used a fresh Git archive and the local dependency tree. The build cleans its output, so never target a retained dist directory. Checked `node --check dist/app.js`, relative JS and CSS references, nonempty appinfo, index, JS, CSS, both icons and splash background.

| VITE_SETTINGS_MODULE / VITE_SETTINGS_PLAYLISTS | JS bytes | CSS bytes | Result |
| --- | ---: | ---: | --- |
| 0 / 0 | 677247 | 114183 | PASS |
| 1 / 0 | 677247 | 114183 | PASS |
| 1 / 1 | 677247 | 114183 | PASS |

Baseline 638844 JS and 86774 CSS. The increase of 38403 JS bytes and 27409 CSS bytes applies to the default bundle too. Include this cost in TV startup and memory checks. There are no new runtime dependencies or storage migrations.

Local evidence is retained at `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/qa/ffaadb99/`. See README.md, index.html, matrix/results.json, router.log, video.log, baseline/baseline.json, tests-summary.txt and the build size and hash files. The 26 PNGs are half-resolution captures at a 1920 × 1080 viewport. Browser HeadlessChrome/148.0.7778.97 used Vite modules with loopback-only test requests. The fixture generated 1,800 synthetic channel IDs, local drawings, fake programme times and partial schedules. The matrix injects style into actual page controllers. The router separately exercises createApp with synthetic identity, all six Settings changes, pointer entry to Movies, Back and verified no-PIN guide return. The player test loads a locally generated silent WebM into the existing native video element. Six style and language combinations retained one element, its URL, paused state, time position and panel geometry across fullscreen and a direct History callback.

Each layout ran three comparable English 100% trials, one Arabic 130% RTL and one English 115% trial. Larger samples used high contrast and wider safe area. Motion was reduced. Milliseconds below are median / worst of the three matched English trials. Mount includes teardown of the previous controller and two animation frames. Input is the first key to two animation frames. Scrolling reports the largest such interval per nine-key sequence. Search measures the input event to an empty rendered list plus frame settlement. These are browser timing proxies and include host scheduling.

| Layout | Mount | Input | Scroll | Search |
| --- | ---: | ---: | ---: | ---: |
| home-sidebar | 17 / 17 | 22 / 22 | — | — |
| home-cinematic | 16 / 18 | 22 / 22 | — | — |
| home-quick-browse | 16 / 16 | 22 / 22 | — | — |
| live-sidebar | 17 / 23 | 21 / 24 | 18 / 18 | 225 / 226 |
| live-cinematic | 16 / 17 | 24 / 24 | 17 / 17 | 224 / 225 |
| live-quick-browse | 17 / 18 | 13 / 14 | 17 / 18 | 224 / 224 |
| movies-sidebar | 18 / 20 | 10 / 12 | 16 / 17 | 223 / 224 |
| movies-cinematic | 16 / 17 | 14 / 14 | 17 / 18 | 224 / 224 |
| movies-quick-browse | 17 / 20 | 13 / 18 | 18 / 20 | 223 / 224 |
| series-sidebar | 19 / 26 | 12 / 13 | 20 / 20 | 223 / 223 |
| series-cinematic | 16 / 16 | 10 / 12 | 21 / 21 | 224 / 224 |
| series-quick-browse | 17 / 20 | 12 / 18 | 17 / 20 | 223 / 224 |

Across all sizes, mount 17 / 26 ms (60), input 15 / 24 ms (60), scrolling 17 / 21 ms (45 sequences), search 224 / 226 ms (45). Zero observed misses against the 250 ms input, under 500 ms scroll and 500 ms search thresholds on this machine. Settings first mount 30 ms, ten warm mounts 16 / 16 ms. Baseline first mount 20 ms and warm 16 / 16 ms. The single first mount increased 10 ms. Baseline page mount medians over the three different sizes were Home 14, Live 14, Movies 5 and Series 5 ms. Comparing the same three sizes in Sidebar gives Home 13, Live 18, Movies 18 and Series 17 ms. These small sample comparisons do not establish device startup performance.

All 20 teardown checks left zero descendants and videos in the app root. After a 650 ms settle and forced collection, browser-wide nodes stayed at 457 and JS listeners at 72 from cycle 1 to 20. Used heap moved from 8,710,676 to 8,731,716 bytes (+21,040). A longer device soak is still required. At most 30 list cards were observed in the browser samples. The synthetic strip test addresses a separate 10,000-title list.

## Independent review and remaining limits

- High impact. [Live](parts/part-07-live.md), [Guide](parts/part-08-guide.md) and [combined corrections](parts/part-10-integration.md) address preview overflow, protected labels after expiry, PIN admission, preview continuity, optional refresh failure and delayed provider denial. Regression tests cover early 503 followed by 403 with zero fallback reads. All 75 focused Live and Guide checks passed.
- Focus and rendering. [Home](parts/part-05-home.md), [catalogue](parts/part-06-catalogue.md) and [timeline](parts/part-09-timeline.md) document corrected pointer anchors, delayed episode return, start-over labels, large-text clipping, partially visible rows and overlapping times. All corrections went through independent review. Reviewer live_review approved the exact code candidate above.
- Timeline requires Quick Browse, Channel mode and fresh eligible source membership. A two-hour display uses up to eight visible rows, eight short listings per row and two concurrent short requests. Focus never tunes. Full guide remains explicit. Locks use the authorized selected-only path. Playlist and unsupported modes keep compact browsing. A permitted ordinary list can survive a failed optional refresh while the viewport stays disabled.
- Art depends on approved backdrop or cover data. Missing or failed images can show a local gradient. Details may retain its placeholder when Family is off. Series badges use eligible added times and visible history. Episode choices remain on existing feeds and Details routes. Focus does not trigger a per-title detail fetch.
- PHYSICAL_DEVICE UNVERIFIED. No LG remote, Magic Remote pointer, physical wheel, webOS keyboard, platform Back stack, suspend and resume, decoder, real EPG, provider timing, playback continuity over network changes or physical memory limits were validated. Follow the [TV plan](../lg-tv-ui-test-plan.md) under separate authorization. Repeat startup, timings, controls, authentication boundaries, guide and playback on approved equipment and content before release. No deployment was performed.

## Rollback

Withhold `appStyleCapability` from the compatible scoped composition to stop exposing styled mounts. Retain the preference descriptor, account records, Family locks and retention. For a user-level return select Sidebar. Keep registration disabled for an incomplete consumer set. No storage clearing, schema downgrade or History migration is needed.
