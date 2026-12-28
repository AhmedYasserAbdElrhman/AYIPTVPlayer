# Part 00h — Extension records

## Status and provenance

Documentation-only checkpoint, owner: integration owner; author: `extension_records` (gpt-6-luna, high); reviewer: `extension_records_review` (gpt-6-luna, medium). No escalation usage was available. Branch `codex/settings-part-00h-extension-records`; approved baseline `20fc8890a61d086e24fcffb84c8b32e9cf015344`. The candidate refs for 00g, 03b, 04, 05b, 07b, 08b, 11c, 09, 10 and 13b were read from `refs/heads/codex/settings-part-*`, and each exact tip was verified as an ancestor of the baseline. Their integrated SHAs and sequential baselines are recorded in [progress](../progress.md). No source plan was edited. This documentation work ran no tests, builds, network operations or merges.

## Scope and outcomes

Updated README, architecture, dependencies, decisions and progress to record the extension checkpoint and approved T12 policy. Preserved prior history and evidence. Added this handoff. T12 is now policy-authorized but not implemented; T14 remains gated on T12 and a green focused post-T12 Xtream regression.

## Implementation and contracts

F01 is off by default; manual Lock/Unlock applies to channels, movies, series and categories. Automatic adult classification is deferred. Every locked path uses a generic card without title, details or artwork. Per-account four-digit PIN, separate one-time Recovery Code, five-attempt/five-minute lockout, and credential-required changes/removal apply. F02 is memory-only, selected-item scoped, and lasts 15 minutes from PIN entry. Existing playback continues through timeout. Option B permits following episodes in the same uninterrupted series session; the grant expires on leaving the series after the window. Hiding the app or sending it to the background, account change and signout revoke grants. T14 must enforce the same rules.

## Side effects and integration

Owned paths are `docs/settings-module/README.md`, `architecture.md`, `dependencies.md`, `decisions.md`, `progress.md` and this handoff. No product source or source plan changed. Current recorded combined evidence: 492 full tests, zero failures/skips; default and scoped isolated builds passed; synthetic Xtream focused admission/account/restore/network regression 331/331; 12 templates passed both builds; JS bundle sizes 502080/502040 bytes.

## Verification and review

Verified checkout path, branch, clean initial worktree, baseline equality with `codex/settings-integration`, exact candidate refs and ancestry. Reviewed the full diff, passed `git diff --check` and trailing-whitespace checks, scanned for sensitive-looking content, and staged only the six assigned files. Physical LG and real-provider checks remain pending. L03/L08/TS/M01–07/G04 live activation stays gated where applicable. Repeat the focused 331-case Xtream regression after T12 before T14.

## Next agent

T12 owner: inventory every integrated consumer, implement F01/F02 with the approved policy, then rerun the focused Xtream regression. Proceed to T14 only when that rerun is green and the stable Xtream prerequisite is met.
