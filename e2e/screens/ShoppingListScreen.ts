/** Screen object model for the Shopping List screen. */

import { BaseScreen } from './BaseScreen';
import { element, by, expect, waitFor } from 'detox';
import { isOnScreen, retry } from '../helpers/waitFor';
import { shoppingListTestIDs } from '../../src/features/shoppingList/testIDs';
import { catalogTestIDs } from '../../src/features/catalog/testIDs';
import { kitTestIDs } from '../../src/components/testIDs';

const SHOPPING_TAB = kitTestIDs.tab('ShoppingList');
const ADD_ITEM_SHEET_MODAL = catalogTestIDs.addItemSheetModal(
  shoppingListTestIDs.addSheetPrefix,
);

const ADD_MANUALLY_BUTTON = catalogTestIDs.addManuallyButton(
  shoppingListTestIDs.addSheetPrefix,
);

export class ShoppingListScreen extends BaseScreen {
  protected screenID = shoppingListTestIDs.screen;

  async navigateToTab() {
    console.log('📱 Navigating to Shopping List tab...');
    // Wait for tab bar to be ready (longer timeout after relaunch)
    await waitFor(element(by.id(SHOPPING_TAB)))
      .toBeVisible()
      .withTimeout(10000);
    console.log('✓ Shopping list tab found, tapping...');
    await element(by.id(SHOPPING_TAB)).tap();
    console.log('✓ Tapped shopping list tab, waiting for screen...');

    // Wait for screen with retry on failure
    try {
      await this.waitForScreen(5000);
    } catch {
      console.log('Screen not visible, retrying tab tap...');
      await element(by.id(SHOPPING_TAB)).tap();
      await this.waitForScreen(10000);
    }
    console.log('✓ Shopping list screen visible');
  }

  async tapAddButton() {
    await this.tapByID(kitTestIDs.tabBarAddButton);
  }

  /** A `FilterTabBar` tab by its route key; the visible label is translated. */
  filterTab(routeKey: 'shopping' | 'purchased') {
    return element(
      by.id(kitTestIDs.filterTab(shoppingListTestIDs.tabBarPrefix, routeKey)),
    );
  }

  async openFilterTab(routeKey: 'shopping' | 'purchased') {
    const tab = this.filterTab(routeKey);
    // While the loading placeholder fades out, its tab bar matches as well.
    await retry(() => waitFor(tab).toBeVisible().withTimeout(5000));
    await tab.tap();
  }

  /**
   * Ticks this list's first line until the finished state shows in its place.
   * Throws before a tick that would land on another list.
   */
  async checkOffEveryItem(listName: string, limit = 5) {
    const finished = shoppingListTestIDs.viewPurchasedButton;
    for (let i = 0; i < limit; i += 1) {
      if (await isOnScreen(finished, 1500)) return;
      await expect(this.listInHeader(listName)).toExist();
      await element(by.id(shoppingListTestIDs.anyItemCheckbox()))
        .atIndex(0)
        .tap();
    }
    await waitFor(element(by.id(finished)))
      .toBeVisible()
      .withTimeout(5000);
  }

  async viewPurchased() {
    await this.tapByID(shoppingListTestIDs.viewPurchasedButton);
  }

  /**
   * Blur by tapping the details sheet's header title: inert, and ABOVE the
   * keyboard so it stays hittable. These call sites do not all know which field
   * holds focus, so `BaseScreen.dismissKeyboard`'s targeted return key does not
   * apply. `replaceText` needs 100% visibility, which a keyboard overlap denies.
   */
  private async dismissSheetKeyboard() {
    try {
      await element(by.id(shoppingListTestIDs.addSheetTitle)).tap();
    } catch {
      // Nothing focused, or the sheet moved — the next action reports it.
    }
  }

