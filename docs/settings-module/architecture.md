# Settings architecture

## Boundaries

T1 defines settings preferences, storage contracts and injected adapters. T6 binds authenticated identity to owner-scoped data and playback references. T11a supplies lifecycle deadlines, expiry, purge and visual-copy contracts. Production activation is a separate combined gate; incomplete migration or mixed shared/scoped writes must remain inactive.

The settings surface consumes shared definitions and committed values. Current-item playback overrides remain temporary unless an eligible default is explicitly saved. Keep the existing video element, source, position and pause state when opening or navigating settings. Live transport preferences do not rewrite movie, episode or catch-up URLs. The production App must not compose the synthetic scope.

## Identity and storage

A verified account binding captures opaque owner, style and source IDs plus generation and activation identity. Scope eligibility must be checked around asynchronous work and on reads/writes. Migration only retires legacy values when ownership is proven and exact originals remain unchanged. Unknown schemas, failed reads, ambiguous ownership and interrupted journals block unsafe writes or access; they do not authorize broad deletion.

Playback history stores owner/source and validated media identifiers, not reusable raw links. Reconstruct playback references in memory under the current verified connection. Persisted artwork links, path/search inputs and unbounded display text are excluded from scoped records.

## Retention and appearance

Explicit confirmed sign-out starts an absolute 336-hour local deadline. Cancel is the default confirmation choice. A verified return before expiry restores only the matching owner's retained state. At or after expiry, access is denied and scoped deletion resumes safely; inability to purge is reported as incomplete. Account activity, connectivity failure or failed login cannot extend a deadline.

Anonymous appearance transfer is restricted to reviewed visual allowlist values. Preview creates no copy; importing rechecks donor validity and recipient identity at commit and creates an independent recipient-owned record. Never copy identity, provider details, content, history, playback, privacy controls, PINs or deadlines.

## Evidence limits

Synthetic tests and isolated builds do not establish cross-document race safety, physical storage durability, hardware-backed protection, LG performance or physical-device behavior. Keep production lifecycle activation gated until the combined foundation and required device evidence are reviewed.
