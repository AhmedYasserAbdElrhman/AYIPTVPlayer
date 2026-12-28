# Part 18 · Verified title viewing session

Exact clean baseline `2a3065aad87d9adcd635d0109f81f9b194713497` on `codex/app-style-part-18-series-session`. Part 17 baseline gate passed 822 tests and three isolated builds.

The device trace in `qa/series-details-9c32813b/device/README.md` identified repeat full series transfers after Home displayed a verified row and while the previous episode was still playing. The owner approved reusing title membership already checked within the active unprotected Details and playback flow. Fresh family, category and exact episode admission still applies. Protected and unknown entries use existing full admission. The new route can observe provider title membership changes later than the previous route.

## Implementation handoff

IMPLEMENTED. Independent review and simulated browser comparison are pending. The coordinator owns integration.

| Case | Verification |
| --- | --- |
| S18-01 Home New Episodes → Details | A retained card uses only the full-list observation behind that rendered card. Opening reads fresh provider categories and rechecks session, visibility, privacy, subscription and result. A newly verified same-ID row replaces its receipt even if the card's display text is unchanged. Unknown or protected entries use the full admission path. |
| S18-02 Details → Play → same-title navigation | The App owns one viewing receipt across the matched Details history entry and Player instance. Each in-flow acceptance rechecks provider category and family admission. Episode Play, Next and Previous fetch the exact season/episode with its current extension before decoder handoff. A failed or superseded action leaves the old episode and history unchanged. A verified movie uses the equivalent category-only Play check. |
| S18-03 Lifetime and denials | Account/source/session changes, hide, exit from the viewing chain, lock revision changes, catalogue refresh and clear-cache revoke reuse. A completed authoritative series observation can revoke a receipt when the series is absent, denied, ambiguous or assigned to a different group. Reopen, foreground admission and recovery make fresh full reads. Family category locks for the applicable title type and locks on the selected item use full admission. An unrelated item lock alone permits reuse. |
| S18-04 Watch History | History opens the episode's series through the normal Details admission once. |

The owner explicitly accepted retaining already validated series/movie identity and membership over the current unprotected viewing flow. This supersedes Part 10a's independent full-list rule only for the verified transitions above. Category and exact-episode reads remain independent. An out-of-band provider title change, move, lock or new duplicate could be observed later if its prior category remains open and exact episode validation still passes. A subsequent authoritative catalogue result revokes the affected receipt. The application does not poll, prefetch on focus, persist receipts or accept a History/event proof. An app visibility change ends reuse before the next interaction.

Automated request-count tests use the real provider-facing service methods through a synthetic client boundary. They cover the real Home/App routes, verified Details-to-Player, Family enabled with an unrelated lock and Family disabled, fresh episode extension, category denial, authoritative denial, and movie cache-clear fallback. Baseline red logs are `/private/tmp/part18-red.log` and `/private/tmp/part18-exact-baseline-red.log`. Final focused logs are `/private/tmp/part18-route-final.log`.

No stored data migration and no release action. Roll back with a scoped revert of Part 18 and rerun the gate. Shared QA and exact commit records live under the coordinator's Part 18 tracker. Physical Part 18 timings remain unverified.