  /**
   * Type into one of the details sheet's `variant="modal"` autocompletes. Typing
   * presents a second `BottomSheetModal` (`stackBehavior="push"`) ON TOP of the
   * details sheet, so a timeout on the sheet's submit button is that sheet in front
   * of it, not a missing testID. Commit via the picker's search field + return.
   */
  private async fillModalAutocomplete(
    testID: string,
    value: string,
    { selectSuggestion = false }: { selectSuggestion?: boolean } = {},
  ) {
    // Bring the field into view: the keyboard pushes the unit picker below the
    // fold, which Detox reports as "View is not hittable at its visible point".
    try {
      await waitFor(element(by.id(testID)))
        .toBeVisible()
        .whileElement(by.id(shoppingListTestIDs.addSheetScroll))
        .scroll(200, 'down', NaN, 0.85);
    } catch {
      // Already on screen, or the sheet does not scroll — the type below is
      // what decides.
    }

    await element(by.id(testID)).replaceText(value);

    const search = element(by.id(catalogTestIDs.autocompleteSearch(testID)));
    try {
      await waitFor(search).toBeVisible().withTimeout(5000);
    } catch {
      // No picker opened — the field already holds the value, so there is
      // nothing to commit and nothing covering the submit button.
      return;
    }

    await search.replaceText(value);

    // Tapping a suggestion and committing typed text are DIFFERENT actions. UNIT
    // is a closed catalog: only the tap calls `onUnitSelected`, resolving a real
    // entity. ITEM NAME is open, and tapping a fuzzy match would swap the test's
    // generated name for a catalog one. So selection is opt-in; return is default.
    if (selectSuggestion) {
      try {
        const suggestion = element(by.id(catalogTestIDs.suggestion(testID, 0)));
        await waitFor(suggestion).toBeVisible().withTimeout(3000);
        await suggestion.tap();
      } catch {
        // No suggestion for this value — commit it as typed.
        await search.tapReturnKey();
      }
    } else {
      await search.tapReturnKey();
    }

    // The typed value is ALREADY committed — `handleBottomSheetTextChange` fires
    // `onChangeText` per keystroke and return only closes the picker — so the
    // fallback below costs nothing, and return does not always land on the unit.
    try {
      await waitFor(element(by.id(shoppingListTestIDs.addSheetSubmitButton)))
        .toBeVisible()
        .withTimeout(5000);
      await this.dismissSheetKeyboard();
      return;
    } catch {
      // Press return again rather than swiping the sheet away. A swipe on a
      // stacked `BottomSheetModal` takes the whole stack with it — including the
      // details sheet that owns the submit button — so the fallback removed the
      // very element it was waiting for.
      try {
        await search.tapReturnKey();
      } catch {
        // Picker closed between the check and the retry.
      }
      // Deliberately NOT dismissing the keyboard here: that taps the details
      // sheet, which is still BEHIND the picker on this path, so the tap lands
      // on the picker and can undo the close it is meant to follow. The keyboard
      // is dismissed after the submit button is confirmed back.
    }

    // Wait for the SUBMIT BUTTON, not for the search field to go away: the
    // picker's dismissal and the host sheet's re-layout finish at different
    // times, so the two claims are not equivalent.
    await waitFor(element(by.id(shoppingListTestIDs.addSheetSubmitButton)))
      .toBeVisible()
      .withTimeout(10000);

    // The picker is gone but its keyboard is not; the next field needs the room.
    await this.dismissSheetKeyboard();
  }

  /**
   * Close the add sheet (`AddItemSheet`) by swipe, which leaves it from any step;
   * `device.pressBack()` is Android-only and throws outright on iOS.
   */
  async dismissAddItemSheet() {
    // A details step stacked over the picker closes through its own Cancel.
    try {
      await element(by.id(shoppingListTestIDs.addSheetCancelButton)).tap();
    } catch {
      // No details step open.
    }
    try {
      await element(by.id(ADD_ITEM_SHEET_MODAL))
        .atIndex(0)
        .swipe('down', 'fast', 0.9);
    } catch {
      // Already closed.
    }
    // Confirm we are actually back on the list, and take one more pass if not.
    // The sheet stack is two deep (picker + details) and either layer can still
    // be unwinding; a single blind swipe leaves the list covered and the next
    // assertion blames the list.
    try {
      await waitFor(element(by.id(this.screenID)))
        .toBeVisible()
        .withTimeout(5000);
      return;
    } catch {
      // Fall through and unwind whatever is still up.
    }

    try {
      await element(by.id(ADD_ITEM_SHEET_MODAL))
        .atIndex(0)
        .swipe('down', 'fast', 0.9);
    } catch {
      // Picker already gone.
    }

    await waitFor(element(by.id(this.screenID)))
      .toBeVisible()
      .withTimeout(10000);
  }

  /**
   * Swipe a row away by name. A left swipe reveals the RIGHT actions, which are
   * delete-only — edit sits on the left (`SortableItem` passes `leftActions` /
   * `rightActions`). Two attempts: a swipe that springs back leaves the tap on a
   * closed row, and `by.id(/…-delete$/).atIndex(0)` is not pinned to that row.
   */
  async deleteItemByName(name: string) {
    for (let attempt = 0; attempt < 2; attempt++) {
      await waitFor(element(by.text(name)))
        .toBeVisible()
        .withTimeout(5000);
      await element(by.text(name)).swipe('left', 'fast', 0.7);

      const deleteButton = element(
        by.id(shoppingListTestIDs.anyItemControl('delete')),
      ).atIndex(0);
      await waitFor(deleteButton).toBeVisible().withTimeout(5000);
      await deleteButton.tap();

      try {
        await waitFor(element(by.text(name)))
          .not.toBeVisible()
          .withTimeout(10000);
        return;
      } catch (error) {
        if (attempt === 1) {
          throw error;
        }
      }
    }
  }

