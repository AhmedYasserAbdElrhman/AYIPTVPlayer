# Settings decisions and open questions

## Confirmed product constraints

- D1/D2: Full Settings from Home and Quick Settings during playback share definitions and committed values. Panel use preserves active playback. Current-item overrides remain temporary unless an eligible default is explicitly saved. Auto, HLS and verified direct MPEG-TS apply to Xtream Live; VOD and catch-up links are not rewritten. Track controls appear only when source, player and device support the action.
- D3: Owner-scoped retention and appearance transfer. Confirmed sign-out starts a 336-hour absolute local deadline, defaults to Cancel, removes reusable credentials and blocks stale work. Restore matching owners only before expiry; resume scoped expiry cleanup on launch, foreground and affected access. Copy only validated visual allowlist values after donor and recipient rechecks. Preview alone creates no copy.
- Reference device: LG 43UQ80006LD, webOS 7.6.0, 1920 × 1080. Preserve current build targets.

## Base checkpoint evidence

The integrated T0–T13a gate passed 337 full tests with zero skips. Each code candidate and the combined gate had an isolated Vite build. Independent exact reviews and integration retests preceded fast-forward-only integration. The recorded combined simulation covered App A → B copy → A and HLS admission/retries; there is no sustained HLS or direct-TS proof. Browser measurements used isolated headless Chrome with the real SettingsPage and adapter, memory storage and forced layout; they make no paint or device claim. Performance was below 250 ms in reported samples, with 10 DOM nodes remaining after each language's first and final teardown. Light mode, extra packaged font selection, real track actions, LG key durability, remote behavior and decoder behavior remain unverified.

An initial 11b orchestrator run stalled in its Node parent and was ended; a 159-test subset ran, followed by clean full ordinary and concurrency-4 runs and combined 335-test reruns. The cause is unknown. This is recorded as a resolved verification interruption, not as evidence of a product defect.

## Approved family-protection policy (recorded 2026-12-24)

- F01 is off by default. The owner can manually lock selected channels, movies, series and groups. The app does no adult-content classification.
- All locked paths use a generic card with no title, details or artwork.
- Each account uses a four-digit PIN. Activation displays a separate one-time Recovery Code. Five wrong PIN attempts block attempts for five minutes.
- PIN or Recovery Code is required to change or remove protection. No master credential, reset path or style bypass is allowed.
- F02 grants memory-only access to the selected item for 15 minutes from PIN entry. Category access covers only the selected item. Existing playback, including pause, seek and reconnect, continues through timeout.
- Option B allows following episodes in the same uninterrupted series viewing session after 15 minutes; the grant expires on leaving the series after the window. A different locked item requires a PIN.
- Hiding the app or sending it to the background, changing accounts or signing out revokes grants. T14 applies the same rules.

## Open boundaries

- T14 playlist support is integrated after stable Xtream and the post-T12 regression. Its source activation is opt-in.
- Physical LG lifecycle, performance, remote input, actual track actions and playback behavior remain unverified. Direct MPEG-TS is not proven.
- Cross-document races, actual power-loss durability and hardware-backed protection remain unverified.

## Execution authority

The owner granted standing local authority through eligible parts, including T14 after its prerequisite; local integration is authorized only for independently reviewed candidates with exact integration retests. This does not authorize main, pushes, deployment, hardware activity or real-account use. T12 policy and consumer implementation are integrated at the final candidate.


## Final integration facts

The reviewed software candidate is `ef1d0101ccacc86c17e8afe748465e6a59146e56`. All 599 Node tests passed on Node v20.12.2 with no failures, skips, cancellations or TODOs. Three isolated Vite 6.4.1 builds passed using npm 10.5.0. Final review approved the exact combined candidate. Headless browser tests used synthetic data and do not establish TV or real-account outcomes.

A01 offers dark and black only because Light mode has not been verified across artwork and input surfaces. A05 is System only with no approved extra packaged font. L08 stays withheld without multivariant HLS hardware evidence. M01–M07 are capability-gated and actual LG track switching/rendering remains unverified. G04 exposes a separate catch-up route only when provider permission, duration and window are verified. Catch-up does not enter ordinary Live history. F01 is manual owner-selected locking for channels, movies, series and groups. The app does no adult-content classification. Playlist behavior remains opt-in and the default source stays Xtream. Upgrade quarantines ambiguous or unsupported shared records without deleting them; unknown real account state cannot be inferred from synthetic recovery checks.

Owner review is the next action. Physical LG evidence remains required for device claims and release readiness. No final merge to `main`, push, installation, deployment or release is included or reported.
