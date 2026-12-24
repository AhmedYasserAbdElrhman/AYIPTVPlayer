# Part 12 — Family protection

## Status and provenance

Author candidate, 24 December 2026. Branch `codex/settings-part-12-family` starts from the clean 492-test integration revision `654a3f0eb5311551560faca5b48a8b2c60cd7e4c`. Author `family_author` (gpt-6.2-sol, medium). Assigned reviewer `family_review` (gpt-6.2-sol, high). Model usage is unavailable. No model escalation. The [approved decisions](../decisions.md) and [extension records](part-00h-extension-records.md) govern F01 and F02.

The integration baseline contains [account ownership](part-06-account-isolation.md), [retention](part-11a-retention.md), [privacy](part-11c-privacy.md), [player automation](part-05b-player-automation.md), [Live admission](part-07b-live-options.md), [library behavior](part-09-library.md), and [guide and episode checks](part-10-guide.md).

## Scope and outcomes

| Case | Behavior |
| --- | --- |
| F01 · `family.lock` | Off for a new owner. The scoped Settings composition offers account-local setup in English and Arabic. Manage locks selects a channel, movie, series, or category, then verifies the change. A four-digit PIN opens an item. A PIN or separate recovery code is required for credential changes, removing a manual lock, or turning off protection. Setup and PIN changes display a new recovery code once and commit when the viewer acknowledges it. Five attempts block further attempts for five minutes, including after reload. Automatic classification remains deferred. |
| F02 · `family.unlock` | The requested item receives a memory-only grant for 15 minutes from PIN submission. A category lock uses the selected item's identity. A playback continuation covers the active item and following eligible episodes in its uninterrupted series. Countdown, source reopen and queued work check that continuation. Back after timeout requires proof to reenter the item. Hiding the app or retiring the binding revokes access. |

The family actions use the existing Settings rail and pointer/remote picker. Open movie and series Details expose Lock or Remove lock. Live exposes the same actions for the selected channel in its information area. Management verifies the parent before a time-limited, alphabetically grouped text-only title selection. PIN and recovery entry use a focus-contained History layer with a masked keypad, Back, Cancel and proof feedback. Protected cards stay generic even while the viewer is authorized to enter that item. Catalogues keep provider eligibility and organizational filters separate from family access.

## Implementation and contracts

- [ContentAccess](../../../src/services/ContentAccess.js) captures a verified owner/source binding, storage, clock, and WebCrypto with the existing owner protector. The versioned `iptv_family_protection.<ownerId>` record contains opaque lock identifiers, protected verifiers and durable attempt state. PIN and random 128-bit recovery code verification uses salted WebCrypto PBKDF2 and the existing nonextractable AES-GCM owner key. Plaintext credentials and grants stay out of preferences, storage and logs. Mutations reserve attempts before asynchronous proof, verify the installed record, and recheck navigation, account and source before committing. Corruption and unavailable owner storage deny access.
- [FamilyTargets](../../../src/services/FamilyTargets.js) builds canonical targets. [FamilyCatalogue](../../../src/api/FamilyCatalogue.js) resolves provider-eligible, unambiguous rows and verified group membership. Relevant locks trigger fresh verified membership ahead of catalogue projection, including on foreground return. Failed refresh leaves saved Home cards masked. Authenticated Details and playback routes reverify membership before exposing individual content. Live tune, reopen, alternate and archive apply family permission to the fresh provider result before source construction. Scoped episodes verify their exact current series and season membership before URL creation, including recovery and next/previous actions.
- [FamilyControls](../../../src/pages/settings/FamilyControls.js), [FamilyPrompt](../../../src/components/FamilyPrompt/FamilyPrompt.js), its [styles](../../../src/components/FamilyPrompt/FamilyPrompt.css) and [family copy](../../../src/i18n/FamilyText.js) implement the Settings actions and proof flow. Library, privacy and subscription controls replace protected labels in their existing selectors. U05 and appearance copy act on their existing preference and visual allowlists. U06 reports that protection must be turned off first. The auth erasure command enforces the same guard.
- [Movies](../../../src/pages/movies/MoviesPage.js), [Series](../../../src/pages/series/SeriesPage.js), [Live](../../../src/pages/livetv/LiveTVPage.js), [Home](../../../src/pages/home/home.js), [MediaCard](../../../src/components/MediaCard/MediaCard.js) and [RecentCard](../../../src/components/RecentCard/RecentCard.js) project generic protected cards before image work. Search excludes protected item titles, and grid focus uses the generic card label. Live CH switches require permission for the requested channel. [Guide](../../../src/pages/livetv/LiveGuide.js) rechecks before request and display, and clears its channel and program labels on grant expiry. [Episode checks](../../../src/tasks/EpisodeCheckTask.js) recheck fresh provider eligibility and family access before querying and publishing.
- [App](../../../src/main.js), [Details](../../../src/pages/details/MediaDetailsPage.js), [Player](../../../src/pages/player/PlayerPage.js) and [playback recovery](../../../src/services/PlaybackRecovery.js) guard stale entries, playback intent, URL binding, return, reconnect and replay. Locked titles use generic playback labels. The active continuation cannot authorize another target. Authorized playback follows H01 history and progress permissions, including final saves. Protected playback remains ineligible for a recovery marker, and H04 still hides viewing traces. Eligible unprotected recovery consumes its exact scoped marker after provider membership verification. App hide cancels outstanding proof and source work and clears protected viewing surfaces. [AccountScope](../../../src/services/AccountScope.js) revokes on retirement. [DataActions](../../../src/integrations/settings/DataActions.js) verifies owner and source before the existing expiry purge removes the family record.

