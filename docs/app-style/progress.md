# App Style progress

## Independent choices · 29 December 2026

**READY_FOR_INTEGRATION** for reviewed code, subject to owner approval of the exact local source and target. No protected branch changes. Review states here supersede the notes in the frozen author handoffs. See the [local evidence report](independent-report.md) and [dependency edges](dependencies.md).

| Part | Author | Independent reviewer | Exact local commit | Verified outcome |
| --- | --- | --- | --- | --- |
| [25-preflight](parts/part-25-preflight.md) | Orchestrator | routes_review in 31 | `747c4ae4e76faf3c3b974d969d54b21153e72ab8` | Baseline and owner directions |
| [26-style-core](parts/part-26-style-core.md) | style_core | core_review | `5e868c7c739a4ed615d6bee2c6e35bcedaf73112` | 912 tests |
| [27-style-picker](parts/part-27-style-picker.md) | picker | picker_review | `bc9a87d2889567bd844e40708bddfccefa9363fc` | 924 tests |
| [28-style-routes](parts/part-28-style-routes.md) | routes | routes_review | `6f9ab000c49a3a1b59c8d8ddb32f5dd40b48f708` | 930 tests |
| [29-player-visual](parts/part-29-player-visual.md) | player | player_review | `736d3ec18a2e92134654775d711ad0d432469e11` | 921 tests |
| [30-login-visual](parts/part-30-login-visual.md) | login | login_review | `0d39aa9845304e9fd0fece0d2b6bec81a1508974` | 918 tests |
| [31-combined](parts/part-31-combined.md) | Orchestrator | routes_review | `06fcaaa67021598ba6e9c3bc1c0d019e97da3a38` | 945 tests and combined code review |

The root coordinator authored Parts 25, 31 and 32. Parts 26–30 are the five reviewed implementation areas. The Part 31 reviewer checked the preflight handoff with the combination. Parts 26, 27, 29 and 30 went through CHANGES_REQUESTED and successful correction and re-review. The local report in [Part 32](parts/part-32-report.md) is UNDER_REVIEW at authorship. Resolve its exact SHA through the candidate branch and the external evidence checkpoint after commit. Only the reviewed code has the READY_FOR_INTEGRATION state here.

Integration is DEFERRED pending explicit approval of the exact candidate and the protected target `e1a5feeaa45987b34c297203731bebe4b737fb57`. This extension has no integration SHA. Release is BLOCKED until the physical checks and release approvals are complete. Preserve the original owner checkout and any unrelated changes. Earlier authorization for the previous integrated version does not extend to this candidate.

## Details extension · 28 December 2026

The owner authorized the six new screens, independent parallel parts and local integration only. Code is integrated at `9c8ec46e85da3822e05cf0d3f395cbcf883eb9df`. [QA and review](integration-report.md) cover all 33 local cases. The following records supersede pending author notes. Exact reporting SHA and post-merge checks belong in the workspace PROGRESS.md outside Git.

| Part | Owner | Accepted SHA | Outcome |
| --- | --- | --- | --- |
| [19](parts/part-19-details-core.md) | Orchestrator | d06ae6f | Logical navigation and private progress, 834 checks |
| [19a](parts/part-19a-details-art.md) | art | 71d7c8c | Artwork admission and disposal |
| [19b](parts/part-19b-details-episodes.md) | episodes | 28ab6b1 | Windowed episodes |
| [19c](parts/part-19c-details-combined.md) | Orchestrator | a475669 | Controller integration, 875 checks |
| [20](parts/part-20-details-sidebar.md) | sidebar | afc2dac | A05 and A06 |
| [21](parts/part-21-details-cinematic.md) | cinema | b1b2e37 | B05 and B06 |
| [22](parts/part-22-details-quick.md) | quick | 00d4b01 | C05 and C06 |
| [23](parts/part-23-details-integration.md) | Orchestrator | 9c8ec46 | Combined styles and route, 892 checks and three builds before and after integration |
| [24](parts/part-24-details-report.md) | Orchestrator | See external checkpoint | Documentation only, pending review at authorship |

Independent reviewer /root/review verified the exact revisions through 23. Part 19a and 19b joined in 19c. Parts 20, 21 and 22 joined in 23. The integrated corrections in Part 23 supersede the individual CSS notes. Each part has a separate worktree and branch per [dependencies](dependencies.md). The external checkpoint also tracks the intervening maintenance work through Part 18. No hardware or release authorization.

