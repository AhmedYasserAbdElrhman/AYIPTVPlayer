# Part 04 — Localization

## Status and provenance

Candidate for independent review on 23 December 2026. Branch `codex/settings-part-04-localization` starts from `59b0582ad5fdd8d03f2aab8c658df949e45464f9` (341 checks). Dependencies include [Settings navigation](part-02-navigation.md) through `d15cd70` and [Quick Settings](part-08a-quick-settings.md) through `e7ab8cc`.

Author `locale_author` gpt-6.2-sol medium. Reviewer `locale_review` gpt-6.2-sol high. No model escalation. Usage unavailable.

## Scope and outcomes

- I01 exposes English, Arabic and TV language in scoped Settings. English remains the initial account default. TV language uses the browser's platform language and falls back to English when the language is missing or unsupported. Splash and Login use the neutral platform language in scoped mode. Authenticating and then retiring an owner binds and unbinds that owner's locale with the account reader. A picker retains its original language and direction through confirmation and subsequent Back traversal. Settings restores the invoked row and refreshes its rail and pane afterward.
- I02 uses shared local wall-clock formatting in Home, Live, Movies and Series, with 12-hour as default, 24-hour starting at 00:00, and the selected UI locale's convention. Existing timers are reused. Account timestamps retain time zone display. Player and resume positions remain elapsed. The checked baseline has an EPG data model and service with no mounted guide. T10 can use the same clock formatter for guide rows.
- I03 adds locale-default, Latin, and Arabic-Indic display numerals. The formatter uses Gregorian date semantics in both languages. Counts, expiry, wall clocks, elapsed positions, library metadata, and choice labels use the selected numerals. Credentials, IDs, raw search input, history identity and provider titles are preserved. RTL visual focus mirrors in Home, Live, poster grids, Settings and Details. Playback seek and chronological previous/next retain their left-to-right layout and key progression.

## Implementation and contracts

`src/i18n/{en,ar,translate}.js` holds paired copy used by templates and dynamic views. The template engine keeps raw templates cached and substitutes escaped language tokens on retrieval. Existing bilingual Settings, account, playback and Live policy messages remain in their established catalogs. The new copy covers mounted Home, Live, Movies, Series, Details, Player, Resume, Login and Splash states, including errors and accessible names. Mixed provider text uses auto direction or bidi isolates at display time.

`src/i18n/formatters.js` resolves supported languages, formats clock, date, date/time, counts and elapsed values, and adapts presentation digits. `src/i18n/LocaleAdapter.js` subscribes only to the authenticated reader, retires its subscription on an owner switch, and writes the presentation preferences to the document. `src/main.js` registers these account capabilities only in the existing scoped composition. The catalog writes and validates existing account preference records by stable ID. No new storage schema or migration is required. Locale choices commit through the existing revision check and skip appearance preview.

## Side effects and integration

The legacy package retains English settings and startup. Scoped mode remains behind `VITE_SETTINGS_MODULE=1`. Locale updates use the existing Settings route and Home return context with no new timers, network calls, dependencies or playback requests. The saved account values remain valid if the scoped locale capabilities are removed from composition to roll back the consumer. The neutral screen has no read access to the retired reader.

## Verification and review

**AUTOMATED / SIMULATED · Node v20.12.2.** Focused tests initially reproduced absent clock and numeral choices, untranslated Arabic authentication feedback, and the wrong Home RTL scroll offset. The focused set passed 73/73 and the full suite passed 348/348 against the approved 341/341 baseline, with zero failures, skipped or cancelled cases. Coverage includes English and Arabic dictionaries and bundled templates, accessible labels, missing platform language, 12-hour noon/midnight, 24-hour midnight, numeral combinations, elapsed media, real Settings commit/Back/focus, synthetic owner switching, Home card visibility, and Details long title and season navigation.

```sh
node --test tests/SettingsLocale.test.js tests/HomePage.test.js tests/MediaDetails.test.js tests/SettingsPage.test.js tests/SettingsAccountFlow.test.js tests/Startup.test.js tests/QuickSettings.test.js tests/SettingsArchitecture.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**UNVERIFIED.** Independent review, default and scoped Vite builds, browser layout, physical LG locale exposure and native keys, visual feedback and playback timing. No physical LG generation or live account was exercised. No provider requests were made.

## Next agent

The final author checkpoint is green focused and full automated verification with whitespace and ownership checks. Review the exact candidate SHA and run both isolated builds. Exercise RTL focus and pointer layouts at 1920 × 1080 with mixed provider fields and larger text. For the future guide mount, pass programme timestamps to the shared clock formatter and keep source schedule data intact.

### Independent review correction checkpoint

Review of the initial candidate identified fallback display copy, Arabic count forms, seek accessibility, and a signed RTL scroll offset as correction areas. The clean candidate and baseline are verified. Next step is reproducing the findings with focused tests.

The corrections keep generated names at the display boundary, preserve provider titles verbatim, and keep a validated optional episode number in watch history and replay markers. Older stored title strings may match the former generated text. They remain intact because the old records cannot distinguish a fallback from a real provider title. During recovered playback the existing season read updates the subtitle for the same episode without reloading media. Home formats movie release years and Arabic noun forms in the displayed cards and counts. A wheel anchor now keeps its clipped inline-start distance across a direction change. The seek slider has a localized name and reports its position and elapsed time.

**AUTOMATED / SIMULATED · Node v20.12.2.** Six focused failures reproduced the initial gaps, including a late provider title during cold replay. The correction passes 159/159 focused checks and 355/355 full-suite checks, with zero skips or cancellations. Tests use synthetic provider responses and cover the original English-title collision, a replay of episode 5 at index 0, one video load during recovered title hydration, locale-specific count forms and years, and an 80 px clipped Home card anchor.

```sh
node --test tests/{SettingsLocale,HomePage,PlaybackRecovery,PlayerPage,MediaDetails,VideoPlayer,AccountIsolation,HistoryMigration}.test.js
node --test tests/*.test.js
```

The last checkpoint is green focused and full Node verification. Next action is independent re-review of the correction SHA, both isolated builds, and browser and physical LG checks.

### Episode display number re-review checkpoint

Re-review found inconsistent episode labels when the provider's episode number differs from the catalogue position. The clean correction is verified. Next action is to reproduce the three display paths before changing them.

Home uses the stored episode number in recent series cards. Continue uses the same catalogue number and sort fallback as the episode row. Cold replay updates the subtitle from a matching season response when it supplies a title or number. The existing provider title is retained when the response supplies only a number. The episode ID, saved progress position and decoder load are preserved.

**AUTOMATED / SIMULATED · Node v20.12.2.** All three focused regressions first reproduced episode 1 at index 0 when episode 5 was available. The corrected focused suite passed 112/112 and the full suite passed 358/358 with no failures, skips or cancellations. The cold replay fixture verified one video load. The last checkpoint is green Node verification and whitespace checks. Next action is independent re-review and both isolated package builds.
