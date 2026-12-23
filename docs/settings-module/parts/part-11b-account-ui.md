# Part 11b — Account Settings

## Status and provenance

Author candidate, 23 December 2026. Branch `codex/settings-part-11b-account-ui`, approved integration baseline `e7ab8cc76a18de1dcc0c8b3f97348e497ece374e` with 327 tests. The direct dependencies are [11a retention](part-11a-retention.md) at `dd75a98`, [02 navigation](part-02-navigation.md) at `d15cd70`, and [03a appearance](part-03a-appearance.md) at `08d93be`. [Account cases and retention policy](../../superpowers/plans/2026-12-21-player-settings.md#7-account-lifecycle-and-appearance-ownership)

Routing — `account_ui_author` gpt-6.2-sol medium, `account_ui_review` gpt-6.2-sol high, usage unavailable, no escalation.

## Scope and outcomes

- **U02.** Home and Settings use the same bilingual warning, local deadline and App sign-out command. Cancel is initially focused. Confirmation after a displayed deadline change updates the review and returns focus to Cancel. The retention writer checks the displayed minute again before recording intent, then stores the exact clock-based expiry. Failure before intent leaves the owner active. An interrupted cleanup after durable intent leads to neutral Login and bilingual recovery feedback.
- **U03–U04.** A new recipient can Browse, defer with Later or dismiss the offer on entering Settings. The manual Saved appearances row stays available independently. Samples are numbered and fictional. Preview affects only the sample and ends on Back, hide, source expiry or an unsuccessful copy. Copy uses the allowlisted appearance values and a separate confirmation. Undo is available while the same recipient and copy revision are current.
- **U05.** Reset an individual field, the current section or all eligible preferences. Confirm after reviewing the count, saved values and defaults. When only one scope succeeds, the dialog reports the partial result and actual number reset. Successful writes update the corresponding rows. Reset preserves sign-in, subscriptions, content, PIN, offer dismissal and other owners’ deadlines. T11c owns U06 and H01–H05.

## Implementation and contracts

[AccountControls](../../../src/pages/settings/AccountControls.js) adds the Account and Appearance actions through the [Settings page](../../../src/pages/settings/SettingsPage.js). It reuses [SettingPicker](../../../src/components/SettingPicker/SettingPicker.js) with direct action choices, separate preview and copy confirmation, cancel focus, and redacted status. [AccountText](../../../src/pages/settings/AccountText.js) supplies both languages and the shared deadline review. [Home](../../../src/pages/home/home.js), [Login](../../../src/pages/login/AuthErrorMapper.js) and [App](../../../src/main.js) use the same copy or action where applicable. The App's existing teardown owns neutral routing and removal of old playback and navigation state.

[The verified Settings bridge](../../../src/integrations/settings/SettingsBridge.js) checks recipient eligibility, describes reset targets and persists the hidden offer choice inside the existing account preference record. Browse acknowledges the offer, Later leaves it pending and dismissal leaves manual access available. A verified retention claim marks a returning activation, including subsequent saved-session restores. Generation numbers are shared across activations and are unsuitable as a first-visit indicator. [XtreamAuth](../../../src/api/XtreamAuth.js) carries a boolean offer suppression marker in the active binding for verified returns and proven legacy restoration. The marker has no donor reference and follows the existing active-credential lifecycle. Existing bindings without the marker are accepted.

[The appearance library](../../../src/settings/application/AppearanceLibrary.js) supplies anonymous handles and applies guarded copies to the recipient record. The [appearance adapter](../../../src/integrations/settings/AppearanceAdapter.js) paints the fictional sample with its own tokens. Preview closure clears the sample and disables Copy. Undo validates the recipient revision and uses the previous validated snapshot. [Preferences](../../../src/settings/application/Preferences.js) serializes reset writes within the same core and checks the reviewed revision for each scope. [Account retention](../../../src/settings/application/AccountRetention.js) accepts the optional reviewed deadline minute on explicit logout.

## Side effects and integration

Enable the combined scoped flow with `VITE_SETTINGS_MODULE=1` in an isolated synthetic profile. The default package keeps the unscoped confirmation and legacy targeted cleanup. A scoped build uses the existing account and appearance record versions and the existing retention journal. Old compatible builds can read the records. Because older catalogues do not recognize the offer choice, writing preferences with one can discard that choice. Use the [retention repair-forward procedure](part-11a-retention.md#side-effects-and-integration) for activated scoped storage. No dependency or provider-request change is required.

## Verification and review

**Automated · Node v20.12.2.** The red run failed on the absent Account action rows and guarded deadline write. The integrated red run exposed B's missing first offer after A signed out. The corrected candidate passes 97/97 focused and 331/331 full checks, with zero skips, cancellations or failures. The source diff passes the whitespace check.

```sh
node --test tests/SettingsAccountFlow.test.js tests/AccountRetention.test.js tests/AppearanceLibrary.test.js tests/Preferences.test.js tests/Appearance.test.js tests/SettingsArchitecture.test.js tests/SettingsPage.test.js tests/HomePage.test.js tests/Startup.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**Simulated.** The integrated flow uses synthetic verified authentication and storage, Home route events, the Settings DOM and PlayerPage with a stubbed media boundary. It exercises normal viewing policy before Settings sign-out, a changed review date, denied retention writes, B's Arabic Later and dismissal actions, anonymous preview, denied copy storage and retry, row update and Undo, partial all-reset and A's verified return to its original appearance and playback preference. Separate coverage verifies exact expiry during a visible preview, field and section resets, retained owner isolation and no reset of the dismissal preference.

**Pending.** Independent review, isolated default and opt-in builds, actual browser layout and motion, HLS and native TS on LG, remote and pointer timing, and actual device storage behavior. No provider network, TV or real account was used.

## Next agent

The last verified author checkpoint is green focused and full suites plus source whitespace verification. The candidate revision is reported separately after commit. First, independently review the exact candidate against the approved integration parent and run both isolated build modes. Exercise sign-out from Home and Settings, Later and popstate, preview expiry while foregrounded, an Arabic 130% reset summary and neutral Login after a denied cleanup. Then route the reviewed candidate to integration. T11c follows its separate review and dependency gates.

### Independent review correction checkpoint

Independent review of `e9bd6499bc670c4761c0fb0317ddc36ff26a2c0b` passed 331/331 tests and both isolated build modes, with changes requested. The author worktree has unstaged regressions in `HomePage.test.js`, `SettingsPage.test.js` and `SettingsAccountFlow.test.js`. The red run confirmed gaps for managed Home sign-out Back and pointer focus, D-pad scrolling of a long reset review, and expired preview focus.

The remaining work is the shared managed Home confirmation, scrollable bilingual reset summary, isolated sample weight, valid choice focus and effect retry feedback, and testing the real App lifecycle with a recipient-owned copy retained through the original owner’s return. The next exact action is to wire Home and Settings through the managed picker using the shared sign-out review, then rerun the focused regression tests.

### Correction ready for re-review

| Finding | Correction and evidence |
| --- | --- |
| Home confirmation used an unmanaged History path. Pointer cancellation left remote navigation on the previous tile. | Home and Settings now use one managed picker and the same review and App sign-out command. The Home regression verifies both native key/pop orders, pointer Cancel, and subsequent remote OK from the restored Sign out row. |
| At 130% text, the long reset summary could overflow without a D-pad path. Arabic summaries could show raw System and Light values. | The summary is a bounded scroll region reachable with Up from Cancel. D-pad scroll reaches both ends and returns to Cancel and Reset. System and Light have Arabic labels. The remote regression uses an overfull summary. |
| Samples could inherit the recipient’s stronger weight. An expired choice or disabled Copy could retain focus. A saved copy or undo with an apply failure could show success. | Detached samples establish their own default font weights. Expiry removes the failed choice and disabled Copy from navigation and restores focus to another candidate or Cancel. Copy and undo publish effect failure and use the existing retry action. Tests verify that retry updates effective appearance without changing the saved revision. |
| The first flow test substituted route and sign-out callbacks, and replaced B’s copied appearance through a direct write. | The regression runs real App initialization, Login submissions, Home navigation, PlayerPage policy, Settings and Home sign-out, and neutral Login with cleared inputs and theme. B keeps the completed copy, A returns and changes only A’s own accent, and verified B return restores the same copy. The test loader substitutes Vite assets and the video load boundary. |

The last verified checkpoint is Node v20.12.2 with 99/99 focused and 333/333 full tests, zero skips or cancellations, and a clean whitespace check. The correction uses the same focused and full commands above. The initial candidate's build results apply to `e9bd649`. The next exact action is independent re-review and both isolated builds of the reported correction SHA, followed by physical remote, browser layout and device storage checks when available.

### Final review follow-up

Independent review of `0b4b2006298bdb8a6edc92e4264a6300fbd1b8a8` identified two remaining details. The field selector and confirmation now show the localized Font family label in English and Arabic. A successful re-preview now clears stale expiry or copy errors. Timed previews still show their timer instructions. The new tests reproduced both findings before the fix and verify both reset labels and re-preview after either error.

The verified checkpoint is 101/101 focused and 335/335 full tests on Node v20.12.2, with zero failures, skips or cancellations. The next exact action is independent re-review and both isolated builds on the follow-up SHA reported separately.
