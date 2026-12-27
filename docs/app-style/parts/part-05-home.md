# 05 · Home

UNDER_REVIEW · 27 December 2026. Author home. Independent reviewer review, pending. Branch codex/app-style-part-05-home at /Users/ahmadyasser/Documents/AYIPTVPlayer-app-style/parts/05-home from 1855d79744b06f1dec7e6831c0a57f62fbb70b8e. Model, effort and measured usage unknown. No model escalation.

Owner approved local implementation, isolated commits and synthetic QA. Checked branch, ancestry, clean state, reservation and direct dependencies [02](part-02-picker.md), [03](part-03-composition.md), [04](part-04-primitives.md). Read all three Home boards. Reserved src/pages/home, own tests and this handoff. Keep capability off until Part 10. No changes to shared files, deployment, accounts or hardware.

AS-A01, AS-B01 and AS-C01 pending. Next trace existing Home behavior and write failing consumer tests. Withhold capability for rollback and retain stored values.

AUTOMATED RED milestone · Node 20.12.2. Existing HomePage, HomeCatalogue and HomeArtworkCache suites passed 38/38. In tests/HomeStyles.test.js seven new mounted controller cases failed on missing styled views and legacy mount passed. Next implement views, guarded artwork, mirrored focus, and stable return anchors.

## Recovery handoff

Original worker stopped on a workspace credit error. Orchestrator accepted ownership of the exact working copy. Verified branch, HEAD, status and reservations. No staged changes. No other author is editing these files. HomeStyles.test.js, HomeStyles.js and home.js contain partial logic. Two failures reproduced for returning to saved cards and late episodes. Next implement anchors, scoped CSS and browser checks.

## Controller and view handoff

Orchestrator completed both red return cases. Episode cards deliberately use an empty itemId, so the stable anchor falls back to newSeriesId. The next feed resolves the original ID unless remote input supersedes it. HomeStyles.js and home-styles.css through home.css rearrange the existing elements and keep the same Home controller for the three styles. Home rail and Cinematic share featuredContent and use a Live shortcut if no eligible item exists. Quick Browse keeps direct actions and a separate episodes row. Home checks current provider membership, ambiguity, hidden groups and family context before exposing retained artwork and titles. The feature passes a current callback for part 10. Background and destruction invalidate outstanding loads. No storage or account changes.

In src/main.js part 10 should take getSettingsReturn({ focus: true }) before leaving a styled Home to another section or Details and pass that ephemeral account-bound anchor into restoreSettingsReturn when returning to this Home. Keep the default getSettingsReturn() for Settings. Never store the anchor in platform History. Test transitions across actual page mounts and protected feeds again there.

AUTOMATED. All 46 Home tests and 722/722 full Node tests passed. BROWSER. Headless Chromium with synthetic catalogues in 1920×1080 checked six visible, in-frame initial focus targets, English 100% and Arabic 130% wider high contrast across three layouts. These fixtures use local illustrations and no account. Hardware unverified. Rollback by withholding the capability. Author home inherited parent routing, actual effort and usage unknown. No escalation. Next independent review, exact scoped build and combined integration.

### Independent review corrections

live_review, gpt-6.2-sol high, no escalation, measured usage unknown. CHANGES_REQUESTED on 7efa649. Four new red tests reproduced stale section pointer anchors in Sidebar and Quick Browse, wrong Continue label under Start over, and lost focus on refresh. Section buttons now set the page anchor before dispatch, resume policy uses start-over, and an episode reload carries its series ID until verified results or new remote, pointer or wheel input. AUTOMATED 50/50 Home tests passed. Next verify full archive gate and independent delta review.
