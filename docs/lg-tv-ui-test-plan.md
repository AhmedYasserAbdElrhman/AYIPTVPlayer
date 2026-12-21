# AY IPTV Player UI Test Plan for LG TV

Run the tests in order on the installed TV app. Check scrolling, focus visibility, and remote responsiveness while browsing, loading images, and playing video. Leave the signed-out checks until the end.

## Before testing

- Record the LG TV model, webOS version, app version or build number, and remote type. Report results separately for each device.
- Use a disposable test account on a test installation. **Logout clears all app data in local storage**, including favourites, watch history, playback progress, and saved credentials. If the installation holds personal data, skip logout and mark the signed-out checks **Blocked**.
- If testing with personal data, isolate test writes before playing any media or changing favourites. Verify saved history, progress and favourites against their original values before leaving the app. When testing a process restart, an in-memory recovery record is lost with the page. Mark that recovery check **Blocked** unless a disposable installation or an isolated persistent test store is available.
- Prepare long lists in Live TV, Movies, and Series, an unwatched series with a long season, a series with watch history, and a seekable video with saved progress. Record the size of each list used.
- Keep credentials out of recordings. Before attaching a screenshot, video, Inspector trace, or Console extract, redact usernames, passwords, tokens, and full API or stream URLs. Credentials can appear in both URL paths and query strings.
- When an issue occurs, capture the screen and remote input if possible. Record the last button pressed, when the issue started, how long it lasted, and what restored responsiveness. Note whether focus disappeared, the list went blank, the whole UI stopped responding, or only the video stalled.
- If Web Inspector is available, capture a Performance trace around the issue and record the timestamp so it can be matched to the video. The project provides `npm run inspect` for the device configured as `lgtv`. [LG Web Inspector guide](https://webostv.developer.lge.com/develop/tools/cli-dev-guide)

## Timing and scoring

Use these **proposed QA targets** for each device. Measure local UI response separately from network, image, and video loading times.

| Interaction | Measure | Target |
| --- | --- | --- |
| Arrow or OK on an available control | Button press to the first visible focus change, action, or loading feedback | At most 250 ms |
| Search in a loaded list | Last character entered to matching results or the empty state | At most 500 ms, including the search delay |
| Continuous scrolling | Longest pause in visible movement while input continues and more content remains | Under 500 ms |

- Repeat each timed interaction **three times** per device, screen, and input method under the same conditions. Reset the starting position between attempts. Score first visits and repeat visits separately. Run visual checks and logout once per device.
- Use video showing the remote and screen, or a trace with input and paint timestamps. For video, divide elapsed frames by frames per second and multiply by 1,000 to get milliseconds. Record all three times, the worst time, and the failure count out of three.
- Score each variant separately. **Pass** requires the expected behavior and all applicable timing targets on every attempt. Mark any observed failure **Fail** and identify the step. Mark an unavailable variant or unmeasurable timing check **Blocked**, record why, and still report the functional result.

## Priority 1 — Scrolling and remote navigation

### 01 · End of the list

**Steps**

1. With the mini-player stopped, open the longest available list in Live TV. Move focus from the categories into the channels. Scroll down with the Magic Remote wheel until the last channel appears, then continue scrolling.
2. Go back to the top. Repeat by holding Down. At the last item, press Up once.
3. Repeat in Movies and Series. Record the wheel and arrow results separately for each screen.

**Expected result** — The last item stays visible and scrolling stops at the end of the content. Up moves focus to the previous item or row.

**If the UI stalls** — Record the last visible item, whether blank space appeared below it or the list went blank, and whether Up or the wheel brought the content back.

### 02 · Lost focus or incorrect scroll position after Back

**Steps**

1. In each of the three lists, hold Down to cross several rows, then quickly reverse direction.
2. Use the wheel to jump well down the list. Press Down once, then OK. Compare which item had focus with which item opened. Return to the list before continuing.
3. In Movies, select a non-default category and enter a query with several rows of matches. Focus a card well down the grid. Record the category, query, first visible row, and focused title and column. Open Details, press the remote's Back button once, and compare the grid with your notes.
4. From the same card, open Details again and start playback. Choose No if a resume prompt appears and wait for playback to start. Press Back once and verify the same title's Details page appears. Press Back again and compare the grid with your notes.
5. Repeat steps 3 and 4 in Series, playing an episode for step 4.

**Expected result** — The first arrow press after wheel scrolling places visible focus on an item in view. OK opens the focused item. Each Back press returns exactly one level. Both routes restore the same category, search text, scroll position, and focused card in Movies and Series. Only one focus border is visible, including after returning to a non-default category.

**If the UI stalls** — Record the button sequence, the expected item and the item that opened, how long focus disappeared, and whether the list jumped or showed rows from an earlier position.

### 03 · Row height and clipping

**Steps**

1. In Live TV, move down one channel at a time across several screens. Check row spacing and the focused card's border at the top and bottom of the list.
2. In Movies and Series, browse rows containing cards with and without a year or rating. Include a partially filled final row if available.
3. Reverse direction at the first and last visible rows. Watch whether neighboring rows or the viewport edge cover the focus border during movement.

**Expected result** — Rows are clearly separated. Cards and focus borders remain visible at the edges, and arrow navigation matches the card positions in the final row.

**If the UI stalls** — Capture the affected rows. Record their position, the metadata shown on the cards, and the direction of movement. Note whether clipping is constant or appears during scrolling.

### 04 · Seasons and episode lists

**Steps**

1. Open an unwatched series with multiple seasons and a long episode list. Move from Play down to the season controls and then into the episodes.
2. Scroll rapidly through the episodes and return to the first one. Switch between two seasons quickly and enter the episode list again.
3. Repeat with a series that shows Continue. Press OK on a focused episode and verify its title or number. Press Back to check the selected episode and panel position. If a season is empty, verify that it shows a message, has no unusable Play button, and lets you switch to a populated season.

**Expected result** — Focus is visible in each part of the screen, the active season is clear, and the episode list scrolls within its panel. OK plays the focused episode.

**If the UI stalls** — Record the season, episode count, whether Play or Continue was present, and where focus disappeared. Note whether the whole details page moved with the episodes.

### 05 · Categories and search

**Steps**

1. Scroll through categories in Live TV, Movies, and Series. Start with a short list, then use the longest available list. Switch between two categories quickly.
2. Open search with the remote. Enter a matching query, clear it, then enter a query with no matches. Verify the empty state. In Live TV, test category search and channel search separately.
3. Replace the no-match query with one that returns several results. Close the LG keyboard and immediately press Down. Check focus in the category list for category search or the channel list for channel search. In Movies and Series, move from the sidebar into the grid with Right.
4. In Movies and Series, record the query, category, scroll position, and focused result. Open Details and press Back once.
5. In Live TV, start with the mini-player stopped. Select a matching category, then filter its channels. Record both queries, the category, the list position, and the focused channel. Press OK to start the mini-player, OK again on the playing channel for Fullscreen, then Back once to return to the list.

**Expected result** — Results match the latest query, the empty state is clear, and matching items reappear after the query changes. The first arrow press moves visible focus. Returning from Details or Fullscreen preserves the active filters, category, list position, and focused item.

**If the UI stalls** — Record the list size, the action immediately before the delay, the time from the last input to updated results, and how long the first arrow press took to register after closing the keyboard.

## Priority 2 — Images, rendering, and video playback

### 06 · Posters and logos during scrolling

**Steps**

1. Fully close and relaunch the app for each first-visit attempt. Open Live TV, Movies, or Series for the first time in that session. Scroll through a list with many images and record the section and starting item.
2. Return to the same position and repeat in the same direction after the images have loaded. Repeat with comparable image-free test data if available.
3. Include large, slow-loading, or broken images if available. Repeatedly open and leave the same list and observe memory in Web Inspector if available.

**Expected result** — Images appear progressively without shifting card sizes. Focus and scrolling stay responsive, and failed images leave a clear fallback.

**If the UI stalls** — Record whether it happened on the first or repeat pass, and whether a batch of images appeared at the same time. Include frame timing or memory changes if available, and note how the image-free list behaved.

### 07 · Live TV with the mini-player

**Steps**

1. Scroll through a long stretch of channels with the mini-player stopped. Repeat the same route while a channel is playing.
2. After reaching a channel well down the list, play it and then switch to a nearby channel.
3. Enter Fullscreen and return to the list. Press an arrow once, then OK, and verify which channel opens.

**Expected result** — Channel switching responds to the remote, and the playing channel is clearly marked. Leaving Fullscreen restores the list position and focus.

**If the UI stalls** — Record the player mode, roughly how many channels you scrolled through, and whether video, focus, or both stopped responding. Note whether the problem continued after stopping the mini-player.

### 08 · Horizontal scrolling on Home

**Steps**

1. Scroll left and right in Last Watched, then in Favourites. Use a long Favourites list close to 100 items if available.
2. Switch between Last Watched and Favourites after moving far along a row. Repeat with the New Episodes row visible.
3. Focus the last card in Favourites and press the red button to remove it. Check focus immediately, then move to another row and return. Restore the test favourite before repeating.

**Expected result** — The focused card scrolls fully into view. Switching tabs or removing an item puts focus on a visible, available control or item.

**If the UI stalls** — Record the row name, number of cards, and direction of movement. Note whether the focused card was clipped or focus stayed on the removed item.

### 09 · Rendering cost of CSS effects

**Steps**

1. Record a baseline while scrolling episodes in Details, scrolling quickly in Movies and Live TV, and opening the **Continue watching?** prompt. Use the saved position described in case 10, step 2.
2. In Web Inspector, disable one effect at a time. Test `blur(40px)` on the Details background (keep `brightness(0.3)`), movie card border transitions, poster fade-ins, and `backdrop-filter` on the prompt. Verify the computed style on the affected element for each run.
3. For the list-row comparison, add a temporary stylesheet rule in Inspector, `.vlist__row { will-change: auto !important; }`. The app sets `will-change: transform` inline on each new row. Check that the computed value is `auto` on an existing row and on a new row after scrolling several screens. Keep the positioning transform enabled.
4. Compare the same screen, data, image-loading conditions, and remote movements against the baseline. Remove each override and verify the original computed value before testing the next effect.

**Expected result** — Focus stays visible and the UI responds throughout the baseline. Each comparison shows whether its effect changes stutter or rendering time.

**If the UI stalls** — Record the effect and whether it was enabled, how long the stutter lasted, and any change in layout, paint, or frame timing. If Web Inspector is unavailable, capture the baseline on video and mark the comparison blocked.

### 10 · Player controls and overlays

**Steps**

1. Play a seekable movie. Compare the same segment with controls visible and hidden. When hidden, press OK once to reveal the controls. Press Up to focus the progress bar, then Right and Left separately, allowing each seek to settle. Use a segment well away from either end.
2. Prepare a saved position at least 10 seconds into a video and below 95% completion. For a clear comparison, play a five-minute video to about one minute and exit with Back. Reopen it and record the time shown in **Continue watching?** before each attempt.
3. Run each row below on a fresh opening of the prompt. Use Left and Right to check the selection before confirming Yes or No. For Back, use the physical LG remote. For timeout, leave the remote untouched.
4. If a test video can reproduce loading or retry states, press Back during loading and during an automatic retry in separate attempts. On a separate run, let retries finish and press OK once when prompted to retry.
5. For a stall at startup, compare the time of the first `playing` event with actual progress over the next ten seconds. Record `waiting`, `stalled` and media errors, whether the spinner returned, and whether arrows or Back still respond. Omit the stream URL.

| Prompt action | Expected playback position | Expected screen |
| --- | --- | --- |
| Yes, then OK | Seek once to the displayed saved time and continue from there | Prompt closes, player stays open |
| No, then OK | Continue from the beginning without jumping to the saved time | Prompt closes, player stays open |
| Back once | Continue from the beginning without seeking | Only the prompt closes, player stays open |
| No input for 8 seconds | Continue from the beginning, including time already played under the prompt | Prompt closes automatically, player stays open |

Playback runs beneath the prompt. After each dismissal, check that the next arrow or OK reaches the player. The app uses [webOS history navigation](https://webostv.developer.lge.com/develop/guides/back-button). If physical Back exits the player while the prompt is visible, mark the Back variant **Fail** and record the destination and whether the next key worked.

**Expected result** — Showing hidden controls leaves playback unchanged. Each Right or Left press on the bar seeks about 10 seconds in the requested direction. Each prompt action has the outcome above. Loading and retry status are visible. During loading or retry with no resume prompt, Back leaves the player without a later restart. OK on the final retry prompt starts one new attempt.

**If the UI stalls** — Record whether the controls were visible, the playback timestamp, the button pressed, and any message on screen. Note whether video continued playing and whether Back responded.

### 10A · Backgrounding and reopening during playback

**Steps**

1. Start a movie and let it play past the resume prompt. Note the title, playback time, and visible controls. Repeat this case with a live channel in the mini-player and in Fullscreen.
2. Press the TV's Home button and open another app so the player is fully hidden. Leave it there for 15 seconds. Listen for continuing audio. If Inspector is connected, check for errors when the app becomes hidden.
3. Reopen AY IPTV Player without closing it first. Record whether the same screen returns or a startup splash appears. On a return to the same screen, check the time or channel, bring up controls if needed, resume playback, and test arrows, OK, and Back.
4. If a startup splash appears, score recovery separately from suspension. For a return within 30 minutes with the same account and matching history entry, check that the movie or episode reopens paused at the saved position, or that Live TV restores its channel, filters and display mode. For a movie opened from a filtered grid, check Back to Details and Back again to that grid. Record any difference between the two routes.

**Expected result** — Background audio stops and no player error occurs. On return from suspension, the movie is paused near the recorded time and can resume without skipping the interval spent away. Live TV retains the selected channel and can return to the live stream. Focus remains usable, each press acts once, and only one audio stream plays.

**If the UI stalls** — Record the player mode, time away, audio behavior, first key pressed, and any redacted Console error, especially one mentioning `pause`. If webOS terminated the app, record a cold launch separately under case 14 and retry the [suspend and return](https://webostv.developer.lge.com/develop/getting-started/app-lifecycle) check. Mark it **Blocked** if the app never stays suspended.

## Priority 3 — Visual clarity, controls, and webOS compatibility

### 11 · Focus visibility from normal viewing distance

**Steps**

1. From your usual viewing distance, use the arrows to move among cards, categories, and buttons. Include an active category and a channel that is playing.
2. Switch to pointer mode, then back to the arrows. In lists, scroll with the wheel, select an item, and press OK.
3. Check readability of secondary text and placeholders, and whether you can tell when a list has more content off-screen. Check the cyan browsing border and the white ring around purple player buttons. Check focus on the seek bar and the resume prompt. Compare with yellow focus under **Settings → High contrast**. Record which elements are hard to see and restore the original preference.

**Expected result** — The item OK will open is clear. Focus is easy to distinguish from the active category or playing channel, and important text is readable at normal viewing distance.

**If the UI stalls** — Record the remote mode and the last item with visible focus. If input worked but focus was hard to see, capture the screen and record the viewing distance.

### 12 · Long titles and content states

**Steps**

1. Open items with long Arabic, English, and mixed-language titles. Include similar titles that differ near the end. Check that ordinary cards allow two lines and focused titles expand without moving the row or clipping its border. In Movies and Series, verify that the header follows the focused card and clears when focus leaves the grid. Inspect the full title in Details.
2. From Play, press Up to focus an overflowing description. Use the arrows to reach the end and OK to return to the action row. Repeat with a title longer than two lines. Include items with missing images and an empty list or season.
3. Check the screen edges with the first and last items focused, especially when New Episodes is visible or a series has many seasons.

**Expected result** — Items are distinguishable and their details are reachable. The empty or missing-content state is clear, and the full description can be browsed. Text, buttons, and focus stay inside the visible area.

**If the UI stalls** — Record the screen and title or content type. Capture the affected area and note whether text was clipped, an element went off-screen, or input stopped responding.

### 13 · Controls that can appear unresponsive

**Steps**

1. On Home, focus Settings and press OK. Toggle High contrast once, then choose Done. Reopen Settings with the pointer and check that the value was retained. Restore the original value, then press Back once. Verify that focus returns to Settings each time.
2. Open each search field and test navigation after showing and closing the LG keyboard. Defer the Login keyboard check to case 14, step 4, to preserve the saved session.
3. In the player, test the playback icon button and seek bar using arrows and OK. Repeat with the pointer if available.

**Expected result** — Available controls give clear feedback. The keyboard opens and closes as expected, and focus returns to a usable control. Settings opens with one action, changes contrast immediately and closes without leaving Home.

**If the UI stalls** — Record the control, input method, keyboard state, and whether arrows, Back, or another button worked afterward.

### 14 · Startup and webOS version compatibility

**Steps**

1. Test the primary LG TV and the oldest supported webOS version available. On each device, fully close the app with a valid session saved, then launch the installed IPK. Record the sequence of splash-screen messages and time to Home separately from the time to each catalogue count. Start from Home with no suspended video. If a catalogue is slow, verify that Home can already be navigated and that the other counts update independently.
2. Press Down as soon as Home appears. Open a list and check item spacing, images, and scrolling direction. Complete all signed-in checks and save the redacted results before continuing.
3. **Data loss warning — Logout clears all local storage for this app**, including favourites, watch history, playback progress, and saved credentials. Use Logout only on a disposable test installation with a test account. Otherwise mark the signed-out steps **Blocked**. After logout, fully close and relaunch the app. Record the time to Login.
4. Press Down as soon as Login appears. For case 13, move quickly between fields, open the LG keyboard with OK, and test OK and Back separately while editing dummy text. Keep credentials out of captures. If either startup path stalls, check the Console if available.

**Expected result** — A valid saved session reaches Home. Launching without saved credentials reaches Login. Both screens respond to the first arrow press. On Login, OK confirms the edit and moves to the next field. Back ends editing and leaves Login usable. Loading status is clear, and spacing, images, and navigation work on each device tested.

**If the UI stalls** — Record the LG model and webOS version, session state, last screen and message, how long you waited, and what happened after relaunch. Include the redacted Console error and its location. [LG webOS engine compatibility table](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)
