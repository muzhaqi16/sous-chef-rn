import { ListSyncHarness } from '#/test-utils/listSyncHarness';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { toastService } from '#services/toastService';

/**
 * `sync/offline-writes`: a change the server refuses for good shows the
 * server's version, is kept for the person to retry or discard, and takes the
 * changes made behind a refused create with it.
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
let told: jest.SpyInstance;

beforeEach(() => {
  harness = new ListSyncHarness();
  // The global setup mocks the service, so this is its mock: clear it.
  told = jest.spyOn(toastService, 'error').mockImplementation();
  told.mockClear();
});

afterEach(async () => {
  await harness.stop();
  jest.restoreAllMocks();
});

const names = (lines: readonly { itemName: string }[]) =>
  lines.map(line => line.itemName);

/** A list created offline with two lines, its create about to be refused. */
async function refusedListWithLines() {
  await harness.boot();
  harness.offline();
  const created = await harness.act(view => view.createList('Party'));
  if (created.status !== 'created') throw new Error('the list was not made');
  const listId = created.shoppingList.id;
  await harness.open(listId);
  await harness.act(view => view.addItem({ itemName: 'Chips' }));
  await harness.act(view => view.addItem({ itemName: 'Salsa' }));
  harness.server.refuseNext(CreateShoppingListDocument);
  await harness.online();
  return listId;
}

describe('A refused change shows the server\'s version', () => {
  it('takes a refused add off the list', async () => {
    harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.addItem({ itemName: 'Eggs' }));
    await harness.until(view => names(view.toBuy).includes('Eggs'), 'Eggs');
    harness.server.refuseNext(AddItemToShoppingListDocument);

    await harness.online();

    await harness.until(
      view => !names(view.lines).includes('Eggs'),
      'Eggs gone from the list',
    );
    expect(names(harness.view.toBuy)).toEqual(['Milk']);
  });

  it("shows the server's quantity after a refused edit", async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.editLine(milk!.id, { quantity: '5' }));
    await harness.until(
      view => view.toBuy.some(line => line.id === milk!.id && line.quantity === 5),
      'Milk x5',
    );
    harness.server.refuseNext(UpdateShoppingListItemDocument);

    await harness.online();

    await harness.until(
      view => view.toBuy.some(line => line.id === milk!.id && line.quantity === 1),
      'Milk back at x1',
    );
  });
});

describe('A refused change is kept for the person', () => {
  it('tells the person and lists the change with retry and discard', async () => {
    harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.addItem({ itemName: 'Eggs' }));
    harness.server.refuseNext(AddItemToShoppingListDocument);

    await harness.online();

    await harness.until(
      view => view.notSaved.changes.length === 1,
      'one change not saved',
    );
    expect(told).toHaveBeenCalled();
    expect(harness.view.notSaved.changes[0]).toMatchObject({ canRetry: true });
  });

  it('sends nothing for a discarded change', async () => {
    harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.addItem({ itemName: 'Eggs' }));
    harness.server.refuseNext(AddItemToShoppingListDocument);
    await harness.online();
    await harness.until(view => view.notSaved.changes.length === 1, 'refused');
    const [change] = harness.view.notSaved.changes;

    await harness.act(async view => view.notSaved.discard(change!.id));
    await harness.drain();

    await harness.until(view => view.notSaved.changes.length === 0, 'discarded');
    expect(harness.server.received(AddItemToShoppingListDocument)).toBe(1);
    expect(names([...harness.server.lines.values()])).toEqual(['Milk']);
  });
});

describe('Changes behind a refused create go with it', () => {
  it('reports only the refused list create', async () => {
    await refusedListWithLines();

    await harness.until(
      view => view.notSaved.changes.length === 1,
      'one change not saved',
    );
    expect(harness.server.lines.size).toBe(0);
  });

  it('sends the lines after the list when the create is retried', async () => {
    const listId = await refusedListWithLines();
    await harness.until(view => view.notSaved.changes.length === 1, 'refused');
    const [change] = harness.view.notSaved.changes;

    await harness.act(view => view.notSaved.retry(change!.id));

    expect(harness.server.lists.has(listId)).toBe(true);
    expect(
      [...harness.server.lines.values()]
        .filter(line => line.listId === listId)
        .map(line => line.itemName)
        .sort(),
    ).toEqual(['Chips', 'Salsa']);
  });

  it('discards the lines with the list', async () => {
    const listId = await refusedListWithLines();
    await harness.until(view => view.notSaved.changes.length === 1, 'refused');
    const [change] = harness.view.notSaved.changes;

    await harness.act(async view => view.notSaved.discard(change!.id));
    await harness.drain();

    expect(harness.server.lists.has(listId)).toBe(false);
    expect(harness.server.lines.size).toBe(0);
    await harness.until(
      view => view.notSaved.changes.length === 0 && view.pendingCount === 0,
      'nothing left to send',
    );
    expect(harness.server.received(CreateShoppingListDocument)).toBe(1);
  });
});
