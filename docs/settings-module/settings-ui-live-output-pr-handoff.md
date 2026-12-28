# Settings UI and verified MPEG-TS · PR handoff

## Branch state

- Worktree `/Users/ahmadyasser/Documents/AYIPTVPlayer-settings/integration`
- Branch `codex/settings-integration`, base `293c71dd9cb39cda8bec9197c3a3301520c7856b`
- The Settings UI and MPEG-TS follow-up covers the nine code and test files below and this handoff. Use the follow-up commit from this branch when preparing the PR.
- The separate `AYIPTVPlayer` worktree is on `fix/webos-stream-startup-retries` and has its own local changes. Its legacy QA log contains the original investigation and is separate from this PR.

## What changed

| Area | Changes |
| --- | --- |
| Settings page | [Template](../../src/pages/settings/settings.html), [layout and theme](../../src/pages/settings/settings.css), [page behavior](../../src/pages/settings/SettingsPage.js). Done stays visible while the section rail scrolls. Rows, selection, focus, switches and previews use the app's theme tokens and support English and Arabic. |
| Shared choice picker | [Picker behavior](../../src/components/SettingPicker/SettingPicker.js) and [picker styles](../../src/components/SettingPicker/SettingPicker.css). Keep and Restore remain visible with the live preview, including large text. An unavailable choice displays a reason and is skipped by remote navigation. |
| Live output | [App composition](../../src/main.js) and [output policy](../../src/services/LiveOutputPolicy.js). The catalog enables Auto, HLS (.m3u8) and MPEG-TS (.ts) for LG model `43UQ80006LD` on software `04.60.92`. The playback policy continues to require provider permission for TS. Other model and software combinations keep MPEG-TS visible and disabled with a localized unavailable message. |
| Regression coverage | [Settings page](../../tests/SettingsPage.test.js) tests disabled and selectable TS, remote navigation and saving. [Live output policy](../../tests/LiveOutputPolicy.test.js) covers device matching, malformed or unavailable device metadata, and provider restrictions. |

## Verification evidence

- **Node 20.12.2.** 52 focused and 701 total tests passed. `git diff --check` passed.
- **Production builds.** Default, Settings-only, and Settings with playlists passed. The last configuration packaged as `com.ay.iptv` for webOS.
- **Browser fixture.** The redesigned Settings and Text size at 130% were checked in English and in Arabic RTL with high contrast. The verified-device fixture showed all three Live output choices and selected MPEG-TS without an unavailable message.
- **LG Settings.** The installed build was the pre-enable UI candidate. The loaded JavaScript matched its local build. The loaded stylesheet differed by one non-Settings `content` declaration. Synthetic input skipped disabled TS and restored focus on dismissal. Text size changed live and Restore returned the scale and focus.
- **LG native transport.** The silent fixture played through HLS and direct HTTP MPEG-TS. The sustained TS run reached 35.10 seconds, passing the 24-second source loop.
- **LG current-provider path.** The subscription declared TS. An eligible channel tuned through the normal app Live playback path using one temporary in-memory capability grant with history recording disabled. The app selected direct `.ts`. The first decoded picture appeared at 2.938 seconds, and playback reached 20.13 seconds at 1920 × 1080 without a media error. Playback was stopped and protected storage matched before and after the trial.

Run the local checks from the integration worktree.

```sh
node --test tests/LiveOutputPolicy.test.js tests/SettingsPage.test.js tests/LiveEntryPoints.test.js tests/QuickSettings.test.js
node --test tests/*.test.js
git diff --check
```

## Package and acceptance

The candidate package is `AYIPTVPlayer-settings-verified-ts.ipk`. Its SHA-256 is `860c8fa35413062b000ef502eb8d90a076f4a4405b1b7934c8f687c9dfcc6763`.

| Settings + playlists asset | SHA-256 |
| --- | --- |
| `app.js` | `11dea22f3b94942973ede75f6e4204018ca09838ea81be2591579cf3ad9a8d12` |
| `app.css` | `82ea6a0280511287256a01d9fe38d6306ef9318ff19c1b88df4d2b6fe54d229d` |

The owner has the candidate package. Installation of this package and verification of the enabled picker on installed hardware remain pending. Preserve the current account and storage during any update. After the owner authorizes installation, verify the package assets, the three selectable choices on the verified device, and the original preference. The current-provider result covers one channel and one tune. Wider L01 acceptance for repeated tunes and remaining physical remote coverage stays open.
