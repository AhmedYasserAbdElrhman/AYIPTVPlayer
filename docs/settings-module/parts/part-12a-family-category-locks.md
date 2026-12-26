# Part 12a — Family Lock for categories

After the [Family protection integration](part-12-family.md), Movies, Series and Live TV masked a locked category's label but still let the viewer select the category without entering a PIN. The sidebar also lacked a lock action. The first sidebar implementation reloaded the entire catalogue after a lock change, which briefly cleared the list and interrupted browsing.

## Changes

| Commit | Behavior |
| --- | --- |
| `71d8234` | Added a lock action on provider categories and required PIN proof to enter a protected category. Saved startup and restore selections fall back to All when the requested category is locked. |
| `dd35c60` | Updated category rows and affected cards in place after lock changes. Reapplied active searches, preserved the viewport, and restored focus to the replacement card when a newly locked Live channel stopped. |

[CategorySidebar](../../../src/components/FamilyPrompt/CategorySidebar.js) shares the row, proof flow and lock controls across Movies, Series and Live TV. Use the arrow toward the outside edge of the sidebar to reach the lock, or click the lock icon with the pointer. All and the other synthetic shortcuts have no category lock action.

The category PIN allows that category selection. Titles and artwork inside the category stay masked, and details or playback still require individual item admission. A category lock change uses the existing parental proof flow. If the active category is newly locked, the page returns to All and updates the visible cards in the existing viewport. Live searches use the updated labels and move focus to search when no rows remain.

Catalogue verification runs when opening a page with Family protection enabled and on foreground return. Confirming a local lock change uses the catalogue already loaded for that visit. [VirtualList](../../../src/components/VirtualList/VirtualList.js) reconciles mounted cells and releases image subscriptions for replaced cells. The Live page stops playback when the current channel becomes protected and rechecks the guide.

## Verification and follow-up

- [ContentAccess tests](../../../tests/ContentAccess.test.js) cover PIN, cancel, wrong PIN, locked startup and restore, playlist category identity, search, sidebar focus, and category changes without a catalogue reload.
- [VirtualList tests](../../../tests/VirtualList.test.js) cover viewport and scroll preservation, unchanged cards, and updates to visible and buffered cells.
- The branch build was installed and launched on LG. A separate debugger test used synthetic catalogue data in English and Arabic and confirmed stable scroll positions and zero catalogue requests on lock changes in all three sections. This did not exercise lock changes with a real account PIN.
- For a manual check, scroll down in Movies or Series, lock a category, and remove the lock. Check that the sidebar stays in place, the catalogue remains visible and a protected category prompts for a PIN on entry.
- The combined candidate against Settings revision `c7bfca2` passed all 667 Node tests and both Vite builds, with Settings and Playlists enabled and with both disabled.