  /** The tab bar's add button, then an entry of the menu it opens. */
  private async openFromAddMenu(key: 'search' | 'manual') {
    const entry = kitTestIDs.tabBarAddAction(key);
    // A tap landing while a sheet's backdrop fades is swallowed with no error.
    await retry(async () => {
      await this.tapAddButton();
      await waitFor(element(by.id(entry)))
        .toBeVisible()
        .withTimeout(3000);
    });
    await element(by.id(entry)).tap();
  }

  /** Open the add sheet on its search, where a suggestion adds in one tap. */
  async openAddSearch() {
    await this.openFromAddMenu('search');
    await waitFor(element(by.id(ADD_MANUALLY_BUTTON)))
      .toBeVisible()
      .withTimeout(5000);
  }

  /** Open the add sheet on its details form. */
  async openAddDetailsForm() {
    await this.openFromAddMenu('manual');
    await waitFor(element(by.id(shoppingListTestIDs.addSheetNameInput)))
      .toBeVisible()
      .withTimeout(5000);
  }

  /** The header, while it names this list. */
  private listInHeader(name: string) {
    return element(
      by.text(name).withAncestor(by.id(shoppingListTestIDs.listSelectorButton)),
    );
  }

  /** Shows the list with this name, once a sync has brought it to the device. */
  async selectList(name: string) {
    const shown = this.listInHeader(name);
    try {
      await waitFor(shown).toExist().withTimeout(1500);
      return;
    } catch {
      // Another list is shown.
    }

    await this.tapByID(shoppingListTestIDs.listSelectorButton);
    const row = element(
      by.text(name).withAncestor(by.id(kitTestIDs.actionTrayScroll)),
    );
    await waitFor(row).toExist().withTimeout(10000);
    // The picker glides to the current list as it opens, which can hide this
    // row or swallow its tap.
    await retry(async () => {
      await waitFor(row)
        .toBeVisible()
        .whileElement(by.id(kitTestIDs.actionTrayScroll))
        .scroll(150, 'up', NaN, 0.5);
      await row.tap();
      await waitFor(shown).toExist().withTimeout(3000);
    });
    // Its backdrop takes the next tap until it has closed.
    await waitFor(element(by.id(kitTestIDs.actionTrayScroll)))
      .not.toExist()
      .withTimeout(5000);
  }

  /** `quantity` accepts a number, a fraction ("1 1/4"), or a decimal ("0.25"). */
  async addItem(name: string, quantity?: string | number, unit?: string) {
    await this.openAddDetailsForm();

    // The name is a plain field — no picker. The unit below is a `variant="modal"`
    // autocomplete; see `fillModalAutocomplete`.
    await element(by.id(shoppingListTestIDs.addSheetNameInput)).replaceText(
      name,
    );

    if (quantity !== undefined) {
      // `EditableCounter` is a plain input, but `replaceText` requires 100%
      // visibility (stricter than `toBeVisible`'s 75%) and a leftover keyboard
      // overlaps its bottom edge — reported as "not hittable at its visible
      // point". Two attempts, since blurring is itself best-effort.
      const quantityStr =
        typeof quantity === 'number' ? quantity.toString() : quantity;
      const quantityInput = element(
        by.id(shoppingListTestIDs.addSheetQuantityInput),
      );

      for (let attempt = 0; attempt < 2; attempt++) {
        await this.dismissSheetKeyboard();
        try {
          await waitFor(quantityInput)
            .toBeVisible()
            .whileElement(by.id(shoppingListTestIDs.addSheetScroll))
            .scroll(150, 'up', NaN, 0.15);
        } catch {
          // Already in view, or the sheet does not scroll.
        }

        try {
          await quantityInput.replaceText(quantityStr);
          break;
        } catch (error) {
          if (attempt === 1) {
            throw error;
          }
        }
      }
    }

    if (unit) {
      // Selected from the list, not typed: the unit has to resolve to a real
      // catalog entity for the save to mean anything.
      await this.fillModalAutocomplete(
        shoppingListTestIDs.addSheetUnitPicker,
        unit,
        {
          selectSuggestion: true,
        },
      );
    }

    await this.tapByID(shoppingListTestIDs.addSheetSubmitButton);

    // An alert after submit is the form refusing the save (an invalid quantity).
    if (await isOnScreen(kitTestIDs.alertModal, 2000)) {
      await element(by.id(kitTestIDs.alertButton(0))).tap();
      throw new Error(
        `Failed to add shopping list item: the form refused quantity "${quantity}". ` +
          `Expected formats: "1", "1.5", "1/4", or "1 1/4"`,
      );
    }

    // Wait for the form to close: 15s covers the mutation plus the cache update.
    // Waits on the NAME INPUT, which only the details step renders —
    // the modal id is the PICKER sheet's, which is already gone here.
    // Gone, not hidden: a closing sheet's field still holds the item's name.
    await waitFor(element(by.id(shoppingListTestIDs.addSheetNameInput)))
      .not.toExist()
      .withTimeout(15000);

    await waitFor(element(by.id(this.screenID)))
      .toBeVisible()
      .withTimeout(5000);
  }
}
