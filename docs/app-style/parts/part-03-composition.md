# 03 · Page composition and History

UNDER_REVIEW · 27 December 2026. Author Orchestrator, independent reviewer review, branch codex/app-style-part-03-composition, worktree /Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/03-composition, base dd1dbff15809e1f0cb8e40784bb767543be5dbaf. Depends on [01](part-01-preference.md). Parallel to 02, no shared files.

## Consumer handoff

src/main.js activates only pending appearance.appStyle through the scoped bridge and reads effective at each eligible entry. Capability must be registered in part 10. A disabled capability keeps existing layouts. If a registered appearance scope is unreadable, use Sidebar. HomePage receives the appStyle option, MoviesPage and SeriesPage receive the fourth argument, LiveTVPage the final argument. Controllers have this._appStyle equal to sidebar, cinematic, quick-browse or undefined for existing behavior. Preserve the undefined path.

Cinematic header actions dispatch EVENTS.HOME_NAVIGATE with detail.target from PAGES. From secondary sections, peer navigation replaces the current history entry using src/utils/WebOSBackHandler.js. Home requests Back. Settings preserves getState and returns to the invoking page. Hide the Full Settings shortcut on playlist Live and on Live while isPreviewActive() is true, including pending tunes. Keep normal player Quick Settings during playback. No additional player load or media preference activation. Foreground and playlist reset remain on existing paths.

## Checks and recovery

AUTOMATED AS-X02, X03, X11, X12 routing layer. Both new tests in tests/AppStyleRoutes.test.js failed first on missing layout and extra History entry. Focused route, BrowsePreferences and SettingsAccountFlow tests passed 16/16. Full Node suite 705/705, no skips. These use stubbed page mounts. Visual focus, active playback and combined checks remain pending. Roll back by withholding capability, retaining the record. Next 04 shared primitives, then Home/Catalogue/Live. Parent model and measured usage unknown.

Review correction for AS-X04. At 829b9e7 the route used row availability, so unreadable records lost the default. Added a failing composition case for corrupt/future and disabled/legacy records, switched to the explicit appStyleEnabled capability on SettingsBridge and disallowed secondary Settings access from playlists. Focused 15/15 and full 706/706 passed with zero skips. Next reviewer to verify correction.
