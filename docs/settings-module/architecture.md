# Settings architecture

## Boundaries

T1 defines preferences, ports and adapters. T6 binds authenticated identity to owner-scoped data and playback references. T11a supplies lifecycle deadlines, expiry, purge and visual-copy contracts. The default app preserves legacy appearance and account behavior. `VITE_SETTINGS_MODULE=1` activates scoped Settings and retention. `VITE_SETTINGS_PLAYLISTS=1` adds the independent playlist feature when used with the module flag. Once a scoped marker exists, the module flag must stay enabled to preserve a compatible reader.

Settings and Quick Settings consume shared definitions and committed values. Current-item playback overrides remain temporary unless an eligible default is explicitly saved. Opening or navigating Settings preserves the existing video node, source, position and pause state in software tests. Live transport preferences do not rewrite movie, episode or catch-up URLs.

## Identity and storage

A verified account binding captures opaque owner, style and source IDs plus generation and activation identity. Scope eligibility is checked around asynchronous work and on reads and writes. Migration retires legacy values only when ownership is proven and exact originals remain unchanged. Unknown schemas, failed reads, ambiguous ownership and interrupted journals block unsafe writes or access. They do not authorize broad deletion.

Playback history stores owner/source and validated media identifiers, not reusable raw links. Playback references are reconstructed in memory under the current verified connection. Persisted artwork links, path/search inputs and unbounded display text are excluded from scoped records.

## Retention and appearance

Confirmed sign-out starts an absolute 336-hour local deadline. Cancel is the default. A verified return before expiry restores only the matching owner's retained state. At or after expiry, access is denied and scoped deletion resumes safely. A failed purge is reported as incomplete.

Appearance transfer is restricted to the reviewed visual allowlist. Preview creates no copy. Import rechecks donor validity and recipient identity at commit and creates an independent recipient-owned record. Identity, provider details, content, history, playback, privacy controls, PINs and deadlines are excluded.

## Appearance and conditional consumers

A01 currently offers dark and black. Light mode is withheld pending artwork and input verification. A05 is System only, with no extra packaged face approved for selection. B03 shares VirtualList metrics and applies density caps at larger text sizes. L01–L03 implement next-load Live policy, source/channel exceptions and one eligible alternate attempt. L08's conservative HLS hint remains withheld without multivariant hardware evidence. M01–M07 are gated by actual media APIs and metadata. G04 shows catch-up only for verified permission, duration and window, using a separate route that does not enter ordinary Live history. F01 lets the owner manually lock selected channels, movies, series and groups. The app does not classify content as adult.

## Combined evidence and limits

Candidate `ef1d0101ccacc86c17e8afe748465e6a59146e56` contains T0–T14 plus corrections 06a and 06b. All 599 Node tests and three isolated builds passed. A synthetic post-upgrade browser run preserved the same encrypted envelope and a verified watch while ambiguous legacy favorites remained quarantined and invisible. Browser and synthetic tests do not establish physical storage durability, hardware-backed protection, LG rendering, provider behavior or real account recovery. Direct MPEG-TS, HLS rate effect, actual track actions, cross-document atomicity and power-loss durability remain unverified. See the [integration report](integration-report.md) for evidence and cases.
