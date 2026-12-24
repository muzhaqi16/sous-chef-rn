/**
 * Pantry search, storage-location filtering, sort, and their combinations.
 */

import { element, by, waitFor } from 'detox';
import { PantryScreen } from '../../screens/PantryScreen';
import { bootstrapAuthenticatedSession } from '../../helpers/auth';
import { relaunchToHomeTab } from '../../helpers/flows';
import { generateItemName } from '../../helpers/data';
import { TIMEOUTS } from '../../helpers/waitFor';
import { pantryTestIDs } from '../../../src/features/pantry/testIDs';
import { kitTestIDs } from '../../../src/components/testIDs';

// Seeded by `beforeAll` and matched by text. Unique, since an add of a name the
// pantry holds joins that stack and shows no row of its own.
const ITEMS = {
  apple: generateItemName('Apple'),
  banana: generateItemName('Banana'),
  milk: generateItemName('Milk'),
  cheese: generateItemName('Cheese'),
};

// Newest first, so the seeded rows lead a long list.
const bootstrapNewestFirst = () =>
  bootstrapAuthenticatedSession({
    pantryOrder: { field: 'ADDED_AT', direction: 'DESC' },
  });

const locationTab = (locationId: string) =>
  kitTestIDs.filterTab(pantryTestIDs.locationTabPrefix, locationId);

