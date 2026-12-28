# Part 11c — Viewing privacy and local erasure

## Status and provenance

Author candidate on `codex/settings-part-11c-privacy`, 24 December 2026. Integration parent `419d26ce1fdafe62d41226572232195da53e9ccb`, with 413 passing tests. Dependencies include [T6 account isolation](part-06-account-isolation.md), [T11a retention](part-11a-retention.md), [T11b account UI](part-11b-account-ui.md) and [T5a playback](part-05a-playback.md).

Routing. `privacy_author` gpt-6.2-sol medium, `privacy_review` gpt-6.2-sol high. No model or reasoning escalation. Usage unavailable.

## Scope and outcomes

- U06 adds a separate Erase local data now action with default Cancel and provider-subscription disclosure. Confirmation retires the authenticated account immediately. Cleanup removes credentials, the owner directory association, account collections, account preferences, the original appearance and recovery. Recipient copies follow their own lifecycles.
- H01 adds History and progress, Progress only and Save neither. The default preserves existing recording behavior. A confirmed choice applies to future tune, interval, background and exit writes. Stored history and positions remain available for explicit deletion. Progress-only recording saves positions and cannot create history entries or suspension markers.
- H02 clears history for one item, a content type or the current owner, including dependent recovery. Progress and favorites remain. The dialog explains how saved progress can still identify an episode in Continue.
- H03 clears individual movie and episode positions, a whole series, a content type or all positions. It invalidates matching playback saves and recovery. The dialog explains that history can still identify an episode for Continue.
- H04 adds Show and Hide viewing traces, with Show as the default. Hide suppresses Home recent and new-episode cards, Live Last Watched, Details Continue and automatic presentation of saved playback position. Recording follows H01. Deliberate favorites, catalogue listings and subscription controls remain usable.
- H05 removes one favorite, a content type or all favorites with a localized count and default Cancel. Favorite ID sets and relevant screen indicators refresh through the existing favorites event. History, progress and subscriptions remain.

## Implementation and contracts

[Privacy preferences](../../../src/settings/domain/definitions.js) use account ownership and the existing revisioned preference repository. Both keys are eligible for field, section and all-preference reset. Screen behavior and write admission use confirmed saved values. Scoped preference read failure suppresses viewing traces and recording until the preference store can be read.

[Privacy controls](../../../src/pages/settings/PrivacyControls.js) reuse the Settings row and picker and use [English and Arabic copy](../../../src/pages/settings/PrivacyText.js). Item selection exposes only the bound owner's sanitized titles and catalogue IDs. Progress records without titles use catalogue IDs for selection. Destructive confirmations show the selected scope and count, start on Cancel and renew review if the account data revision changed.

[Selective removal](../../../src/services/ScopedViewingData.js) captures the active session and returns an opaque review ticket. Removal requires the reviewed account-data revision and the current verified generation. The command removes and verifies matching recovery first, then writes and verifies the owner collection. A storage denial leaves the rest of the account untouched. An unreadable write outcome reports incomplete removal. Producer guards are invalidated before mutation, so late work cannot restore data after a write whose verification failed. Each deletion preserves unrelated collection records and other owners' namespaces.

[Viewing privacy policy](../../../src/services/ViewingPrivacy.js) gates history, periodic and final progress, and recovery. Live and Player capture guard revisions for pending work. The episode checker rejects work across activity deletion or a recording policy change, and Save neither uses deliberate subscription baselines without consulting viewing records. Progress reads from scoped storage skip stale positions without mutating the store during rendering.

[Immediate erasure](../../../src/settings/application/AccountRetention.js) writes an `erasing` intent with no deadline before teardown. [The storage port](../../../src/integrations/settings/DataActions.js) removes bound credentials before the verified scoped purge. Completion clears the intent after verifying the purge. The intent has no credential payload and renders the affected owner ineligible for restore or appearance transfer. Startup, foreground maintenance and the localized Login retry repeat the deletion. App teardown clears account memory, catalogue requests and accessible navigation. There is no background service.

## Side effects and integration

