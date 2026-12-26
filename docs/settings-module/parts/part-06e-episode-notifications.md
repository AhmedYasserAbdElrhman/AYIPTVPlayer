# Part 06e — Restore followed series after the Settings migration

**Start with Settings → Episode checks → Manage followed series.** This list shows subscriptions. Home shows only eligible new episodes. An empty Home row alone says nothing about whether follows survived the upgrade.

## Status and provenance

Codex completed this T6 correction on 26 December 2026. The `settings` agent reviewed the recovery path. The `subscriptions` agent traced the account reader and Home display. This handoff records the implementation at the merge revision.

| Git reference | Revision |
| --- | --- |
| Settings base with favourites recovery | `7c530337ae82648255afebe6f631e7fbcf19bd78` |
| Fix on `codex/fix-legacy-episode-notifications` | `0c95075b8790ff2379a6e16e5dbc7b2187e37063` |
| Merge into `codex/settings-integration` | `3702bab8ac7f578c44d4dd08bd524165149fa09a` |
| Documentation branch | `codex/settings-part-06e-episode-notifications` |

## Scope and outcomes

After [account isolation](part-06-account-isolation.md), [EpisodeNotificationsService](../../../src/services/EpisodeNotificationsService.js) reads `collections.notifications` from `iptv_account_data.<ownerId>` for the verified account. [Part 06c](part-06c-legacy-login.md) preserved the original `iptv_episode_notifications` bytes and recorded protected evidence during history repair. The subsequent favourites fix at `719fd0f` left subscriptions in that original slot. The verified account therefore had an empty list and the [episode check](../../../src/tasks/EpisodeCheckTask.js) returned `empty` before requesting episodes.

The fix restores those follows during verified sign-in or session restore, including accounts that already completed both repairs. It preserves the episode IDs recorded when the viewer followed each series. Rebuilding that baseline from today's catalogue could hide episodes released in the meantime. [Part 10](part-10-guide.md) describes the existing switch, schedule and management controls (N01–N03).

## Implementation and contracts

1. [AccountMigration.js](../../../src/services/AccountMigration.js) uses `_readQuarantine` to verify the owner, source, saved credential envelope and exact legacy slots. `run` passes the verified original to `recoveredNotifications` only during a pending or completed legacy upgrade. Never use a matching series ID or a direct global read to bypass ownership checks.
2. The supported legacy shape has nonempty subscriptions, valid series and episode IDs and an empty `results` array. The cleaner omits artwork URLs and normalizes IDs. An absent scoped collection receives the cleaned switch, subscriptions and valid last-success time. For an existing collection, scoped subscriptions win on duplicate IDs, including their newer baselines. Scoped results, switch and check time stay intact.
3. [XtreamAuth.js](../../../src/api/XtreamAuth.js) passes the proposed switch to the Settings bridge before publication. This preserves an established Off default on the first restored session. Explicit account preferences still take precedence.
4. `finishLegacyUpgrade` rechecks session ownership and unchanged storage after settling history. One account write increments the revision and saves the collection together with the top-level `legacyNotificationsRecovered: true` marker. Later unfollows and removal of all follows survive restart. If quota denial leaves that record unchanged, the account remains usable and a later verified startup can retry. The original slot stays intact.

## Side effects and integration

The fix changes migration and authentication plus [AccountRetention.test.js](../../../tests/AccountRetention.test.js). It adds no new scheduler, UI control or background service. The [scheduler](../../../src/tasks/EpisodeCheckScheduler.js) still defaults to authenticated startup and respects Daily and Manual. [Home](../../../src/pages/home/home.js) checks access, viewing privacy, enabled state and watched position before showing results.

Keep scoped Settings enabled on upgraded installations. Preserve the marker, protected evidence and original slots when changing shared migration code. For a regression, reproduce with synthetic storage and correct the importer in a follow-up change. Avoid downgrading the reader, clearing storage, logging out or deleting the marker to force another import.

## Verification and review

Run from the repository root at `3702bab` with Node v20.12.2.

```sh
git diff --stat 3702bab^1 3702bab
node --test tests/AccountRetention.test.js tests/HistoryMigration.test.js tests/EpisodePreferences.test.js tests/AccountIsolation.test.js
node --test tests/*.test.js
```

**Automated.** The focused suite passed 104/104 and the clean merge passed 638/638. The earlier Splash test expected an empty list despite three stored follows. It now checks all three. Four new tests cover a settled account, changed legacy bytes, quota retry, removal across restarts, scoped conflicts, an Off switch and a simulated provider adding one episode to one series.

**Physical LG TV.** The in-place update used the notification fix with the earlier favourites repair. The management list showed all three original series. All 224 baseline IDs matched. Automatic checks reached all three series and completed again after relaunch. Local comparisons confirmed unchanged settings, history, favourites, progress and original legacy data. No new episode was available during the live check. The positive new-episode case used a simulated provider. The device run preceded the final integration build.

## Next agent

- If management is empty, use the synthetic `pendingLegacyRepair` and `favouriteRepair` fixtures first. Check account eligibility, pending journal state, proof validation and the recovery marker. A `null` result from `listForManagement()` signals unavailable storage or session access. An empty array means the reader returned no follows.
- If management is populated, check the switch and schedule, then use **Check now**. Inspect check completion, provider eligibility and Home filtering before revisiting migration.
- Legacy data with cached results or missing ownership proof falls outside this repair. Preserve it for separate investigation. Record only counts and comparison outcomes. Keep account details, series names, storage contents and Inspector addresses out of reports.
