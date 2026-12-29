# Part 30 · Login visual presentation

## Status and ownership

IMPLEMENTED on `codex/app-style-part-30-login-visual`, based on `5e868c7c739a4ed615d6bee2c6e35bcedaf73112`. Author `login`, using the approved implementation assignment. Usage and cost are unknown. Independent reviewer and candidate commit are pending. The owner approved the Login proposals and the isolated parallel implementation batch. The Orchestrator owns candidate staging, local commit, build and browser checks, review coordination and integration.

## Scope and dependencies

AS-P06 covers public Login. The [template](../../../src/pages/login/login.html) draws the landscape as static inline geometry and mirrors the composition with document direction. The [styles](../../../src/pages/login/login.css) give the four existing fields persistent labels, independently visible invalid and focus states, a full-width SSL switch, a Connect or progress label, and status text. The native keyboard gets the lower screen during editing. Core public localization still comes from the existing template translation keys. The new heading, switch state and progress labels are local bilingual presentation text. Field-specific validation sits beside its label on the TV layout and moves below the input on narrow screens. This keeps the full form visible on an empty submit at TV scale. The remote focus indicator and the browser keyboard focus indicator are both available.

The [controller](../../../src/pages/login/login.js) paints the editing layout when the existing read-only state changes, keeps remote focus visible with instant scrolling, and exposes validation and busy state to assistive technology. The existing form and focus IDs, focus order and input types continue to drive submission and keyboard behavior. Public appearance and locale still initialize at the App entry point. Authentication, credential preparation, cleanup, erase, retry and identity transition remain governed by their existing routes and Settings contracts. See [06c](../../settings-module/parts/part-06c-legacy-login.md) and [11b](../../settings-module/parts/part-11b-account-ui.md).

## Evidence and limits

**AUTOMATED and SIMULATED · Node v20.12.2.** The three dedicated regressions were red against the baseline. They reproduced the missing presentation template, smooth focus scrolling and lack of exposed invalid state. The candidate passed 127 focused tests and 915 full tests with zero failures, cancellations or skips. Existing suites cover the account cleanup, storage and authentication boundaries. The dedicated suite uses the existing DOM fixture, synthetic inputs and a controlled API boundary for validation, loading and retry.

```sh
node --test tests/LoginPresentation.test.js tests/Startup.test.js tests/AccountRetention.test.js tests/SettingsAccountFlow.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**BROWSER · preliminary, synthetic · 1920 × 1080.** The Orchestrator reproduced lower form clipping after empty submit with all four errors stacked. After the label-row correction, English and Arabic validation checks passed. The Connect button ends at y=923. When editing each of the four fields, the active input occupies y=296–370, above the simulated keyboard reserve.

**UNVERIFIED.** Exact-candidate browser verification across mixed text, text scales, both safe areas and motion remains with the Orchestrator. Actual LG keyboard occlusion and event timing require physical-device testing. Exercise both directions, Back restoration, the first invalid field, connecting, failure/retry, successful verified transition and storage or erase statuses with synthetic data. Confirm the active field and its label sit above the keyboard reserve. A browser overlay can simulate occlusion but cannot validate the native keyboard. Review and builds remain pending.

## Rollback

Withhold the Part 30 candidate before integration or revert the isolated Part 30 change after integration. No data migration or persistent presentation record is needed for rollback.

## Review correction

CHANGES_REQUESTED on `b034e606220efdc15f01d180cf4247221af8e34f`. A pending login still accepted clicks on fields and the SSL switch. Opening a field then hid the connecting state and could also hide the subsequent failure. Native Tab focus could diverge from the remote highlight.

Submit closes editing before validation. During a pending attempt the four fields and SSL switch are disabled, their click handlers reject activation, and Connect retains the remote highlight. The fields become available again after failure. The SSL switch is a native button in the Tab order. Tab and Shift+Tab restore the complete form before the browser advances from the current input. Native focus synchronizes the existing remote index, and remote navigation releases native focus from the previous control. Authentication and retry still run through the existing form and attempt guard.

**AUTOMATED and SIMULATED · Node v20.12.2.** Three regressions failed against the reviewed commit. They reproduced edit mode surviving submit, pointer editing during a pending attempt, and Tab focus leaving the remote highlight on a different field. The correction passes 129 focused tests and 917 full tests with zero failures, cancellations or skips. Exact-candidate browser, build and review gates remain with the Orchestrator.

### Verified success presentation

Follow-up on `1f426822672e855098bb9f40dffe91daab1b0603`. During the one-second verified transition, the button and status now share the existing localized success message. The spinner and busy indication end when verification succeeds. The controls remain unavailable until the guarded transition. The session identity checks, delay and duplicate suppression remain in effect.

**AUTOMATED and SIMULATED · Node v20.12.2.** The regression failed on the reviewed commit because the button still showed connecting after success. The correction passes 130 focused and 918 full tests, with zero failures, cancellations or skips. The new case checks Arabic success feedback and observes one downstream transition after repeated submit, click and remote OK attempts during the delay. Exact-candidate browser, build and review remain with the Orchestrator.
