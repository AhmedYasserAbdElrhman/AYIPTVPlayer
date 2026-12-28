# Part 14 — Playlists

## Status and provenance

Author candidate on `codex/settings-part-14-playlists`, based on `a70c1ff7e43f1318d58cb210020458086d632831`. Author `playlist_author`, gpt-6.2-sol medium. Assigned reviewer `playlist_review`, gpt-6.2-sol high. No model escalation. Usage unavailable. The independent T12 review and the post-Family synthetic Xtream regression precede this part.

### Pause checkpoint · changes requested

The owner paused Part 14. Code candidate `386c40925d2a7e8f427944606ba9c1a8ca8d0e3c` remains based on integration `a70c1ff7e43f1318d58cb210020458086d632831`. Independent review was interrupted at the pause. Approval is pending.

The Orchestrator verified 547/547 Node tests and all three isolated Vite builds, each with 12 templates. The synthetic desktop source picker passed 15/15 hit targets in English and 15/15 in Arabic using simulated History and memory storage. The checks used no network.

The preliminary review found that playlist mini-player CH± reaches `_switchChannel` and enters fullscreen without updating page state or History through `_goFullscreen`. See [CH± dispatch](../../../src/pages/livetv/LiveTVPage.js#L1424) and [channel switching](../../../src/pages/livetv/LiveTVPage.js#L1262). The [Back watcher](../../../src/pages/livetv/LiveTVPage.js#L1314) and [paired Back guard](../../../src/pages/livetv/LiveTVPage.js#L1370) depend on `_liveSession`, which playlist playback does not receive.

After the owner resumes work, reproduce CH± and Back, add regression tests, and fix the shared playlist navigation path. Complete the storage and Family review on the exact revised candidate and retest before integration.

### Navigation correction · independent review pending

After the owner resumed work, the author reproduced three failures on the paused candidate. Playlist CH± now keeps the existing mini or fullscreen presentation. The playlist page uses the same Back pairing as scoped Xtream. Fullscreen Back returns to mini, and mini Back closes the search editor or stops playback before leaving Live.

The corrective candidate passed 145/145 focused tests and 550/550 full Node tests with zero failures, cancellations or skips. The simulated cases cover both directions from mini, a channel change while fullscreen, native key-first and pop-first Back, search dismissal and stopping playback before leaving Live. The earlier isolated builds and desktop source-picker checks apply to the prior code candidate only.

### Storage, import and visibility corrections · independent re-review pending

The Orchestrator verified the prior candidate `cf10e2f8d4240797ae45b7d9dd4ccce02c65a15d` with 550/550 Node tests and all three isolated Vite builds. Independent review approved CH± and Back and requested five further fixes.

- Logout verifies the owner and Xtream source envelope, then scrubs sealed addresses and recovery independently of playback and viewing validation. It retains valid favorites and history, drops damaged viewing entries, and preserves the owner-scoped removal and expiry paths.
- Source writes reconcile a transient readback failure before reporting success or changing the active source. A persistent readback failure blocks that owner activation's playlist access. Once storage can confirm the attempted bytes, the registry restores the previous record. If the observed bytes have changed, the registry leaves them alone. Any unresolved write across process or account activation boundaries remains subject to the existing storage lifecycle and cross-document limitations.
- The default Live screen handles old numeric favorite IDs. Initial playlist catalogue loads interrupted by hide retry on foreground while the source is eligible, and retain the opening channel intent.
- The parser rejects literal fragments, including empty fragments. It recognizes aliases with canonical host, port and dot paths, unreserved path escapes and an empty query delimiter. Playback uses the user's validated URL.

Six regressions reproduced the five findings before correction. The corrected candidate passed 190/190 focused tests and 557/557 full Node tests with zero failures, cancellations or skips. The focused sweep included playlist import and source isolation, Settings, account retention and isolation, Family, viewing privacy, Live and VideoPlayer.

### Indeterminate storage outcomes and canonical channel identity

The Orchestrator verified `08445ccdfc3b0c42e4e9018e536c23d0e9ab6bcc` with 557/557 Node tests, all three isolated builds, and 15/15 simulated desktop source-picker hits in each of English and Arabic. Re-review accepted the five one-document fixes and requested accurate write outcomes across reopen and stable identity across equivalent paths.

When a confirmed write cannot be read back, Settings reports an indeterminate result and asks the user to check Sources or Privacy before retrying. The current registry restricts playlist access until it reloads the verified owner's durable state. A reopened app reads that same durable state. Same-document recovery publishes the normal source lifecycle update and rearms subscription expiry. Recovery never rewrites previously read bytes, so it cannot undo a persisted removal or restore addresses scrubbed by logout. A normal failure with a known outcome keeps its existing failure state.

The channel-ID hash and address deduplication use the same canonical path. Equivalent encodings keep the same favorites, history and Family target through refresh. The decoder still receives the validated address spelling from the list.

Four regression cases failed before the correction. The corrected candidate passed 194/194 focused and 561/561 full Node tests with zero failures, cancellations or skips. Additional checks cover localized pending guidance, persisted source and viewing removal, sign-out during quarantine, and an actual Family lock across an equivalent URL refresh.

### Pending suspension marker and authenticated fallback

The Orchestrator verified `5f4c4d87d63863ed39c1f25bac5070b435ed3481` with 561/561 Node tests and all three isolated builds. Re-review accepted the preceding corrections and reproduced two visibility issues while a playlist suspension write had an indeterminate outcome.

Foreground recovery now resolves the pending playlist record before clearing the prior suspension marker. The captured visibility revision and authenticated session guard both the read and its completion. A second hide or owner teardown prevents the older foreground event from clearing the marker or mounting Home. If the playlist remains quarantined and the Live page was destroyed, the foreground event mounts authenticated Home. When storage becomes readable while the app is visible, recovery through either foreground or Sources clears the old marker before returning to playlist browsing.

The two reported failures and the adjacent Sources recovery case reproduced before correction. Regression tests exercise the real App visibility handlers with synthetic storage and controlled decryption, including same-session document recreation, ongoing denial, a second hide and logout. The corrected candidate passed 218/218 focused and 564/564 full Node tests with zero failures, cancellations or skips.

## Scope and outcomes

| Case | Behavior |
| --- | --- |
| S01 · Add a list | An authenticated Settings visit accepts an explicit HTTPS address. The app reads a bounded UTF-8 stream, then shows valid, rejected and group counts. Cancel discards the request and preview. Saving adds a source slot and leaves the current source active. |
| S02 · Choose source | A second confirmed action activates Xtream or one available playlist. Home presents that source's catalogue and viewing data. A playlist supports Live with literal imported playback addresses. Source switching stops the old decoder and invalidates old request, navigation, catalogue, guide and image work. |
| S03 · Manage list | Refresh stages a complete replacement and retains the last good list on read, parse or save failure. Stable channel identities keep favorites and viewing records for retained channels. Removal displays the number of affected favorites and viewing records and returns to Xtream when removing the active list. |

## Implementation and contracts

- [Parser](../../../src/sources/PlaylistParser.js) recognizes extended channel lists with at least two independent addresses. It handles a BOM, split UTF-8 input, quoted attribute commas, Arabic names, groups and trusted relative addresses. It rejects single-presentation HLS indicators, positive-duration EXTINF segments, executable directives, ambiguous entries and duplicate conflicting identities. The fetch adapter forbids redirects, skips browser cache, omits credentials and referrers, and classifies unreadable HTTPS/CORS responses. It aborts pending reads on timeout, Back, hide or teardown.
- [Source registry](../../../src/sources/SourceRegistry.js) binds one versioned slot to the verified owner and Xtream account source. Playlist IDs are opaque. Channel IDs derive from the TV guide ID, HTTPS origin and path, and stay stable across order, display name and query rotations. A path or guide ID change can produce a new channel identity. Same-address duplicate entries contribute to the rejected count. Existing favorite and history IDs from other sources never participate in reconciliation.
- [Storage](../../../src/integrations/settings/PlaylistStorage.js) keeps playback and import addresses in authenticated encrypted chunks through the existing owner protection adapter. Each chunk binds owner, Xtream identity, playlist ID and its position within a single seal. The storage record contains sealed chunks, opaque source and channel references, selection, timestamps and bounded viewing state. Preferences, history, reports, labels and logs do not store raw addresses. Logout strips the sealed chunks and recovery while retaining opaque viewing references until account expiry. Returning eligible owners may provide the same HTTPS origin and path again, with an updated query, to restore matching records. Immediate U06 and expiry purge the entire owner slot.
- [Composition](../../../src/main.js) and [retained account scope](../../../src/services/RetainedAccountScope.js) activate the phase only when both scoped Settings and playlists are enabled. Settings receives a narrow management interface. Imported sources stay separate from the Xtream catalogue and provider transport policy. Home lists source-scoped favorites and history. Live list, Home entry, CH±, foreground return and decoder retry check the selected source before opening its validated address. Playlist sessions have no provider guide, catch-up, movies, series or output rewrite. Recognizable direct MPEG-TS stays gated by the existing device evidence condition.
- [Family](../../../src/services/ContentAccess.js) reuses the owner's PIN, recovery verifier and persistent attempt counter. Playlist item and group locks have source-specific keys. The existing masking, grant deadline, active lease and hide revoke rules apply. Activation, refresh, adoption and removal require fresh parental management proof while enabled. [Privacy controls](../../../src/pages/settings/PrivacyControls.js) operate on the active source. H01 controls recording and recovery, and H04 hides recent cards. The single-use recovery intent contains only IDs and times, binds the authenticated activation and expires at 30 minutes or the sleep deadline.
- [Settings](../../../src/pages/settings/PlaylistControls.js) uses the existing History-backed picker and supplies English and Arabic labels and error guidance. The input, check, preview, activation, refresh and removal steps expose distinct actions. The input is transient. The picker supports pointer and remote entry with the TV keyboard.

## Side effects and integration

Default source is Xtream. Both flags are required for playlist activation. For an isolated combined build set `VITE_SETTINGS_MODULE=1 VITE_SETTINGS_PLAYLISTS=1` for `npm run build`. The ordinary default package and Settings-only build keep their existing entry paths. No dependency or Settings preference schema change is required. For rollback, omit `VITE_SETTINGS_PLAYLISTS`. Xtream remains active, and scoped logout, expiry and erasure continue to handle any previously saved playlist slot.

The limits of three saved lists, 512 KiB of incoming data, 12,000 lines, 8,192 characters per line, 3,000 entries and 12 seconds are provisional. Encryption and Web Storage quotas can reject a save. The current source remains available on such a failure. A locked list cannot be replaced by re-entering an arbitrary address. A corrupted or unreadable saved list remains available for deliberate removal.

## Verification and review

**AUTOMATED · Node v20.12.2.** Focused red/green evidence covered the absent parser/registry, positive EXTINF durations, compound Family and lifecycle behavior, Arabic Settings activation, viewing deletion and repeated stream addresses. The first full suite exposed an adapter import direction violation. The storage adapter was moved inside the existing Settings integration boundary. The final author runs passed 91/91 focused tests and 547/547 full tests with no failures, skips or cancellations.

```sh
node --test tests/PlaylistImport.test.js tests/SourceIsolation.test.js tests/SettingsArchitecture.test.js tests/ContentAccess.test.js tests/LiveEntryPoints.test.js tests/LiveTVRecovery.test.js
node --test tests/*.test.js
git --no-optional-locks diff --cached --check
```

**SIMULATED.** Local synthetic fixtures cover bounded fetch and parse cancellation, redirects and CORS policy, Arabic text, stable duplicate guide IDs, late responses, source and owner collisions, protected reattachment, source-local PIN grants and shared credentials, proof expiry during refresh, Home/Live source model, literal Live tuning, H01, exact activation recovery, scoped record removal, logout, U06 and the 14-day boundary with a different owner active.

**UNVERIFIED.** The assigned reviewer and Orchestrator own independent review and isolated builds for the exact candidate. Physical LG remote/keyboard, parser limits on hardware, provider CORS compatibility, device-specific transports and cross-document storage atomicity remain unverified. No provider, real account data or TV was used.

## Next agent

The author verified the suspension-marker and foreground fallback corrections with the focused and full Node suites and inspected scope, whitespace and sensitive paths. Next, independently re-review the exact candidate, repeat all three isolated builds and retest before integration.
