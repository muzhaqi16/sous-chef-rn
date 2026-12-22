/**
 * Shopping list purchase: marking via the checkbox, and moving between the
 * Shopping and Purchased tabs.
 */

import { element, by, waitFor } from 'detox';
import { ShoppingListScreen } from '../../screens/ShoppingListScreen';
import { bootstrapAuthenticatedSession } from '../../helpers/auth';
import { relaunchToHomeTab } from '../../helpers/flows';
import { asTestUser, payloadOf } from '../../helpers/api';
import { generateItemName } from '../../helpers/data';
import { TIMEOUTS } from '../../helpers/waitFor';
import { generateEntityId } from '../../../src/utils/generateEntityId';
import { shoppingListTestIDs } from '../../../src/features/shoppingList/testIDs';

describe('Shopping List Purchase', () => {
  const shoppingListScreen = new ShoppingListScreen();

  // A list of its own: the cases tick its first line, or every one.
  const listName = generateItemName('Purchases');
  const id = generateEntityId();

  beforeAll(async () => {
    await bootstrapAuthenticatedSession();
    const { createShoppingList } = await asTestUser<{
      createShoppingList: { __typename: string };
    }>(
      'mutation ($input: CreateShoppingListInput!) { createShoppingList(input: $input) { __typename ... on Error { code message } } }',
      { input: { id, name: listName } },
    );
    payloadOf(createShoppingList, 'CreateShoppingListPayload');
  });

  afterAll(async () => {
    const { deleteShoppingList } = await asTestUser<{
      deleteShoppingList: { __typename: string };
    }>(
      'mutation ($input: DeleteShoppingListInput!) { deleteShoppingList(input: $input) { __typename ... on Error { code message } } }',
      { input: { id } },
    );
    payloadOf(deleteShoppingList, 'DeleteShoppingListPayload');
  });

  beforeEach(async () => {
    await relaunchToHomeTab();
    await shoppingListScreen.navigateToTab();
    // navigateToTab already calls waitForScreen internally
    await shoppingListScreen.selectList(listName);
  });

  describe('Mark as Purchased', () => {
    it('should mark item as purchased via checkbox and view in Purchased tab', async () => {
      await shoppingListScreen.waitForScreen(10000);

      const itemName = generateItemName('Purchase');
      await shoppingListScreen.addItem(itemName);

      await waitFor(element(by.text(itemName)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);

      const checkbox = element(
        by.id(shoppingListTestIDs.anyItemCheckbox()),
      ).atIndex(0);
      await waitFor(checkbox).toBeVisible().withTimeout(TIMEOUTS.DEFAULT);
      await checkbox.tap();

      await shoppingListScreen.openFilterTab('purchased');

      await waitFor(element(by.text(itemName)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);

      await shoppingListScreen.openFilterTab('shopping');
      await shoppingListScreen.waitForScreen();
    });
  });

  describe('Finished list', () => {
    it('says everything is checked off, and leads to what was bought', async () => {
      const itemName = generateItemName('Finish');
      await shoppingListScreen.addItem(itemName);
      await shoppingListScreen.checkOffEveryItem(listName);

      await shoppingListScreen.viewPurchased();

      await waitFor(element(by.text(itemName)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    });
  });

  describe('Shopping List Basic', () => {
    it('should verify shopping list is visible', async () => {
      await shoppingListScreen.waitForScreen(TIMEOUTS.DEFAULT);
    });

    it('should be able to add an item', async () => {
      const itemName = generateItemName('Bread');
      await shoppingListScreen.addItem(itemName);
      await waitFor(element(by.text(itemName)))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);
    });

    it('should be able to navigate between tabs', async () => {
      await shoppingListScreen.openFilterTab('purchased');
      await waitFor(shoppingListScreen.filterTab('purchased'))
        .toBeVisible()
        .withTimeout(TIMEOUTS.DEFAULT);

      await shoppingListScreen.openFilterTab('shopping');

      await shoppingListScreen.waitForScreen();
    });
  });
});
