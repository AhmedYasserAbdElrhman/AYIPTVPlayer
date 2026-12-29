# Acceptance inventory

The eighteen layouts below use English LTR and Arabic RTL and actual provider capabilities. Scope includes controls even when a reference omits them.

| ID | Required observable behavior |
| --- | --- |
| AS-A01 | Persistent Home rail, eligible resume, favourite, recent, episodes, Settings and logout |
| AS-A02 | Categories, channels, two searches, preview and playback controls |
| AS-A03 | Movies category rail, search, sorting, bounded grid and Details return |
| AS-A04 | Series rail and grid, verified badges, seasons and return |
| AS-A05 | Movie poster, readable synopsis, eligible progress, Play and library actions |
| AS-A06 | Series poster, vertical season rail, virtual episode list and return by ID |
| AS-B01 | Featured backdrop or fallback, resume, content tabs and top navigation |
| AS-B02 | Larger video, compact channels, category arrows and fullscreen round trip |
| AS-B03 | Selected movie metadata and artwork, virtual strip and correct Details |
| AS-B04 | Selected series information, strip, badges and episodes |
| AS-B05 | Movie backdrop, decoded cover or gradient fallback, metadata and actions |
| AS-B06 | Series backdrop, horizontal seasons and bounded strip with optional stills |
| AS-C01 | Direct section cards, recent and favourite rows, episodes and footer |
| AS-C02 | Channel preview, program windows, time navigation and usable no-guide state |
| AS-C03 | Horizontal categories, dense Movies grid and stable search |
| AS-C04 | Horizontal categories, dense Series grid and correct episode entry |
| AS-C05 | Compact movie summary, progress and separate scrollable story when available |
| AS-C06 | Compact series summary, horizontal seasons and bounded multi-column episodes |
| AS-X01 | Local preview, mirrored arrows, pointer, OK, Back, hide |
| AS-X02 | All six directed style transitions |
| AS-X03 | Cold and warm entry, direct start, recovery |
| AS-X04 | Missing, invalid, unsupported, corrupt and future settings |
| AS-X05 | Quota, failed save, stale generation, revision conflict, repeat OK |
| AS-X06 | Field, section and complete reset |
| AS-X07 | Independent palette, contrast, focus, motion, text, density, safe area |
| AS-X08 | Accounts, sources, retention, copy isolation |
| AS-X09 | PIN, locks, expiry, background, protected metadata |
| AS-X10 | Progress, history, favourites, privacy and episodes |
| AS-X11 | Same player, source, pause state, position, fullscreen and recovery |
| AS-X12 | Semantic focus after search, reorder, removal and style change |
| AS-X13 | Partial art, metadata, guide, slow or stale results |
| AS-X14 | Startup, long lists, input latency and 20 teardown cycles |
| AS-X15 | Legacy, scoped and combined builds |

Report automated, simulated, browser and physical evidence separately. TV targets are 250 ms or less to visible feedback, 500 ms or less for local search and under 500 ms scrolling gap. Use three comparable trials per variant and cold plus ten warm Settings measurements. Report median, worst, misses and resource growth. Keep physical input and transport evidence separate.

## Independent layouts and visual work · local extension

Retain the preceding 33 cases. Add the following six observable checks. See [local evidence](independent-report.md) for coverage and limits.

| ID | Observable result |
| --- | --- |
| AS-P01 | All 729 explicit profiles resolve. Six pickers represent 18 different screen layouts. Each of the 36 directed transitions preserves the other five choices. |
| AS-P02 | Mixed navigation, reverse peer trips where offered, direct start and restart retain the intended destination. Player returns to the same title, episode and list anchor. Admitted routes add no provider work for presentation. |
| AS-P03 | An explicit Sidebar survives legacy Cinematic and reload. Reset Home alone restores Cinematic with the other five intact. Section and full reset, owner/source isolation, transfer exclusion, disabled capability and compatible rollback preserve their contracts. |
| AS-P04 | Back, hide, identity change, repeated OK, quota, stale revision, unavailable values and damaged records remain safe. Preview adds no storage work. Unrelated pending values stay deferred. |
| AS-P05 | Both Player entries and Live preserve media ownership and History. Check overlay focus, loading, retry, terminal errors, panels, same source and fit precedence. |
| AS-P06 | Public Login preserves field entry, SSL, Back, pointer, validation, loading, failure, verified success, stale completion, storage and erase states. |
