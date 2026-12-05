import { ListSyncHarness } from '#/test-utils/listSyncHarness';
import { DeleteShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';

/**
 * `sync/offline-writes`, for a list's delete: the list goes at once, stays gone
 * once the server answers, and comes back with its lines when it is refused.
 */

jest.mock('#apollo/links/index', () => ({
  createLink: () =>
    jest
      .requireActual<typeof import('#/test-utils/listSyncHarness')>(
        '#/test-utils/listSyncHarness',
      )
      .harnessLink(),
}));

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
