# Parts 33–35 · Artwork requests and manual webOS seeking

**IMPLEMENTED** · The Orchestrator owns assembly in `parts/35-playback-fixes` on `codex/app-style-fix-35-playback-fixes`. This record captures the inputs. The exact combined SHA, independent final review and test disposition are recorded after commit in the local tracker `/Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/PROGRESS.md` and its linked QA report. The owner approved targeted fixes, parallel authors, tests, review and local commits. Integration, release and deployment require separate decisions.

## Inputs and ownership

Both worktrees started from `ffb6875cd1812633633f578a37196cc7d420a99c` on `codex/app-style-integration`. The original branches preserve the full author histories. The coordinator uses Part 33 as parent and copies the three disjoint Part 34 files byte for byte. No settings, persistence schema, build flag, permission or dependency changes.

### Part 33 · Artwork

Owner `image_fix_author` in `parts/33-artwork`, branch `codex/app-style-fix-33-artwork`. Initial `7c677b6394751f0f5192483bc8bf65202eec1926`, reviewed revision `bae276421255444f33e7b73c4c550b06e08f5222`. Independent reviewer `image_fix_review`.

- A1. Repeated HTTP 400 responses on LG came from one public thumbnail. [Wikimedia's production sizes](https://www.mediawiki.org/wiki/Common_thumbnail_sizes) support 1280 instead of the supplied 1200. `ArtworkRequest` changes only direct, recognized, unsigned Wikimedia thumbnail paths at request time. The underlying item is preserved. ImageCache, RecentCard, HomeArtworkStorage and legacy MediaDetailsPage use the rule.
- A2. ImageCache limits eligible confirmed 404 and 410 responses and recognized thumbnail 400s to 32 in-memory entries with a 60-second lifetime. Redirects, network failures, 429 and 5xx responses can retry. Generic native image delivery still supports providers with different CORS behavior. An unavailable source remains unavailable.
- A3. Independent review requested two P2 changes in ImageCache and LiveTVPage. A guarded observer token covers recycled Live rows without enabling reuse of decoded logos across pages. Paired numeric fingerprints distinguish the two colliding URLs from the probe. They retain no source text and can theoretically collide. A stale observer cannot apply a late response to a replacement account.
- Automated tests in ImageCache, RecentCard, HomeArtworkCache, LiveArtwork and MediaDetails cover the changed paths. Failing checks preceded both revisions. All 70 author-selected cases passed on the reviewed revision, including the new observer, ownership and collision cases. Independent re-review approved it.

### Part 34 · Manual seek

Owner `seek_fix_author` in `parts/34-seek`, branch `codex/app-style-fix-34-seek`. Initial `fb4fe8ed497e0762d9e6efaa6feec28e8728a99f`, intermediate `8c0e017fd8f7b56ce7fa3a322b5e8f5b9a9488a2`, subsequent `0ebe0cc604b9773d1a248f4cd1830a8025140c10`, reviewed revision `9509f84060047424bcb5c33195a7c20eb89662db`. Independent reviewer `seek_fix_review`. Owned paths are `src/components/VideoPlayer/VideoPlayer.js`, `src/pages/player/PlayerPage.js` and `tests/PlayerPage.test.js`.

- S1. LG accepted one requested step per event. On one moving VOD the first advancing sample differed from the requested target by up to 4.95 seconds. Paused seeks reached their target. Decoder, transport and source timing remain possible contributors. The synthetic model exercises this observation without assigning a root cause to the device.
- S2. For manual HTTP(S) webOS VOD seeks, pause active playback, assign the requested position once, and normally resume on matching seek completion with sufficient data. Allow 0.25 seconds for rounding. The five-second fallback bounds the internal pause if native events are missing. It may add latency and cannot guarantee landing accuracy. No fixed time offset, live change or automatic restoration change. A paused user stays paused.
- S3. Review requested changes for lost progress after missing seek events, stale end events and history Back during teardown. Additional cases cover a displaced clock at readiness and repeated paused keys. Keep the recovery target separate from watched progress and cancel replay independently. Unconfirmed paused targets are recovery-only until a matching event or subsequent clock movement.
- S4. The second review identified two P2 stall risks after the fallback. A forward jump could look like sustained playback, and a clock change without frame data could leave monitoring disarmed. Rebase on the jump and retain the existing bounded grace or retry if no fresh timer was armed. The next review found a P2 risk when a late seek completion followed a stale clock tick. Restart monitoring from the landed position and retain the recovery target across brief pre-seek drift. Five further checks cover the order of seek completion and clock updates, a missing event, a decoder frozen at its new position and subsequent sustained playback. All 232 author-selected checks passed on the reviewed revision, including explicit pause, Back, sleep, backgrounding, account and source changes, failure, native end, pointer and repeated keys. Independent re-review approved it.

## Part 35 · Combined gate

Compare all fourteen author paths to the exact source commits. Run scoped Node checks and one isolated production build from the new archive. Exercise image and timecoded playback fixtures in an offline browser. Verify retained dist and IPK hashes, clean worktrees and independent review against the combined SHA. Record follow-ups in the external report. Prior full-suite and layout evidence applies only to the baseline. Usage and monetary cost were unavailable.

Rollback before integration is to withhold this candidate. The compatible baseline can read the same stored data. No data migration is needed. Physical decoder timing, speaker output, native input, real image transport and latency on the revised code remain **UNVERIFIED**. This candidate does not authorize a protected branch change or device installation.

### Part 35 follow-up · Rapid reversal during a native seek

The initial assembly `b5c3ac04a27f86bc3017b81cf7366eca8d1f6d8d` passed its independent code review and selected Node checks. Browser acceptance stayed open because a same-turn Right, Right, Left burst left the media element seeking after the five-second pause was released. A standalone video element reproduced the stall with tightly spaced writes to A, B and A. No LG reproduction is claimed for this timing case.

Part 34 author `seek_fix_author` supplied the independently reviewed revision `b1c516a1ea44e4b6e15089432f4da5b1bdd73d68` on the same branch. This update copies only VideoPlayer and the corresponding PlayerPage tests byte for byte. The first manual webOS VOD seek is immediate. Subsequent overlapping inputs in the same turn accumulate into a final target, avoiding a redundant write when it matches the first one. Explicit Pause preserves the new target without authorizing replay. The scoped follow-up tests include reversals, different step sizes, pointer input, cancellation, teardown and the duration boundary.

The external report records the final combined SHA, exact review and verification. Use the previously verified artwork results after checking the eleven unchanged paths. Rerun playback checks, the affected production build, the burst regression and timecoded browser cases. The prior approval of the first assembly does not cover this change. Protected branches and package files remain outside this work.
