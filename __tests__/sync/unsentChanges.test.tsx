import { ListSyncHarness } from '#/test-utils/listSyncHarness';
import {
  AddItemToShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';

/**
 * `sync/offline-writes`: a change the server has not taken survives a restart,
 * is sent once the server can be reached, takes effect once however often it
 * is sent, and reaches the server after what it depends on.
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

describe('An unsent change survives a restart', () => {
  it('keeps a line added offline when the app is reopened offline', async () => {
    harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.addItem({ itemName: 'Eggs' }));

    await harness.restart();

    await harness.until(
      view => names(view.toBuy).includes('Eggs'),
      'Eggs after the restart',
    );
  });

  it('shows a change killed while sending, and sends it again', async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    const applied = harness.server.loseNextReply(UpdateShoppingListItemDocument);
    harness.begin(view => view.toggleItem(milk!.id));
    await applied;

    await harness.restart();

    await harness.until(
      view => view.bought.some(line => line.id === milk!.id),
      'Milk ticked after the restart',
    );
    await harness.drain();
    expect(harness.server.line(milk!.id)?.isPurchased).toBe(true);
    expect(harness.view.pendingCount).toBe(0);
  });
});

describe('A change is sent once the server can be reached', () => {
  it('sends ticks made offline when the connection comes back', async () => {
    const [milk, eggs] = harness.server.holds('Milk', 'Eggs');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.toggleItem(milk!.id));
    await harness.act(view => view.toggleItem(eggs!.id));
    await harness.until(view => view.bought.length === 2, 'both ticked');
    const from = harness.renders.length;

    await harness.online();

    const throughout = harness.renders.slice(from);
    expect(throughout.length).toBeGreaterThan(0);
    expect(throughout.every(view => view.toBuy.length === 0)).toBe(true);

    expect(harness.server.line(milk!.id)?.isPurchased).toBe(true);
    expect(harness.server.line(eggs!.id)?.isPurchased).toBe(true);
    expect(names(harness.view.bought).sort()).toEqual(['Eggs', 'Milk']);
    expect(harness.view.pendingCount).toBe(0);
  });
});

describe('A change sent twice takes effect once', () => {
  it('holds one line for an add whose reply was lost', async () => {
    harness.server.holds('Milk');
    await harness.boot();
    const applied = harness.server.loseNextReply(AddItemToShoppingListDocument);
    harness.begin(view => view.addItem({ itemName: 'Eggs' }));
    await applied;

    await harness.restart();
    await harness.drain();

    await harness.log.requested(AddItemToShoppingListDocument, 2);
    expect(
      [...harness.server.lines.values()].filter(line => line.itemName === 'Eggs'),
    ).toHaveLength(1);
    await harness.receive();
    expect(names(harness.view.toBuy).filter(name => name === 'Eggs')).toHaveLength(1);
  });

  it('shows the quantity set for an edit whose reply was lost', async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    const applied = harness.server.loseNextReply(UpdateShoppingListItemDocument);
    harness.begin(view => view.editLine(milk!.id, { quantity: '3' }));
    await applied;

    await harness.restart();
    await harness.drain();

    expect(harness.server.line(milk!.id)?.quantity).toBe(3);
    await harness.receive();
    expect(harness.view.toBuy.find(line => line.id === milk!.id)?.quantity).toBe(3);
  });
});

describe('Changes reach the server in the order they depend on', () => {
  it('sends a list created offline before the lines added to it', async () => {
    await harness.boot();
    harness.offline();
    const created = await harness.act(view => view.createList('Party'));
    if (created.status !== 'created') throw new Error('the list was not made');
    const listId = created.shoppingList.id;
    await harness.open(listId);
    await harness.act(view => view.addItem({ itemName: 'Chips' }));
    await harness.act(view => view.addItem({ itemName: 'Salsa' }));

    await harness.online();

    expect(harness.server.lists.has(listId)).toBe(true);
    expect(
      [...harness.server.lines.values()]
        .filter(line => line.listId === listId)
        .map(line => line.itemName)
        .sort(),
    ).toEqual(['Chips', 'Salsa']);
    expect(harness.refused()).toEqual([]);
  });

  it('sends a line added then edited offline with the edit', async () => {
    await harness.boot();
    harness.offline();
    await harness.act(view => view.addItem({ itemName: 'Eggs', quantity: 6 }));
    await harness.until(view => names(view.toBuy).includes('Eggs'), 'Eggs');
    const eggs = harness.view.toBuy.find(line => line.itemName === 'Eggs')!;
    await harness.act(view => view.editLine(eggs.id, { quantity: '12' }));

    await harness.online();

    const sent = [...harness.server.lines.values()].find(
      line => line.itemName === 'Eggs',
    );
    expect(sent?.quantity).toBe(12);
    expect(harness.refused()).toEqual([]);
  });
});