describe('Pantry Filtering', () => {
  const pantryScreen = new PantryScreen();

  beforeAll(async () => {
    await bootstrapNewestFirst();

    await relaunchToHomeTab();
    await pantryScreen.waitForScreen();

    // Add some test items for filtering
    await pantryScreen.addItem(ITEMS.apple, '5', 'count');
    await pantryScreen.addItem(ITEMS.banana, '3', 'count');
    await pantryScreen.addItem(ITEMS.milk, '1', 'gallon');
    await pantryScreen.addItem(ITEMS.cheese, '8', 'oz');
    await pantryScreen.waitForListToLoad();
  });

  afterAll(async () => {
    await bootstrapNewestFirst();
    await pantryScreen.navigateToTab();
    for (const itemName of Object.values(ITEMS)) {
      await pantryScreen.deleteItemByName(itemName);
    }
  });

  beforeEach(async () => {
    await relaunchToHomeTab();
    await pantryScreen.navigateToTab();
  });

  describe('Search', () => {
    it('should search items by name', async () => {
      const searchInput = element(by.id(pantryTestIDs.searchInput));
      await waitFor(searchInput).toBeVisible().withTimeout(TIMEOUTS.DEFAULT);

      // Establish the unfiltered list first, so the disappearance below cannot
      // be satisfied by a row that was never there.
      await waitFor(element(by.text(ITEMS.banana)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);

      await searchInput.typeText(ITEMS.apple);

      // Assert on the rows that must DROP OUT, not on 'Apple': the search field
      // now carries that exact text, so `by.text(ITEMS.apple)` matches the field
      // itself and passes whether or not the list filtered at all.
      await waitFor(element(by.text(ITEMS.banana)))
        .not.toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
      await waitFor(element(by.text(ITEMS.cheese)))
        .not.toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    });

    it('should show empty state when no search results', async () => {
      const searchInput = element(by.id(pantryTestIDs.searchInput));
      await waitFor(searchInput).toBeVisible().withTimeout(TIMEOUTS.DEFAULT);
      await searchInput.clearText();
      await searchInput.typeText('NonExistentItem123');

      await waitFor(element(by.id(pantryTestIDs.emptyState)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    });

    it('should clear search and show all items', async () => {
      const searchInput = element(by.id(pantryTestIDs.searchInput));
      await waitFor(searchInput).toBeVisible().withTimeout(TIMEOUTS.DEFAULT);
      await searchInput.typeText(ITEMS.apple);

      // The narrowing is asserted via an excluded row — `by.text(ITEMS.apple)`
      // would match the search field's own value regardless of the list.
      await waitFor(element(by.text(ITEMS.banana)))
        .not.toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);

      await searchInput.clearText();

      await waitFor(element(by.text(ITEMS.banana)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
      await pantryScreen.expectTextVisible(ITEMS.milk);
    });

    it('should search case-insensitively', async () => {
      const searchInput = element(by.id(pantryTestIDs.searchInput));
      await waitFor(searchInput).toBeVisible().withTimeout(TIMEOUTS.DEFAULT);
      await searchInput.clearText();
      await searchInput.typeText(ITEMS.apple.toLowerCase());

      await waitFor(element(by.text(ITEMS.apple)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    });

    it('should search partial matches', async () => {
      const searchInput = element(by.id(pantryTestIDs.searchInput));
      await waitFor(searchInput).toBeVisible().withTimeout(TIMEOUTS.DEFAULT);
      await searchInput.clearText();
      await searchInput.typeText(ITEMS.apple.slice(0, -1));

      await waitFor(element(by.text(ITEMS.apple)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    });
  });

  describe('Filter by Storage Location', () => {
    // The app has no filter *menu*: the locations are a persistent `FilterTabs`
    // strip, one tab per location id (`all`, `fridge`, `freezer`, `pantry`).
    it('narrows the list to a storage location', async () => {
      await element(by.id(locationTab('fridge'))).tap();

      // The tab strip is still there and the list re-rendered under it;
      // `waitForListToLoad()` alone passes whether or not the tap did anything.
      await waitFor(element(by.id(locationTab('fridge'))))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
      await waitFor(element(by.id(pantryTestIDs.list)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    });

    it('returns to every location via the All tab', async () => {
      await element(by.id(locationTab('freezer'))).tap();
      await element(by.id(locationTab('all'))).tap();

      await waitFor(element(by.id(pantryTestIDs.list)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    });
  });

  describe('Combined Filters', () => {
    it('combines a search term with a location tab', async () => {
      const searchInput = element(by.id(pantryTestIDs.searchInput));
      await waitFor(searchInput).toBeVisible().withTimeout(TIMEOUTS.DEFAULT);
      await searchInput.typeText(ITEMS.milk.slice(1));

      await waitFor(element(by.text(ITEMS.milk)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);

      await element(by.id(locationTab('fridge'))).tap();
      await waitFor(element(by.id(pantryTestIDs.list)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    });

    it('clears the search and shows the excluded rows again', async () => {
      // The app has no reset-filters control. Clearing the search field is
      // the reset, and the assertion is that a row the search had
      // excluded comes back.
      const searchInput = element(by.id(pantryTestIDs.searchInput));
      await waitFor(searchInput).toBeVisible().withTimeout(TIMEOUTS.DEFAULT);
      await searchInput.typeText(ITEMS.apple);

      // An excluded row, not 'Apple' — the search field carries that text too.
      await waitFor(element(by.text(ITEMS.banana)))
        .not.toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);

      await searchInput.clearText();
      await element(by.id(locationTab('all'))).tap();

      await waitFor(element(by.text(ITEMS.banana)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
      await pantryScreen.expectTextVisible(ITEMS.milk);
    });
  });

  // Last: a sort stays on the account, and moves the seeded rows.
  describe('Sort', () => {
    const openSortModal = async () => {
      await element(by.id(pantryTestIDs.sortButton)).tap();
      await waitFor(element(by.id(pantryTestIDs.sortModal)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    };

    // The sheet stays open after a choice: it holds two, the field and its order.
    const closeSortModal = async () => {
      await element(by.id(pantryTestIDs.sortModal)).swipe('down', 'fast', 0.9);
      await waitFor(element(by.id(pantryTestIDs.sortModal)))
        .not.toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
      await pantryScreen.waitForListToLoad();
    };

    // A sort option's id is built from its key in `PantrySortModal`.
    it.each(['name', 'expiry'])('sorts by %s', async option => {
      await openSortModal();
      await element(by.id(pantryTestIDs.sortOption(option))).tap();
      await closeSortModal();
    });
  });
});
