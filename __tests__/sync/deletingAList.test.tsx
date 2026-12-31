import { ListSyncHarness } from '#/test-utils/listSyncHarness';
import {
  BulkDeleteShoppingListsDocument,
  DeleteShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';

/**
 * `sync/offline-writes`, for a list's delete, one or several at once: a list goes
 * at once, stays gone once the server answers, and comes back with its lines when
 * it is refused.
 */

let harness: ListSyncHarness;

beforeEach(() => {
  harness = new ListSyncHarness();
});

afterEach(async () => {
  await harness.stop();
  jest.restoreAllMocks();
});

const names = (lines: readonly { itemName: string }[]) =>
  lines.map(line => line.itemName);

/** The account holds a second list, "Weekend", with two lines. */
async function withWeekendList() {
  harness.server.holdsList('list-2', 'Weekend', 'Bread', 'Eggs');
  await harness.boot();
  await harness.until(
    view => view.lists.includes('Weekend'),
    'the Weekend list shown',
  );
}

describe('A deleted list', () => {
  it('goes at once, and stays gone once the server answers', async () => {
    await withWeekendList();
    harness.offline();

    await harness.act(view => view.deleteList('list-2'));

    expect(harness.view.lists).toEqual(['Groceries']);
    await harness.online();
    await harness.receive();
    expect(harness.server.hasList('list-2')).toBe(false);
    expect(harness.view.lists).toEqual(['Groceries']);
  });

  it('comes back with its lines when the server refuses it', async () => {
    await withWeekendList();
    harness.server.refuseNext(DeleteShoppingListDocument);

    const deleted = await harness.act(view => view.deleteList('list-2'));

    expect(deleted).toBe(false);
    await harness.until(
      view => view.lists.includes('Weekend'),
      'the Weekend list back',
    );
    await harness.open('list-2');
    expect(names(harness.view.toBuy).sort()).toEqual(['Bread', 'Eggs']);
  });
});

describe('Several lists deleted at once', () => {
  it('go in one request once back online, and only the one refused comes back', async () => {
    harness.server.holdsList('list-3', 'Party', 'Cake');
    harness.server.holdsList('list-4', 'Camping', 'Rope');
    await withWeekendList();
    harness.server.keepsFromDeletion('list-2');
    harness.offline();

    await harness.act(view => view.deleteLists(['list-2', 'list-3', 'list-4']));
    expect(harness.view.lists).toEqual(['Groceries']);
    harness.server.hasErased('list-4');
    await harness.online();
    await harness.until(
      view => view.notSaved.changes.length === 1,
      'the refused delete listed',
    );
    await harness.receive();

    expect(harness.server.received(BulkDeleteShoppingListsDocument)).toBe(1);
    expect(harness.view.notSaved.changes).toMatchObject([{ name: 'Weekend' }]);
    expect(harness.view.lists.sort()).toEqual(['Groceries', 'Weekend']);
    await harness.open('list-2');
    expect(names(harness.view.toBuy).sort()).toEqual(['Bread', 'Eggs']);
  });
});
