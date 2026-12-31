# 09 · Quick Browse timeline

UNDER_REVIEW · 27 December 2026. Orchestrator, independent review pending. Branch codex/app-style-part-09-timeline at /Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/09-timeline, base cb8bc3d76e30f3b2b8838eadee4891c3c2204976. Verified clean start and direct handoffs [07](part-07-live.md) and [08](part-08-guide.md). AS-C02, X09, X11 through X14. Only Live page, viewport view and own tests. No new transport. First tests for visible-only projection, time navigation and guide fallback.

## Usage and lifetime

LiveTVPage creates LiveTimeline from LiveTimeline.js before first list mount only for Quick Browse, Channel mode and family-aware Xtream. _verifiedLive requires a fresh admitted catalogue. _canShowTimeline disallows Live family locks, unverified, fullscreen, pending tune, stale scope and background states. Without a viewport the prior selected channel summary and explicit full guide remain available. Guide Off and Now and next never create the timeline. No fabricated titles or account data. Live CSS imports live-timeline.css via livetv.css. No stored values or change to media transport.

Logical forward from a channel enters a program. Further steps move by program and shift the local two-hour window. Logical back moves to the previous program or channel. Back drops the time cursor. OK on a program or pointer click opens the channel guide and its existing explicit archive actions. Only normal channel activation tunes. Existing LiveGuide owns short request authorization and cancellation, with at most eight intersecting rows. LiveTimeline owns visible lanes including buffer shells, removes lanes on VirtualList disposal and cancels its scroll frame on destroy. All time inputs in milliseconds, corrected by LiveGuide. Time movement never calls the transport. Empty lists use the compact option, partial lists show unavailable rows. Roll back by withholding the timeline caller.

## Evidence

AUTOMATED. Missing module failed first, then visible intersection, time clipping, permission and cursor cases passed. First full run 731/731. BROWSER. Synthetic Chromium with 1,800 channels and partial listings found wheel focus detached after 7,000 px. Reproduced as failing fifth test and fixed viewport reconciliation. Focused Live and Guide tests passed 68/68. Repeat English 100% and Arabic 130% showed in-frame focus before and after scrolling, one idle video, 10–13 English and 8–11 Arabic mounted rows, 0 program cells after background. Guide Off and Now and next had no timeline. No hardware or real provider evidence. Parent model, no escalation, usage unknown. Next check exact scoped archive and request independent review before combining.

### Independent review corrections

live_review, gpt-6.2-sol high, no escalation, usage unknown. CHANGES_REQUESTED at 1b1f56a. Overlapping intervals could trap right-arrow movement and a partially clipped pointer row could lose short data on focus. Two red tests now pass. Skip fully covered intervals and align the cursor with the uncovered start. Validate program presence and current row before moving focus, then use the explicitly requested full guide with its own admission. Live and Guide checks passed 70/70. Next run exact archive and independent review.