## Historical record · 27 December 2026

27 December 2026 · Owner-approved local integration. Read the [integration report](integration-report.md) for acceptance evidence and open device checks. The central record below supersedes the historical states in the part handoffs. [Recovery](README.md) lists the workspace and boundaries. Read the last entry in `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/PROGRESS.md` for exact post-merge status, including the reporting commit. That log is maintained outside the repository to avoid changing a reviewed SHA to record itself.

All eleven code and foundation parts are integrated at ffaadb99ca582a38043f72f7ceffaa631dd1fe93. All 27 [cases](acceptance.md) have local evidence. Physical TV and provider validation are UNVERIFIED. Release is BLOCKED. Documentation part 11 is ready for independent review in its own branch at authorship. On the integration branch, verify inclusion and the post-merge result against the external checkpoint.

| Part | Author | Independent reviewer | Accepted candidate | Verification |
| --- | --- | --- | --- | --- |
| [00-baseline](parts/part-00-baseline.md) | Orchestrator | review | `53f319f2df2c8f9d37fb6b3447e085e3af7f7cce` | 699 baseline, 3 builds |
| [01-preference](parts/part-01-preference.md) | Orchestrator | review | `dd1dbff15809e1f0cb8e40784bb767543be5dbaf` | 703, 3 builds |
| [02-picker](parts/part-02-picker.md) | picker | review | `ca51a2b4fa7d1e47acf4ddda36992e2b6a3c5004` | 709, scoped |
| [03-composition](parts/part-03-composition.md) | Orchestrator | review | `2de5429a5e4b5494e8b4914e75129a8fc66932bd` | 706, scoped |
| [04-primitives](parts/part-04-primitives.md) | Orchestrator | review | `8abe9a7e564969108c9c1a41f98c49d8683c4cf8` | 708, scoped |
| [05-home](parts/part-05-home.md) | home → Orchestrator | live_review | `d3293f42116a91fd92ac3150f791a99af277a8dc` | 726, scoped |
| [06-catalogue](parts/part-06-catalogue.md) | picker → catalogue_finish | live_review | `8b7c0df5b1de0d3229d900334b2d4aface372cf9` | 717, scoped |
| [07-live](parts/part-07-live.md) | Orchestrator | live_review | `d842009786a9f6a02d167228dc62799010153126` | 714, scoped |
| [08-guide](parts/part-08-guide.md) | guide → Orchestrator | live_review | `e5b0b5250830909b97e1c6c2d113ea5cbad55ea5` | 713, scoped |
| [09-timeline](parts/part-09-timeline.md) | Orchestrator | live_review | `cfcf297e59bdda2c7fddc558fc810a765a99e7af` | 734, scoped |
| [10-integration](parts/part-10-integration.md) | Orchestrator | live_review | `ffaadb99ca582a38043f72f7ceffaa631dd1fe93` | 764, 3 builds and browser |
| [11-report](parts/part-11-report.md) | Orchestrator | live_review | Resolve by the command below | Documentation scope, cases, links, exact code equality and final gate |

Approved combinations on dedicated branches were `1855d79744b06f1dec7e6831c0a57f62fbb70b8e` for 04a (714 tests), `cb8bc3d76e30f3b2b8838eadee4891c3c2204976` for 08a (727) and `c240a2b79341f4ba786e43e8fd0bcefbd9ff40a8` for 09a (755). Each passed a scoped archive build. Counts are per revision and include existing tests. They are not cumulative.

## Recovery and verification

1. Compare `git worktree list`, current branch, exact HEAD, status including untracked files, agent ledger and external checkpoint. Never start a second author in an unfinished worktree.
2. Resolve the report commit with `git log -1 --format=%H -- docs/app-style/parts/part-11-report.md`. Check its ancestry on codex/app-style-integration. Its diff from the part 10 candidate may touch only four documentation files.
3. Before treating part 11 as integrated, require the exact independent verdict, fast-forward target and clean combined results in the external checkpoint. If missing, continue with the first incomplete check. Keep the original working copies and main untouched.
4. For any later authorized change start a new isolated part and repeat affected evidence. Keep the [existing contracts](architecture.md) and [decisions](decisions.md). TV and release actions require separate authorization.
