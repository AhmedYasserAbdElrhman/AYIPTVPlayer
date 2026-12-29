# Part 31 · Combined local candidate

**IMPLEMENTED** · Local preparation and checks by the Orchestrator. Combined independent review is pending at authorship. See the subsequent [progress record](../progress.md) for exact disposition. Owner approval covers the designs, implementation, disjoint parallel work and scoped local commits. Both protected branches, device operations and release remain outside this part.

Worktree `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/31-combined` on `codex/app-style-part-31-combined`. Parent `6f9ab000c49a3a1b59c8d8ddb32f5dd40b48f708` includes the preference core, Settings picker and route activation. The following six sources are disjoint relative to their listed dependency edges.

- [25-preflight](part-25-preflight.md) at `747c4ae4e76faf3c3b974d969d54b21153e72ab8`
- [26-style-core](part-26-style-core.md) at `5e868c7c739a4ed615d6bee2c6e35bcedaf73112`
- [27-style-picker](part-27-style-picker.md) at `bc9a87d2889567bd844e40708bddfccefa9363fc`
- [28-style-routes](part-28-style-routes.md) at `6f9ab000c49a3a1b59c8d8ddb32f5dd40b48f708`
- [29-player-visual](part-29-player-visual.md) at `736d3ec18a2e92134654775d711ad0d432469e11`
- [30-login-visual](part-30-login-visual.md) at `0d39aa9845304e9fd0fece0d2b6bec81a1508974`

Parts 25 and 26 start at `e1a5feeaa45987b34c297203731bebe4b737fb57`. Parts 27, 29 and 30 start at Part 26. Part 28 starts at Part 27. This local commit adds the byte-identical Part 25, 29 and 30 paths from their separate branches and this handoff. The original part branches retain their histories. No target branch moves. No application edits are made during assembly.

## Verification

The local evidence folder is `/Users/ahmadyasser/.codex/visualizations/2026/12/29/01a2c08a-0a0c-7dc0-b592-afc3e67fcd64`. The isolated archive overlay at `combined-1/candidate.json` records all source paths and commits. Recompute its content SHA-256 `c0ea75b02c61a83509c563292bcbc137c8e11be0156bb8113805e979ad61fce2` using the full baseline SHA followed by a newline and the sorted `changed.sha` file. The additional handoff appears only in the committed candidate. Compare all source, test and prior handoff hashes before accepting it. Source changes invalidate this gate.

Run the focused and full Node tests and the three isolated archive builds at the exact local commit. Repeat the offline render, History, access count, control and teardown checks. Retain the AS-A, B, C and X inventory and add P01–P06. The app uses one scoped appearance writer. Field reset removes one override. Section and full appearance resets also clear the legacy fallback. Only the mounting screen activates its preference. The current item fit wins over the account default. A verified adapter is needed for selectable alternative audio. Login remains public.

Independent review must check exact inputs, scope, composition and the report. Part 32 records results, corrections, limits and next steps. A failed gate goes back to the owning part for a scoped fix and fresh verification. Do not use a pre-Part-26 writer after the first independent save. For rollback, retain the compatible v1 catalogue and disable registration, or withhold the candidate before use. Native input, device performance, keyboard, provider transport and decoder behavior are UNVERIFIED. No integration, release or deployment authority is implied. Metered model usage and cost are unknown.
