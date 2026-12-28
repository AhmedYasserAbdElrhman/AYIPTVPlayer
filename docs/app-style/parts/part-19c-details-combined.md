# Part 19c · Shared Details controller

The isolated composition branch starts at d06ae6f. The orchestrator combined independently reviewed episode window 28ab6b1 and artwork 71d7c8c with two local merge commits. This part connects those modules to the existing controller, template and base CSS. The original constructor still works without a style. Settings, route wiring and the three style sheets follow separately.

The view guard checks the captured account, mount, membership receipt and family admission. The controller tears down artwork and virtual rows before clearing its template. Player still owns seek, prompt and playback policy. Back restoration resolves the episode ID against the current array, and sends the original array and logical index to Player. A placeholder and the original listing remain useful on image or metadata errors. The progress indicator is a private, noninteractive hint. Existing action order, notifications, lock and favourite services are retained.

Six mounted tests first failed on the previous controller, then passed for all styles, including a reordered 1,201-episode season, held OK and the movie progress hint. The full Node suite passed 873 checks before commit. The tests use synthetic data. Browser verification is due after composition, and device checks remain outstanding.

Revert the route and style consumers with this controller before rolling back the helpers. There are no additional dependencies or persisted settings.

Review correction at f75423d addressed an already mounted title losing access. A completed catalogue that excludes or moves the requested series signals denial from TitleMembership.observeSeries to the matching current Details controller via App. Its onAccessDenied hook tears down the view and shows the existing protected status. A transfer failure invalidates reuse without signalling a definitive denial. The mounted regression failed first with zero calls to artwork disposal. The large-season assertions now count actual mounted episode buttons after buffer work.

The denial signal carries the matching mount receipt. A same-controller foreground remount cannot be cleared by the earlier admission after a category change. The regression reproduced this stale receipt at 4627d4c before the identity check.
