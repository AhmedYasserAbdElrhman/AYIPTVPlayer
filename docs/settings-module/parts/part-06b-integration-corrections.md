# Part 06b — Integration corrections

## Status and provenance

Prepared on `codex/settings-part-06b-integration-corrections` from the approved integration commit `469eff111f6fae2480ff8874b542fe0dba298e13`. Author `legacy_author` gpt-6.2-sol medium. Assigned reviewer `combined_review` gpt-6.2-sol high. No model escalation. Usage unavailable.

The integration baseline passed 591/591 Node tests and three isolated builds. This correction follows [T6a verified legacy recovery](part-06a-legacy-recovery.md), [T14 playlist sources](part-14-playlists.md) and [T2 Home and Settings navigation](part-02-navigation.md).

## Scope and behavior

- [Account migration](../../../src/services/AccountMigration.js) now reconciles matching canonical IDs in both ordinary unbound repair and a staged retirement retry. Series Continue uses the furthest verified season and episode while a replay still updates the series recency. Movie and Live entries use metadata and playback references from the latest verified watch. The merge preserves the existing added time, orders history by recency and keeps distinct IDs. A conflicting episode position or an equal-time container conflict stops retirement and preserves the original records.
- Reconciled snapshots pass the existing owner, source, schema, privacy and exact readback checks before legacy keys retire. Duplicate canonical IDs in an installed or staged snapshot block reconciliation. A replacement journal still carries the exact digest of the installed base and retires only the verified current legacy bytes.
- [App](../../../src/main.js) keeps the Home Settings return intent when Settings remains mounted through a source transition. The return intent drops the earlier source's tab and card anchor. [Home](../../../src/pages/home/home.js) focuses Settings and keeps the newly mounted source's default tab in this case. An ordinary same-source return still restores its recorded tab and card anchor.

## Verification and review

**SIMULATED AND AUTOMATED.** The new tests reproduced the lost history update, retirement of an ambiguous record and lost Back focus on the confirmed baseline. The corrected candidate passed 172/172 focused and 595/595 full tests with zero failures, cancellations or skips on Node v20.12.2.

```sh
node --test tests/AccountRetention.test.js tests/SourceIsolation.test.js tests/HistoryMigration.test.js tests/HomePage.test.js tests/SettingsPage.test.js tests/PlaylistImport.test.js tests/PlaybackRecovery.test.js tests/Startup.test.js tests/ViewingPrivacy.test.js
node --test tests/*.test.js
git --no-optional-locks diff --check
```

The simulated cases use an injected storage failure and fake provider responses, and exercise the App's History and Home focus handlers with a lightweight DOM fixture. They cover a later watch ahead in the same season, a replay in an earlier season, updated movie and Live metadata, denial of an ambiguous series match, and Home Back after unchanged selection, switching in both directions, refreshing and removing the selected source.

**UNVERIFIED.** Independent re-review and all three isolated builds for the exact corrective commit are next. Physical TV, deployment and real account behavior were outside this assignment.

## Next agent

Review the committed candidate against the integration parent, run the isolated default, Settings-only and combined builds, and repeat the affected integration checks. The author reports the exact candidate SHA separately.

## Follow-up review checkpoint

The initial correction `a3d2740e1601ac7bce9b4bfa1c9103d8c52d3044` passed 595/595 Node tests and all three isolated builds. Independent follow-up reproduced a denied scoped write where the replacement history kept the same card count. A later URL-free legacy snapshot supplied insufficient proof, yet the staged journal could still publish its newer episode or metadata.

A retry now compares the full staged history against installed history. When legacy bytes change, any uninstalled episode, metadata or timestamp changes need fresh proof. An unproven replacement preserves the exact installed record, pending journal, legacy key and unbound credentials. A verified replacement can be staged under the existing privacy gate. An absent legacy key rebuilds from the verified installed base.

The episode and display-metadata cases failed before the correction. The corrected focused suite passed 176/176 and the full suite passed 599/599 with zero failures, cancellations or skips. The regression also exercises a recency-only update, Progress only, successful reproof, and a cleared legacy key. Independently re-review the corrective commit and repeat the three isolated builds and integration checks.