The existing scoped storage opt-in gates the new controls and policy. The shipped default retains its unscoped behavior. The new privacy keys are additive. The erasure state extends the retention journal's accepted values. After opting into scoped mode, use only readers that understand the immediate-erasure intent or apply a forward repair. Production activation still requires the combined integration and supported-TV gates.

Synthetic verification represents one running document and restart with injected storage. Browser rendering, TV persistence, real remote navigation, packaging and elapsed UI performance remain unverified by the author.

## Verification and review

**AUTOMATED · Node v20.12.2.** Missing choice and command tests failed first. The interrupted-write test also reproduced a stale producer remaining eligible before its guard was moved ahead of storage mutation. After corrections, the focused suite passed 195/195 and the full suite passed 426/426, with zero failures, skips or cancellations.

```sh
node --test tests/ViewingPrivacy.test.js tests/AccountRetention.test.js tests/SettingsAccountFlow.test.js tests/PlayerPage.test.js tests/LiveTVRecovery.test.js tests/PlaybackRecovery.test.js tests/HomePage.test.js tests/MediaDetails.test.js tests/SettingsArchitecture.test.js
node --test tests/*.test.js
```

**SIMULATED.** Coverage includes a denied immediate purge across restart, exact-owner re-entry after verified deletion, preservation of an independent appearance copy, selective scopes and unrelated owner data, denied marker deletion and a post-persistence interruption, a stale destructive confirmation, suppressed progress-only recovery, Save neither episode checks, hidden Home traces with continued progress writes, and the Arabic confirmation and pointer Cancel path.

**UNVERIFIED.** Independent review, isolated package builds and physical LG verification are pending. No real accounts, playback, device storage or network requests were used.

## Next agent

The last verified author checkpoint is green focused and full suites with a scoped diff inspection. Review the exact candidate against `419d26ce1fdafe62d41226572232195da53e9ccb`. First exercise the separate erase confirmation, denied credential and owner-data deletion across restart, progress-only final saves, deletion while playback or an episode check is pending, and the Arabic focus flow with a long favorites list. The Orchestrator runs both isolated builds after source review and records any required corrections. Physical-device checks remain part of the release gate. The final candidate SHA is supplied separately.

### Independent review correction checkpoint

Corrected the findings against candidate `b36abd27e76e7dd22dee65d462ca68cc06c3218f`.

| Finding | Correction and evidence |
| --- | --- |
| H04 · Favorites created from recent viewing could retain and display season and episode metadata | The scoped favorites collection removes series activity metadata on both reads and writes. Synthetic Home coverage renders an older favorite without the episode and toggles it back into storage without viewing fields. |
| U06 · An unreadable journal could present an erase retry and then report false success | Pending erasure has three outcomes. A known pending intent enables Retry erasure, readable absence allows verified completion, and unavailable storage gets separate localized feedback. A retry with no observed erase returns failure. Synthetic Login coverage exercises initial read denial, denial after a verified pending intent and verified completion. |
| U06 · An erase that persisted before a readback denial could appear unverified after a successful purge | The writer revalidates a failed initial readback. Recovery reports confirmed deletion of the exact owner activation after clearing its intent, so an interrupted write with a verified purge reports success. Synthetic scoped authentication coverage denies the initial verification reads and checks actual records and sign-out. |
| H01 · Home could filter a subscription result using previously saved activity under Save neither | Home applies the same recording policy as the episode checker before consulting history or progress. A synthetic Home result remains visible even when old history and progress point to the episode. |
| H03 · Migrated series and Live progress keys could be absent from the count or deletion | Review counts every valid stored progress key. Whole-series selection includes the older series key and current episode keys. The confirmed operation removes the reviewed IDs. Synthetic coverage verifies the count, matched deletion and a remaining Live-only collection. |

**AUTOMATED · Node v20.12.2.** The five review regression cases failed before correction. The focused suite passed 201/201 and the full suite passed 432/432 after correction, with zero failures, skips or cancellations. The last verified checkpoint includes the real Home and Login entry points with synthetic data and clean source whitespace checks. Re-review the correction commit against the initial candidate, then rerun the isolated builds before integration review. Hardware and production activation evidence remain pending.
