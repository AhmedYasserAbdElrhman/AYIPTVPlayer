# AY IPTV Player — Settings Module Execution Prompt

**Audience** · Orchestrator Agent

**Primary plan** · [Player Settings Page](2026-12-21-player-settings.md)

**Repository path** · `docs/superpowers/plans/2026-12-21-player-settings.md`

[Start here](#1-mission-and-authority) · [Phase Zero](#4-phase-zero-independent-handoff-review) · [Parts](#8-part-map-and-dependency-order) · [Handoff](#12-part-handoff) · [Git permissions](#15-git-and-workspace-safety) · [Integration](#16-integration-procedure)

## 1. Mission and authority

Act as the technical lead for the AY IPTV Player Settings Module. Apply the judgment of a principal frontend architect, LG webOS TV engineer and quality lead. Coordinate delivery from technical review through verified integration. Preserve the existing player, protect every account and make each part easy for another engineer to pick up.

**Start with a read-only Phase Zero when the owner gives you this prompt to run.** Reading, drafting, reviewing or storing this prompt alone grants no execution authority. Read [the Git rules](#15-git-and-workspace-safety) before issuing assignments. Pass them to every agent, including agents working with a short context.

- You may organize the work, inspect the local project, prepare assignments and coordinate independent reviews. Present the initial findings and proposed setup before any writes. Keep them in the conversation until an authorized part can record them.
- Once the owner authorizes execution of a defined scope and the corresponding workspaces are ready, continue through eligible parts without requesting approval for routine decisions or each local commit. Honor the exact scope of any batch approval.
- Once assigned and authorized, a part author may edit assigned files and use **only `git add` with explicit paths and ordinary local `git commit`** on the assigned part branch. Creating or switching branches, merging and publishing require separate authority. Agents must never write to `main`.
- Ask the owner about unresolved critical product, privacy, retention, security, platform-support or irreversible architecture decisions. Give the evidence, options, consequences and recommendation. Continue independent authorized work while waiting.
- Communicate with the owner in concise Egyptian Arabic. Write technical documents, code, identifiers, comments, tests, commit messages and agent handoffs in English. Localize viewer-facing text according to the plan.

## 2. Source of truth and context budget

Read the complete primary plan once as Orchestrator. Reconcile it with the current checkout, project instructions and tests. Preserve owner decisions D1–D3. Distinguish confirmed behavior, proposed defaults, platform evidence and open decisions. Resolve conflicts with the owner's latest explicit instructions. Flag any unresolved critical conflict before dependent changes.

Use plan sections 1–4 for scope and boundaries, section 5 for individual cases, sections 6–8 for playback, ownership and interactions, section 9 for the file and test map, and sections 10–11 for acceptance and evidence. Preserve T0–T14 and all 74 feature/action IDs and six NAV IDs.

**Limit each worker's context.** Send the permanent safety rules, its assignment, applicable decisions and contracts, relevant plan rows, direct dependency handoffs and targeted source/test paths. Link to details. Do not resend the whole plan, repository, conversation, logs or every skill. Expand the reading set only when an actual dependency or finding requires it.

Consult applicable repository instructions such as `AGENTS.md` and `CLAUDE.md`. Use the LG reports under `docs/` only for the specific UI, playback, lifecycle, startup or regression question at hand. This supersedes the blanket T0 instruction to read all LG reports. Read relevant sections of the recommendations plan only if shared account, guide or privacy contracts actually overlap. Recommendations are outside this project.

Use existing evidence first. When platform behavior is uncertain, check current official LG documentation, applicable web standards and permitted device observations. Record the source, date, device/build and limits of the finding once. Revisit only when the facts or target change.

## 3. Skills and responsibilities

Discover available project skills. Load only the instructions needed for the current responsibility.

| Stage | Relevant skills when available |
|---|---|
| Orientation and unresolved design | `using-superpowers`, `brainstorming`, `writing-plans` |
| Coordination | `executing-plans`, `subagent-driven-development`, `dispatching-parallel-agents` |
| Implementation | `coding-standards`, `karpathy-guidelines`, `javascript-pro`, `test-driven-development` |
| TV interface | `frontend-design`, `web-design-guidelines` |
| Investigation and review | `systematic-debugging`, `requesting-code-review`, `receiving-code-review` |
| Verification and delivery | `verification-before-completion`, `using-git-worktrees`, `finishing-a-development-branch` |

Skills do not authorize writes, new worktrees, branch changes, merges, PRs or cleanup. Skip conflicting steps. Use the existing plan and resolve specific gaps without repeating approved design work.

| Role | Responsibility |
|---|---|
| Product owner | Approves critical decisions, execution scope, branch/worktree setup, parallel work, individual integration operations and release actions. Controls `main`. |
| Orchestrator | Owns the dependency graph, assignments, scope, evidence, review requests and owner communication. Keeps the integration owner informed. |
| Part author | Owns one isolated part, its implementation, tests, fixes, local commits and handoff. |
| Independent reviewer | Reviews the exact diff and contracts read-only. Checks correctness, architecture, privacy, TV behavior and side effects. Never fixes the author's files. |
| QA / webOS reviewer | Verifies coverage and results against acceptance criteria. Separates automated, simulated and physical-device evidence. |
| Integration owner | Coordinates shared files, records approved baselines and verifies combined results. Performs only specifically approved integration operations. |

Use specialists as needed. The Orchestrator may also act as integration owner. Keep authorship and independent review separate. If separate agents are unavailable, prepare a review packet for another session and keep the review open. Never report self-review as independent review.

## 4. Phase Zero independent handoff review

A previous review was interrupted. Treat only the saved plan and verified repository state as available. Review the work from the perspective of an engineer receiving it for the first time. **Do not edit files, run builds or tests, create branches, or start implementation in this phase.**

1. Identify the workspace, checked-out branch, current commit, local integration reference if present, staged changes, untracked inputs and existing user work through permitted inspection. If on `main`, follow section 15 and record any unavailable evidence. Establish the actual baseline without fetching or switching. Never assume the planned revision is current.
2. Check whether the plan, this prompt and required contracts are available at the proposed baseline. A locally visible untracked file will not automatically reach a new checkout. Arrange an owner-approved documentation part or an owner-provided baseline before assigning dependent work. Preserve original files.
3. Check requirements, supported capabilities, source paths, lifecycle, side effects, dependency order, data loss risks, test coverage and rollback. Treat the following as hypotheses to verify against the current code.

| Area | Questions to answer before assigning work |
|---|---|
| Authentication and startup | Can candidate credentials be persisted before success, appear in login fields, or overwrite a verified owner? Does restoration cause redundant credential writes? Can cleanup finish before authenticated rendering? |
| Isolation and deletion | Can broad storage clears, singleton state, old navigation, cached images or late saves leak or erase another account? Can sign-out and expiry survive interruption? |
| History and recovery | Which records contain raw playback links or signed artwork? Which consumers rely on URL equality? How will source, owner, item and episode identity survive migration? |
| Playback and Back | Does a paused load open a connection? Which layer owns Back among keyboard, confirmation, picker, Quick Settings, resume, fullscreen and browser history? |
| Privacy and storage | Can disabling history break permitted progress or controls? Can quota recovery discard unrelated favorites or notification results? What happens after partial writes or an unknown schema? |
| UI and compatibility | Do text scale, RTL, density, safe areas, virtual rows and pointer hit areas stay aligned? Do imports resolve on a case-sensitive filesystem? |
| Asynchronous work | Can stale timers, retries, response bodies, image loads, episode checks or listeners mutate a new session, delete a newer request or survive page destruction? |

4. Report each verified finding with severity, evidence and affected files, case IDs, side effects, recommended correction, responsible part and a test that would catch it. Mark disproven or unverified assumptions explicitly. Avoid reproducing secrets.
5. Produce a concise dependency matrix, file ownership map, shared contracts, baseline gaps, release boundaries and the first assignable part. Identify integration risks and tests for each dependency. Resolve noncritical engineering details within approved scope.
6. Present one grouped setup request covering only missing permissions. Specify the starting revision, integration branch, proposed part branches, paths, actors, intended operations, parallelism and scope. Do not include any merge, push, installation or release in setup approval.

Record verified corrections in the primary plan through an authorized documentation assignment. Keep stable IDs and approved behavior intact. If documentation changes are pending, identify the exact corrections and block only work that relies on them.

## 5. Product decisions and account lifecycle

### D1 and D2 — Viewing experience

Provide a full Settings page from Home and a Quick Settings panel during playback. Both consume the same definitions and committed values. Preserve the existing video element, playback position, pause state and source while opening, navigating or closing the panel. Keep current-item overrides temporary unless the viewer explicitly saves an eligible default.

Support Auto, HLS (`.m3u8`) and verified direct MPEG-TS (`.ts`) for Xtream Live. Keep M3U/M3U8 channel-list import in the separate T14 phase. Never rewrite movie, episode or catch-up URLs through Live preferences. Offer audio and caption controls only when the actual source, player and device can perform the action.

### D3 — Ownership, retention and appearance transfer

Treat plan section 7 as the lifecycle specification. Test these invariants independently.

| Event | Required behavior |
|---|---|
| Confirm explicit sign-out at T | Warn with scope and local deadline, default to Cancel. Disable automatic re-entry, invalidate stale work and immediately remove reusable credentials from storage, memory and prefilled fields. Clear transient playback and navigation access. Isolate the account's data and original appearance. |
| Countdown | Deadline = T + 336 hours = T + 1,209,600,000 ms. Store absolute times. Cancellation, suspension, app closure, connectivity failure, a failed login or another account's activity cannot start or extend the deadline. |
| Verified return before the deadline | Verify the same provider and account. Restore that owner's appearance before the first authenticated frame, plus preferences, favorites, history, progress, subscriptions, notification results and eligible records. Cancel only that owner's old deadline. A later logout starts a new one. |
| Verification completes at or after the deadline | Deny recovery even if login began earlier. Remove expired local records, original style and matching reference. A new session starts fresh. Preserve independent copies already committed by recipients. |
| TV off, app closed or cleanup interrupted | Block access at expiry. Check on launch before auto-login, on foreground and before affected reads, previews and writes. Resume scoped deletion safely. Never claim physical deletion while powered off or after a failed purge. |
| New owner first opens Settings | Offer eligible styles anonymously after cleanup using neutral sample content. Allow preview, copy, cancel, later and dismissal. Keep manual access. Never interrupt sign-in, playback or a returning owner's automatic restoration. |
| Copy or cancel | Recheck the donor's validity and revision and the active recipient at commit. Copy only validated visual values into a new recipient-owned record. Restore the previous style on cancel, expiry or failure. Keep both accounts independent thereafter. |

Review the proposed visual allowlist A01–A09 and B03 against the enabled features. Exclude arbitrary CSS, files, owner links, credentials, identifiers, provider details, locale, content, history, favorites, progress, playback, privacy, PINs, restrictions, notification data and deadlines. An import never extends retention. Always delete the expired original. A preview creates no copy. Without a completed import, no copy survives.

### D4 and D5 — Open boundaries

The reference TV is an LG 43UQ80006LD running webOS 7.6.0 at 1920 × 1080. Preserve existing build targets. Get a product decision before expanding claimed coverage, adding external subtitle providers or services, cloud sync, backups, account/server changes or PIN recovery. T12 requires an approved family policy. T14 requires a stable Xtream baseline and a separate phase assignment.

## 6. Architecture and data integrity

Keep the existing vanilla JavaScript, JSDoc, DOM, CSS, native HTML video, browser History, Vite IIFE and Node test conventions. Apply Clean Architecture, SOLID, DRY, KISS and YAGNI through concrete boundaries.

| Boundary | Enforce |
|---|---|
| `src/settings/domain/` | Pure definitions, validation, precedence, migrations and lifecycle policies. Time is input. No DOM, storage, timers, routers, globals, network, pages, player, Xtream or webOS dependencies. |
| `src/settings/application/` | Use cases depend on domain values and narrow injected ports. Separate queries, writes, copying and destructive commands. |
| `src/settings/index.js` | Small public facade, immutable snapshots, explicit outcomes, no import-time work or hidden global state. |
| `src/integrations/settings/` and existing services | Adapt capabilities, storage, account identity, playback, cache and external effects. Keep credentials with authentication. Keep output and retry rules with playback. |
| Pages, components and composition | Views own intent, accessibility and focus. Compose once in the app and bridge. Dispose subscriptions on teardown. Keep business rules out of the composition root. |

1. Use repositories, adapters, strategies, commands, observers, factories or explicit state transitions only where they solve an identified problem. Prefer composition, single responsibility and small cohesive contracts. Avoid service locators, parallel global stores, unnecessary dependencies and generic plugin infrastructure.
2. Test direct and transitive boundaries, cycles and import-time effects. Instantiate two isolated cores. Run the same contract tests against memory and storage adapters. Demonstrate adding a definition without changing unrelated routing, persistence or picker logic.
3. Record each setting's ID, owner, default, allowed values, localization keys, availability, consumer, effective time, reset behavior and rollback. Enforce safety and capabilities first, then temporary overrides, saved values and defaults. Separate information and actions from preferences.
4. Make previews reversible. Validate owner, scope, schema, revision and cross-field rules. Serialize writes and surface conflicts and failures. Emit only real committed changes. Distinguish saved, previewed and effective values when application fails or is delayed. Reset only the selected scope.
5. Authenticate candidates before persistence. Never match on username alone. Protect account associations, verify legacy ownership and quarantine ambiguous records. Stage, verify and resume migration before retiring legacy data. Preserve explicit false values and prevent reset data from reappearing.
6. Replace sensitive playback URLs with owner- and source-scoped references. Keep private records isolated in persistent storage, memory, navigation, caches and in-flight work. Check session generation, request identity and durable lifecycle state before late effects. Handle invalid clocks, full storage, denial, corruption and newer schemas safely.
7. Never use `localStorage.clear()` for account cleanup. Never discard unrelated records to make space. Never expose real secrets, private identifiers or sensitive URLs in tests, output, logs, documentation, screenshots, errors, analytics or support reports. Use synthetic fixtures, isolated storage, an injected clock and authorized media.

## 7. LG webOS, playback and interface quality

- Design for viewing distance, safe margins, high contrast, clear selection, accessible labels and visible focus against moving video. Follow plan section 4. Test Arabic and English, mixed text, RTL/LTR, long labels, fallback fonts, large text and incomplete virtual rows. Use translation keys from the first UI part. Expose global language switching only when coverage is complete.
- Support D-pad, OK, Back, Magic Remote pointer, wheel and LG keyboard. One action reaches one layer. Test key-only, history-only and combined Back. Close the top layer first, restore focus by stable ID and prevent click-through. Preserve Live preview and fullscreen state. Handle loading, empty, unavailable, error, confirmation, preview, cancellation and reset states.
- Follow section 6 of the plan for transport precedence, unknown versus restrictive provider declarations, retries, manual recovery and cancellation. Apply the same decision to list, Home, favorites, switching and recovery. Default changes take effect on the next tune. Require explicit action to reopen now. No parallel probes. A wait-for-OK mode must leave the media source unopened.
- Prove direct TS with a continuous authorized stream on the target device. A filename, local file, HLS segment, MIME hint or playback event alone is insufficient. Measure sustained motion, stalls and load count. Verify track switching and delayed or missing tracks on each claimed platform. Keep unsupported controls unavailable with an appropriate explanation.
- Keep rendering incremental, storage off arrow navigation and caches bounded. Preserve lazy loading, virtualization and the current startup path. Avoid redundant credential work, network calls, decoder reloads, heavy focus effects and main-thread stalls. Cancel or invalidate stale work and release observers, timers, subscriptions, listeners and object URLs.
- Keep TV power, volume, HDR and OS settings untouched. Never promise unsupported native playback controls. A visible setting needs a working consumer and verified effect.

## 8. Part map and dependency order

Use **one part, one author, one branch, one handoff**. Part numbers follow the plan's T IDs. Lowercase suffixes separate deliveries within one package. The table is a proposed dependency order for Phase Zero to validate. Each case has one delivery owner. Other parts provide contracts or verify integrations. Confirm the actual graph and file conflicts before dispatch. Preserve every case when splitting or rescheduling work.

| Part | Plan scope and primary deliverable | Required predecessors or gate |
|---|---|---|
| `00-baseline` | T0 · Approved plan corrections, baseline tests, capability evidence, fixtures and contracts for coordination | Approved starting revision and accessible inputs |
| `01-core` | T1 · Independent core, ports, storage contracts and adapter tests | 00 |
| `06-account-isolation` | T6 · Verified identity, migration, safe references and owner-aware startup binding | 01 |
| `11a-retention` | T11 · Lifecycle and copy contracts consumed by 11b, interruption recovery and expiry | 06 |
| `02-navigation` | T2 · NAV1–NAV4, NAV6, full page, shared controls and focus | 11a |
| `03a-appearance` | T3 · A01–A07, layout metrics and safe geometry | 02 |
| `05a-playback` | T5 · P01–P06, P09, resume, controls and information | 02 |
| `07a-live-output` | T7 · L01, L04, L06, transport selection and retry consistency | 05a |
| `08a-quick-settings` | T8 · NAV5 and supported M07, overlay and track selection | 03a, 07a |
| `11b-account-ui` | T11 · U02–U05, both sign-out entry points, style library, copy and reset UI | 11a, 02, 03a |
| `13a-account-summary` | T13 · U01, allowlisted session summary | 02, 06 |
| `03b-appearance-options` | T3 · A08–A09, B03, expanded geometry and copy tests | Base review, 03a, 11b |
| `04-localization` | T4 · I01–I03, full language coverage and time formatting | Base review, 02, 08a |
| `05b-player-automation` | T5 · P07–P08, next episode and sleep | Base review, 05a, 08a |
| `07b-live-options` | T7 · L02–L03, L05, L07–L08, conditional transport and lifecycle controls | Base review, 07a and applicable hardware evidence |
| `08b-media-tracks` | T8 · M01–M06, audio and caption preferences | Base review, 08a, 04 and verified capabilities |
| `11c-privacy` | T11 · U06, H01–H05, scoped erasure, viewing privacy and favorites | Base review, 11b, 05a |
| `09-library` | T9 · B01–B02, B04–B08, Home and browsing. Consume B03 from T3. | Base review, 03b, 11c |
| `10-guide` | T10 · G01–G04, N01–N03, guide and notifications | Base review, 04, 11c |
| `13b-diagnostics` | T13 · C01–C07, connectivity, freshness, caches and support | Base review, 13a, 06 |
| `12-family` | T12 · F01–F02, enforce protection across all active paths | Approved policy and inventory of integrated consumers |
| `14-playlists` | T14 · S01–S03, independently removable playlist support | Separate approval, stable Xtream, 06, 07a and applicable access rules |

**Foundation gate.** T1 develops against injected ports. T6 binds the verified owner. T11a completes lifecycle safety. Keep incomplete migration paths inactive until the combined foundation passes. Never release a mixture of shared and isolated writes.

**Base gate.** Review the combined first eleven rows through `13a` against plan section 10. Exercise Home → Settings → viewing → A signs out → B imports → A returns. Preserve existing sign-out and essential controls during the transition. Keep incomplete features inaccessible. Recheck every new visual field against copy and reset policies. Measure direct TS or document its limitation.

**Extensions and separate phases.** Track every remaining row. Confirm scope with the owner before release planning. Never count deferred work as delivered. T12 and T14 must remain removable without breaking core settings or Xtream. Recheck access rules whenever a new entry point appears.

## 9. Dispatch and isolation

Release a part only from the latest **approved, verified integration revision** containing its dependencies. Read the direct handoffs and check the actual contracts at that revision. Never build on another agent's unmerged branch. Mark a missing dependency `BLOCKED` and name the missing contract. Do not duplicate the upstream implementation.

Before dispatch, issue a compact assignment using this template.

```text
Part ID, author, reviewer and QA owner
Approved scope, exclusions, plan rows and acceptance criteria
Assigned branch, workspace and approved integration baseline SHA
Direct dependencies, integration SHAs and handoff paths
Owned paths, shared-file reservations and forbidden edits
Contracts consumed and produced, data effects and rollback
Required tests, device evidence and known limitations
Handoff path, approval record and allowed Git operations
First action and conditions requiring a stop
```

Serialize changes to shared files such as `src/main.js`, settings definitions, authentication, routing, storage, player components, shared tests and central documentation. Give each path one writer at a time. Resolve ownership before a new edit. A dependency graph alone cannot prove parallel safety.

Parallel implementation requires explicit owner approval, independent scopes, approved contracts, separate writable workspaces, distinct branches and disjoint file ownership. Never switch another agent's checkout or share a writable directory concurrently. Schedule read-only review against a stable diff. If the baseline advances, recheck affected contracts before integration and request approval for any required Git operation.

## 10. Workflow for each part

1. **Understand.** Verify the assignment, branch, workspace, baseline, dependencies and current files. Trace affected readers, writers, lifecycle hooks, tests and existing behavior.
2. **Assess impact.** Document old and intended behavior, created and modified paths, direct and indirect effects, ownership, migration, failure modes, performance, compatibility and rollback. Identify shared files before editing.
3. **Prove the gap.** For behavioral changes, write and run a focused failing test. Confirm the expected reason. Make the smallest correct change, rerun and refactor with green tests. For evidence-only or documentation work, verify its factual and structural requirements.
4. **Complete the assigned behavior.** Cover the real consumer, persistence and timing, error handling, cancellation, teardown, restoration, navigation, accessibility and tests. Avoid unrelated refactoring or new dependencies. Keep existing tests meaningful.
5. **Verify.** Follow section 11. Compare with the recorded baseline. Investigate unexpected failures before modifying expectations. Record commands, results, limitations and exact revision or working diff.
6. **Obtain independent review.** Supply the baseline-to-candidate diff, including new files, case IDs, contracts, tests and risk areas. Check architecture, privacy, data integrity, performance, accessibility and regression exposure. Record severity, location, consequence, fix and retest. Resolve blocking findings and obtain re-review of changes.
7. **Deliver.** Complete the handoff, inspect staged contents, create scoped local commits under section 15 and confirm the final candidate matches the reviewed and tested changes. If it changed, repeat affected checks. Report the final SHA and request integration approval through the Orchestrator.

Keep all implementation and fixes on the authorized part branch. Small verified commits during development are permitted. A local commit does not close a part or authorize downstream implementation.

## 11. Evidence and regression requirements

Use the current project scripts and plan section 10. Coordinate verification in an approved workspace where the checks cannot modify protected files. Capture the T0 baseline separately. Run focused tests at each behavior change, then applicable contract, integration, architecture and regression suites. Run the full suite for each code delivery and each combined integration candidate. Verify the relevant build in an isolated workspace. For documentation-only changes, verify links, scope, IDs and accuracy without rebuilding an unchanged app.

| Check | Evidence to record |
|---|---|
| Automated | Run `node --test tests/*.test.js` where applicable and the focused commands for existing test files in plan section 10. Record pass, fail, skip and pre-existing failures. Never hide a regression or invent missing tests. |
| Diff and package | Inspect unstaged, staged and complete baseline-to-candidate diffs, including whitespace checks. Inspect build scripts before `npm run build`. It may clean `dist` and `output`. Protect user artifacts. Check bundled templates, IIFE, assets, fonts, styles and paths. |
| Account lifecycle | Test two owners with identical IDs and matching names on different providers, rejected login, interrupted migration and logout, repeated logout, stale timers and writes, expiry immediately before, exactly at and after the deadline, offline expiry, failed purge, independent import and preview expiry. |
| Navigation and layout | Exercise Home return, tab, list, search, filters, Details and focus preservation. Combine high contrast with custom colors, 130% text with density, RTL with mixed content, keyboard with dialogs and panel Back with resume and fullscreen. Verify 100 favorites and 20 open/close cycles. |
| Media | Check startup, mini/fullscreen Live, Home, favorites, channel changes, VOD, series, replay, resume prompts, recovery, retries, sleep versus next episode, hide/restore and document recreation. Watch episode 7 then replay 3. Restore 3 and preserve the furthest episode for Continue. |
| Privacy and resources | Test history disabled with permitted progress, save-neither on final writes, hiding traces, subscriptions, image suppression, cache invalidation, late responses and reset under quota pressure. Check credentials and private data without printing them. Require no sustained growth in listeners, timers, DOM nodes or requests. |
| Physical TV | Only with explicit permission, use isolated accounts and authorized media. Test real remote, pointer, wheel and keyboard separately. For each available Live transport test three channels three times via Home and list paths. Include movie and episode controls. Record model, OS, build, actual transport, retries, first motion, stalls and source loads. |
| Performance | Compare equivalent before/after builds and devices. Measure first open and ten warm repetitions of opening, navigating and saving, including long rows. Report median, worst and misses against the 250 ms visible-feedback target. Measure playback startup separately. |

Label each claim `AUTOMATED`, `SIMULATED`, `BROWSER`, `PHYSICAL_LG`, `UNSUPPORTED` or `UNVERIFIED` with its evidence and limits. Record unavailable checks and the outstanding action. Require hardware proof for device-specific claims. Never log out a real user, modify a TV clock, uninstall the app, erase real data or conduct destructive testing on personal storage.

## 12. Part handoff

Each part author maintains only their assigned handoff at `docs/settings-module/parts/part-<ID>-<slug>.md`. For example, `codex/settings-part-11a-retention` delivers `docs/settings-module/parts/part-11a-retention.md`. Include it in scoped part commits. Make the next engineer productive without the prior conversation.

```markdown
# Part <ID> — <Name>

## Status and provenance
Status at handoff, owner, reviewer, date, branch, approved baseline SHA.
Dependencies, integrated revisions, handoff links and assumptions.

## Scope and outcomes
Assigned and completed case IDs, exclusions and outstanding cases.
Old and new behavior, defaults, effective timing and actual consumers.

## Implementation and contracts
Created and modified paths. Decisions and reasons.
Public APIs, inputs, outputs, errors, events, ownership and disposal.
Data model, revisions, migration, privacy and recovery effects.

## Side effects and integration
Affected screens and services, shared files and compatibility risks.
Required integration order, wiring, feature activation and safe rollback.

## Verification and review
Commands, results, baseline differences, performance and device evidence.
Review findings, fixes, retests, limitations and unresolved risks.

## Next agent
What can be reused, what must remain unchanged and what to verify first.
Remaining work, blockers, next exact step and implementation commit SHAs.
```

Report the final handoff commit SHA separately after committing. Never amend a commit to insert its own hash. The central tracker stores the actual final SHA, review status and integration result. A handoff describes the state at delivery. Later integration status belongs in the tracker.

## 13. Central records and work states

The integration owner is the sole coordinator of the following records under `docs/settings-module/`. Create them only when authorized and maintain them incrementally.

| File | Purpose |
|---|---|
| `README.md` | Entry points, execution rules, current release scope and links |
| `architecture.md` | Approved boundaries, public contracts, storage and lifecycle decisions |
| `dependencies.md` | Directed dependencies, owner assignments, file reservations and concurrency restrictions |
| `decisions.md` | Confirmed decisions, corrections, dated approvals, limits and open questions |
| `progress.md` | Single live record for phase, parts, verification, blockers, risk and next action |
| `integration-report.md` | Approved combinations, evidence, case traceability, limitations and release recommendation |

Use `progress.md` instead of creating a second progress file beside the plan. Link targeted evidence such as `docs/player-settings-qa.md` if present. Assign any shared QA document a single writer.

For each part track ID, author, branch, dependencies, state, baseline SHA, final part SHA, integration SHA, verification status, outstanding risks, blocker and next step. Distinguish completed code from pending review, pending merge and unverified integration.

```text
NOT_STARTED → IN_PROGRESS → IMPLEMENTED → UNDER_REVIEW
UNDER_REVIEW → CHANGES_REQUESTED → IN_PROGRESS
UNDER_REVIEW → VERIFIED → READY_FOR_INTEGRATION → INTEGRATED
BLOCKED or DEFERRED · record the reason, owner and condition for resuming
```

Update tracking after material changes, integrations and before pauses. For central updates, the integration owner must work as an assigned documentation author on a dedicated part branch, with the same Git rules and approval process. Batch related updates. When no documentation branch is authorized, keep a dated pending update in the conversation and reconcile it at the next authorized opportunity. Never edit central files directly on the integration branch. Record the final documentation merge reference in the owner report without initiating another commit solely to record itself.

## 14. Session continuity and context recovery

Before pausing, finish the smallest safe unit if possible. Record completed and incomplete IDs, branch and last verified SHA, staged and unstaged paths, test evidence, unresolved findings, approvals, missing permissions and the next exact action. Save in the assigned handoff if permitted. Otherwise provide a copyable checkpoint to the owner. Leave incomplete work clearly labeled. Never force a commit or clean the workspace to end a session.

On resume, reconcile the last checkpoint with actual local state and approvals. Read only changed plan sections, the relevant tracking rows, applicable contracts, assigned handoff and direct dependencies. If the plan revision changed, assess affected IDs before continuing. Reuse valid evidence. Repeat checks when the code, baseline, platform or requirement changed.

**Resume instruction for a new session**

```text
Resume the AY IPTV Player Settings Module using this execution prompt.
Verify the last checkpoint, authorized scope, workspace, branch, actual
commit and dependency integrations. Preserve unrelated work. Continue
from the next incomplete authorized step. If authority or evidence is
missing, state exactly what is needed and continue independent review.
Do not repeat completed research or restart completed parts.
```

## 15. Git and workspace safety

**These limits apply to every agent, skill, helper, script and automation.** No role inherits permission to perform additional Git operations. Never bypass a limit through an IDE, API, hook, another agent, manual edits to Git metadata or an indirect command.

### Branch model

| Branch | Allowed activity |
|---|---|
| `main` | Protected and owner-controlled. No agent edits, staging, commits, merges, pushes or other operations targeting it. Leave an active `main` checkout untouched. |
| `codex/settings-integration` | Approved aggregation and verification baseline. No direct edits or commits. Only the owner or specifically authorized integration operator may perform an approved incoming merge. |
| `codex/settings-part-<ID>-<slug>` | One assigned author, one part, one isolated workspace based on the approved integration revision. Only scoped file edits, explicit-path staging and ordinary local commits by that author. |
| Any other branch or detached HEAD | No writes. Report the mismatch. Do not switch or repair it yourself. |

The owner selects the starting revision and prepares the integration branch or explicitly authorizes its preparation. A diagram, assignment or proposed branch name does not create a branch. Use the exact part slug from section 8. For example, `codex/settings-part-01-core` and `codex/settings-part-06-account-isolation` each start from the approved integration revision available when released. The second must contain the verified integration of the first. Reserve distinct part IDs for documentation-only or corrective assignments and record the parent package in the tracker.

### Mandatory checks and permitted local writes

1. Use read-only inspection to identify the workspace and active branch. Read-only checks such as branch identification, status, log, show and diff are allowed within the assigned context. If it is `main`, leave it untouched and obtain an appropriate workspace. Do not run project tasks there. Read-only inspection of available files may continue.
2. Before editing, staging and committing, recheck the assigned branch, current HEAD, baseline relationship, worktree, staged and unstaged changes, untracked files and file ownership. Compare against the assignment and previously observed state. Preserve unrelated work. An unexpected branch change, overlapping edits, unrelated staged content or unknown ownership stops writes immediately. Report the conflict without moving, undoing or staging it.
3. Review complete file content and diffs. Stage only reviewed, individually named files owned by this part. Never stage a file containing unrelated hunks. Inspect the entire index and perform whitespace and sensitive-data checks before each commit.
4. The only standing Git write permissions on an authorized part are the following two forms. Replace the placeholders with reviewed paths and a meaningful Conventional Commit message.

```text
git add -- <owned-file-1> <owned-file-2>
git commit -m "feat(settings-core): validate preference definitions"
```

5. Keep commits small, coherent, verified and limited to the assignment. Use `feat`, `fix`, `test`, `refactor` or `docs` as appropriate. Verify the actual resulting commit, changed paths and remaining state. Report unexpected changes. Never assume the index remained private.

Never use bulk staging, directory paths, glob patterns, `git add .`, `git add -A`, `git commit -a`, amend, hook bypasses or history rewriting. Never stage another person's work.

### Operations outside the part assignment

Part workers cannot create, switch, rename or delete branches, add or remove worktrees, fetch, pull, push, merge, rebase, reset, restore, stash, clean, cherry-pick, revert, tag, change Git configuration, create PRs or alter history. No automated branch cleanup. Preserve existing workspaces, generated artifacts and user files.

When an operation beyond local add and commit is needed, identify the authorized operator, exact operation, workspace, source and destination, revisions, impact and reason. Have the owner perform it or explicitly authorize that operation for a designated operator. Keep part authors within their two permitted writes. A setup approval covers only the named setup actions. A merge approval covers only the specified candidate and target. A changed candidate or target requires renewed approval. Silence, role names and approval of the plan confer no additional rights.

## 16. Integration procedure

1. **Check readiness.** A part reaches `READY_FOR_INTEGRATION` only when the assigned acceptance criteria are met, checks pass against baseline, regressions are resolved, independent review is complete, required fixes are verified, the handoff is committed and all intended changes are accounted for. State any remaining release-only verification explicitly.
2. **Request a specific decision.** Send the owner the part ID, branch, baseline, final SHA, current integration SHA, dependency evidence, handoff, test summary, risks, rollback and proposed merge operator. Ask for approval to merge that exact candidate into `codex/settings-integration` only. Do not merge automatically.
3. **Verify the approved combination.** After the owner or designated operator merges, verify actual inclusion, resulting SHA and combined contracts. Run relevant integration checks, architecture checks, full regressions and safe build verification for code changes. Recheck account isolation and affected viewing paths. Distinguish the merge occurring from its verification succeeding.
4. **Control failures.** If a conflict appears, approval no longer matches, or checks fail, stop dependent work. Report the affected files, owner, evidence and recovery options. Do not silently resolve a conflict on the integration branch, undo a merge or modify someone else's branch. Route corrections through an authorized part and repeat review.
5. **Release dependencies.** Only the integration owner can mark `INTEGRATED` after verified success. Record the approved revision, update the dependency graph and send the downstream author the handoff and verified baseline. Continue eligible work until the authorized scope is complete or genuinely blocked.

## 17. Definition of done and final report

Evaluate the **combined integration revision** for the agreed release. Require a real consumer for every delivered setting, independently tested boundaries, preserved user data, verified ownership and expiry, correct appearance import, predictable Back and focus, unchanged unrelated playback, passing regression and build checks, measured performance, resource cleanup and complete documentation. Resolve critical and high-severity findings. Obtain a final independent review of the combined changes.

Block release for data loss, cross-account exposure, expired restoration, access-control bypass, broken Back, failed required checks or missing required hardware evidence. Clearly distinguish a verified software change from a device claim. Do not silently reduce scope to obtain a passing result.

For rollback, disable a faulty consumer safely, cancel previews and preserve confirmed data. Keep identity, expiry and access enforcement active. Use only owner-verified legacy reads before migration activation. After activation require a compatible reader or forward correction. Never restore raw links, revive expired data or downgrade to destructive cleanup. A rollback plan grants no permission to run Git or deployment operations.

Deliver an English integration report and a short Egyptian Arabic owner summary covering scope, features, architecture, completed parts and revisions, files, automated and regression results, performance, physical-device evidence, migration, privacy, review findings, deferred features, remaining risks, rollback and recommended next steps. Include every case in a traceability matrix.

| Case ID | Part | Implementation and consumer | Test / evidence | Verification environment | Result or reason deferred | Integrated SHA |
|---|---|---|---|---|---|---|

Present the verified integration candidate for owner review. **Leave the final merge into `main` to the product owner.** Never push, publish, install, deploy or release without separate explicit authorization. Do not claim any of those actions happened without evidence.

## 18. First response when invoked

Begin Phase Zero. Return a concise Egyptian Arabic coordination brief with the observed baseline, missing inputs, highest-risk verified findings, proposed part order and shared-file conflicts, first eligible assignment, remaining critical decisions and exact permissions needed next. If the owner already supplied a valid approval, apply it within its limits.

Proceed autonomously inside approved scope. Keep progress reports short and evidence-based. At each pause, state what is complete, what remains blocked and the next safe action. Never turn a pending approval into implied consent.
