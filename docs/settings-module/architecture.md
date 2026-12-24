# Settings architecture

## Boundaries

T1 defines settings preferences, storage contracts and injected adapters. T6 binds authenticated identity to owner-scoped data and playback references. T11a supplies lifecycle deadlines, expiry, purge and visual-copy contracts. The combined production gate remains inactive pending physical LG validation.

The settings surface consumes shared definitions and committed values. Current-item playback overrides remain temporary unless an eligible default is explicitly saved. Keep the existing video element, source, position and pause state when opening or navigating settings. Live transport preferences do not rewrite movie, episode or catch-up URLs. The production App does not compose the synthetic scope.

## Identity and storage

A verified account binding captures opaque owner, style and source IDs plus generation and activation identity. Scope eligibility is checked around asynchronous work and on reads and writes. Migration retires legacy values only when ownership is proven and exact originals remain unchanged. Unknown schemas, failed reads, ambiguous ownership and interrupted journals block unsafe writes or access; they do not authorize broad deletion.

Playback history stores owner/source and validated media identifiers, not reusable raw links. Reconstruct playback references in memory under the current verified connection. Persisted artwork links, path/search inputs and unbounded display text are excluded from scoped records.

## Retention and appearance

Explicit confirmed sign-out starts an absolute 336-hour local deadline; Cancel is the default confirmation choice. A verified return before expiry restores only the matching owner's retained state. At or after expiry, access is denied and scoped deletion resumes safely; inability to purge is reported as incomplete. Account activity, connectivity failure or failed login cannot extend a deadline.

Anonymous appearance transfer is restricted to reviewed visual allowlist values. Preview creates no copy; importing rechecks donor validity and recipient identity at commit and creates an independent recipient-owned record. Never copy identity, provider details, content, history, playback, privacy controls, PINs or deadlines.

## Combined base evidence

Integrated T0–T13a passed the recorded full suite (337 tests, zero skips) and isolated Vite builds for each code candidate and the combined gate. Browser evidence used the real SettingsPage and adapter in isolated headless Chrome; it does not establish paint timing or device behavior. The combined gate was simulated with App A → B copy → A, HLS admission/retries and lifecycle paths. There is no sustained HLS or direct-TS proof.

## Family protection and current integrated evidence

F01 is off by default. Manual Lock/Unlock applies to channels, movies, series and categories. Automatic adult classification is deferred. Locked cards show a generic presentation without title, details or artwork in every path. A per-account four-digit PIN is activated with a one-time Recovery Code displayed separately. Five incorrect attempts block entry for five minutes. Changing or removing protection requires the PIN or Recovery Code; there is no master PIN or reset/style bypass.

F02 grants memory-only access to the selected item for 15 minutes after PIN entry. A category grant covers only the selected item. Ongoing playback, including pause, seek and reconnect, continues after timeout. The approved series option B covers following episodes in the same uninterrupted viewing session during the window; it expires when leaving the series after the window. Another locked item requires a PIN. Hiding the app or sending it to the background, changing accounts or signing out revokes grants. T14 must enforce these same rules.

At the current baseline, T0–T13b are integrated. T12 policy is approved; integrated consumer inventory and implementation are next. The full suite passed 492 tests with zero failures and zero skips; default and scoped isolated builds passed. A synthetic local Xtream run covered 331/331 focused admission, account, restore and network regressions, plus the 492-test full suite. Twelve templates passed both builds. Default/scoped JavaScript bundle sizes were 502080/502040 bytes. Repeat the focused 331-case regression after T12 and before T14.

## Evidence limits

Synthetic tests, isolated builds and browser measurements do not establish physical storage durability, hardware-backed protection, LG performance or device behavior. Real track actions, Light/custom font behavior, LG key durability, remote input and decoder behavior remain unverified. Keep release blocked until required physical-device evidence is reviewed.
