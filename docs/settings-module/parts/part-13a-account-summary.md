# Part 13a — Account summary

## Status and provenance

Author candidate. Branch `codex/settings-part-13a-account-summary` at approved integration baseline `ae9b493b57ad58b8634ae0992999ecadf0cf508f` with 335 verified baseline tests. Dependencies are [02 navigation](part-02-navigation.md) at `d15cd70`, [06 account isolation](part-06-account-isolation.md) at `6955309`, and the integrated [11b Account Settings](part-11b-account-ui.md) at the baseline. [U01 and T13](../../superpowers/plans/2026-12-21-player-settings.md#work)

Routing assigns `summary_author` gpt-6.2-sol medium and `summary_review` gpt-6.2-sol high. No model escalation. Usage unavailable.

## Scope and outcomes

U01 adds **Account → Subscription** to authenticated scoped Settings. The read-only dialog shows provider-reported status, expiry, active and maximum connections, declared formats, and the local date and time of the latest account verification. English and Arabic use localized values. Opening the dialog uses the existing History layer and a single Done action. Back restores the row. The data is a snapshot refreshed by successful sign-in or saved-session verification, with no network refresh in Settings. C01–C07 are assigned to 13b.

## Implementation and contracts

- [Diagnostics](../../../src/integrations/settings/Diagnostics.js) projects the allowlisted Xtream user fields before the existing authentication model applies its playback-oriented defaults. The immutable summary uses null for absent or invalid values, preserves valid zero, and distinguishes a missing or malformed declaration from an explicit empty format list. Known status and output tokens are canonicalized. An unrecognized format invalidates the declaration. Local observation time comes from the TV clock at successful response verification. Expiry is the provider's epoch seconds converted to milliseconds. Provider descriptions, credentials, server metadata and account identifiers are excluded.
- [XtreamAuth](../../../src/api/XtreamAuth.js) publishes the snapshot with the eligible verified session and clears it on retirement. `captureAccountSummary()` supplies a synchronous reader only in scoped mode with a published snapshot. Its captured session guard and the authenticated state reject retired, superseded and durably ineligible bindings. The reader carries no credential or owner identifier and publishes no event. [App composition](../../../src/main.js) injects it only with the scoped Settings bridge.
- [SettingsPage](../../../src/pages/settings/SettingsPage.js) passes the injected reader to [AccountControls](../../../src/pages/settings/AccountControls.js). [AccountText](../../../src/pages/settings/AccountText.js) formats the approved vocabulary, numbers and local dates. [SettingPicker](../../../src/components/SettingPicker/SettingPicker.js) evaluates the detail reader after loading the template and reuses the scrollable region and managed Back handling. App account changes destroy the page and its picker. Dialog text is rendered as text content.

## Side effects and integration

In the scoped opt-in build, the new row follows existing Account actions. There are no preference definitions, reset targets, storage writes, migrations, caching changes, network refreshes or new dependencies. The default gate stays off. To disable this consumer, omit the injected reader and preserve scoped identity and retention enforcement.

## Verification and review

**AUTOMATED · Node v20.12.2.** The red run failed for the absent projection and Subscription row. The final focused run passed 55/55 and the full suite passed 337/337, with zero failures, skips or cancellations. Source whitespace verification passed.

```sh
node --test tests/SettingsDiagnostics.test.js tests/SettingsAccountFlow.test.js tests/SettingsArchitecture.test.js tests/AccountIsolation.test.js tests/SettingsPage.test.js tests/QuickSettings.test.js tests/HomePage.test.js tests/Startup.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED.** Projection tests cover numeric precision and date bounds, mixed invalid declarations, format aliases, unknown fields and immutable output. The App flow covers the English and Arabic dialogs using synthetic sign-ins, status and format redaction, zero counts, local expiry and observation formatting, absence of requests and storage writes, Back focus, sign-out, and rejection of A’s old reader after B signs in.

**UNVERIFIED.** Independent review, isolated default and opt-in builds, actual browser layout and TV-clock formatting, physical LG remote behavior and display at 130% text, and provider operation. The author used no real data, provider network or TV.

## Next agent

The last verified author checkpoint is the green focused and full runs with source whitespace verification. The candidate SHA is reported separately after commit. The next action is independent review of the exact candidate, then Orchestrator-owned default and scoped builds. Test Arabic and English at 130% text with the physical remote and Magic Remote when authorized. Keep C01–C07 behind their separate dependency gate.