### T14 source admission contract

Compose the guard from a verified owner and source activation. A canonical target has the guard's `sourceId`, a `type` of `live`, `movie` or `series`, a stable opaque content `id`, and verified `categoryId` when its type has category locks. A category target uses its category ID as `id` and sets `category: true`. For episodes, use the verified series identity and retain the exact episode ID in the playback reference.

Use `captureMask()` for one synchronous card projection and `isLocked(target)` for background suppression. Recheck `allows(target)` before opening details, artwork, guide, or media. Explicit opening can invoke `unlock(target, pin, current)`. Automatic and recorded restoration require current admission, independent of stored UI state. `beginPlayback(target)` returns an in-memory continuation permitting only that target, including the same series identity for eligible next episodes. Release on exit and call `revoke()` on hide, owner and source transition. Reject missing, stale or mismatched source authority before granting access. A future multi-source account composition must preserve one owner's credential while indexing locks per authorized source and must bind its playlist catalogue independently of Xtream provider facts. This implementation supplies the current verified single-source mapping.

## Side effects and integration

Activation uses the existing `VITE_SETTINGS_MODULE=1` retained-account composition. The ordinary default package uses its existing unscoped behavior. Protection records are separate from appearance and preference values. Keep a compatible family reader and enforce its guards if administration UI is gated later. Account expiry uses the existing 336-hour lifecycle. The current document conservatively masks older saved cards until group membership can be verified.

Cross-document atomicity, physical LG keypad/navigation, timing, protected recovery UX on a TV, and direct MPEG-TS remain unverified. The author used synthetic data, a fake clock and Node DOM fixtures. Catch-up still depends on its prior verified source contract.

## Verification and review

**AUTOMATED · Node v20.12.2.** The new focused cases reproduced absent service and route enforcement, unmasked card projection, lingering cancelled proof, and an incorrect recovery screen after a PIN change. The first full run identified an out-of-bound adapter dependency. After correction, the architecture checks passed, the 16-case Part 12 suite passed, the 251-case author focused suite passed, and the full suite passed 508/508 with zero failures, cancellations or skips.

```sh
node --test tests/ContentAccess.test.js
node --test tests/ContentAccess.test.js tests/LiveEntryPoints.test.js tests/LiveTVRecovery.test.js tests/PlaybackRecovery.test.js tests/SettingsArchitecture.test.js tests/GuidePreferences.test.js tests/MediaDetails.test.js tests/PlayerPage.test.js tests/AccountRetention.test.js tests/SettingsAccountFlow.test.js tests/HomePage.test.js tests/EpisodePreferences.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

**SIMULATED.** Coverage includes persistent five-attempt throttling, the exact cooldown and 15-minute boundaries, separate source identities, protected artwork and labels, pointer and D-pad input in Arabic, ability to continue the same playing series, stale Details and Back denial, guide expiry, U06 and scoped retention cleanup. The full suite also exercises the default legacy entry paths.

### Independent review correction

The correction starts at `2a7776345fe5dc5973c80554c603bd56c4b95fad` and addresses the reviewed foreground, provider admission, credential recovery and H01 issues with the requested direct lock actions.

| Finding | Correction |
| --- | --- |
| Stale provider membership could reach a title, artwork, search or guide | Movies, Series, Live and saved Home entries use fresh provider-eligible membership when locks apply. Foreground rechecks discard the old visible projections. Guide refresh verifies the current channel and removes protected text and accessible names on denial. |
| Live reopen and alternate decisions used a prior channel | The provider's fresh admitted channel goes through the family predicate for preview and standalone Live, including reconnect and alternate URL decisions. |
| A cached episode ID could reach URL construction | Playback validates the episode's current series, exact season, unambiguous ID and extension before construction. Scoped restoration verifies replay intent before resolving its URL. |
| Interrupted setup or PIN replacement could lose the one-time code | The service stages the protected verifier. The recovery dialog shows the single code and commits only on acknowledgment against the active binding, unchanged record and open dialog. Back, Cancel and hide discard pending changes. |
| Protected plays skipped writes allowed by H01 | Authorized viewing history and final progress follow the existing captured write rules. H04 projection stays generic and protected recovery remains closed. |
| Lock actions needed to follow users to open content | Details and Live expose remote and pointer actions alongside Settings management. A proof-only parent view groups titles alphabetically and reveals them for selection without issuing playback grants. |

**AUTOMATED · Node v20.12.2.** The initial correction tests reproduced unacknowledged activation, stale Live restart checks and absent exact-episode validation. Final checks passed 23/23 Part 12, 258/258 combined focused and 515/515 full with zero failures, cancellations or skips. The focused command is the same as the original author run above. New synthetic cases cover recovery-code staging, stale Home membership, guide labels, protected H01 final saves, direct Details remote and pointer commands, and parent-only selection. The Orchestrator's isolated builds and independent re-review remain pending.

### Re-review correction

This correction starts at `cca262b43d4e4b127686d99cdacd614067a40aff`. The prior exact candidate passed 515/515 Node tests and both isolated builds. Desktop checks exercised the English and Arabic PIN and recovery flows with synthetic input.

| Finding | Correction |
| --- | --- |
| VOD retry and visible return could use outdated provider eligibility | Movie retry and return verify fresh family catalogue membership. Episode retry and return also recheck the exact episode, season and extension. The player keeps the paused source and controls hidden while foreground verification runs. Allowed return reveals the same paused decoder. Denial clears the source and labels and offers Back. |
| A catalogue-only Live refresh discarded the active recovery reference | Navigation restoration consumes a recovery reference only with a playback restore intent. Refresh after foreground return or manual lock editing preserves the reference for an otherwise eligible active channel. |
| Episode navigation changed the index and ended progress tracking before verifying the replacement | Current playback retains its index and tracking during verification. Hide, terminal interruption and newer requests invalidate pending work. Once the request passes admission, the final write applies to the old episode before the next episode becomes active. |
| Cancel after valid replacement proof retained a charged attempt, and transient storage errors consumed acknowledgment | A completed valid proof clears the attempt reservation while retaining the old credentials. Recovery code acknowledgment commits the staged verifier. Retry can repeat a failed write or confirm the exact same installed record after a readback failure. The dialog keeps the same one-time code during retry. |

**AUTOMATED · Node v20.12.2.** Four regressions reproduced before correction. Final runs passed 29/29 Part 12, 290/290 combined focused and 521/521 full with zero failures, cancellations or skips. The combined focused command above also included `tests/VideoPlayer.test.js`. Decoder admission, denied foreground return, Live reference preservation, interrupted next episode, canceled replacement, retry after write denial and retry after readback denial used synthetic data. Source whitespace checks passed.

### Foreground and archive correction

This correction starts at `26360c27bb256a4cad48bf5a285acdcd27c12bd0`. The prior exact candidate passed 521/521 Node tests, both isolated builds, and desktop English and Arabic prompt checks.

| Path | Correction |
| --- | --- |
| Movie and series Details | Hide clears the displayed title, poster, metadata and actions, and invalidates the in-flight presentation. Foreground shows a generic access status until fresh provider membership is verified. An allowed item remounts from its verified entry. Denied and stale responses leave the generic view. |
| Embedded and standalone Live | The player conceals paused frames and labels during foreground verification. The actual provider channel must pass the current family decision before video or guide returns. Decoder admission masks media while it checks; permanent provider or family denial disposes the old source and labels. |
| Catch-up | Family-controlled archive startup, foreground and decoder retry recheck the current provider channel, owner, source and original archive window. The retries use a freshly authorized URL for that exact program. The archive remains ineligible for live history and recovery markers. |
| Interrupted player mount | A family-controlled mount that crosses visibility changes waits for foreground and fresh admission. A second hide cancels the previous verification. Freshly admitted unprotected playback preserves the established paused or Live return behavior. |

**AUTOMATED · Node v20.12.2.** Details, embedded Live, archive retry and interrupted VOD mount regressions reproduced before the correction. The final runs passed 36/36 Part 12, 297/297 combined focused and 528/528 full with zero failures, cancellations or skips. The focused command above also included `tests/VideoPlayer.test.js`. Synthetic tests cover stale Details completion, provider movement into a protected group, pending standalone Live, interrupted mount, and the decoder loading the newly admitted archive URL.

## Next agent

The last verified author checkpoint is the 36-case Part 12 suite, 297 combined focused tests, and 528 full tests. Review the exact correction against `26360c27bb256a4cad48bf5a285acdcd27c12bd0` and the whole part against `654a3f0eb5311551560faca5b48a8b2c60cd7e4c`. First exercise provider category movement during hide on Details, embedded and standalone Live, and catch-up. Include a withheld fresh response, a second hide before delivery, and denied archive retry. Check that eligible return preserves the playback position and that denied checks remove the former source and accessible labels. The Orchestrator owns independent re-review, both isolated builds, exact integration retests, and the focused Xtream regression before T14. Physical LG behavior, cross-document atomicity, and direct MPEG-TS remain unverified. The candidate SHA is reported separately.
