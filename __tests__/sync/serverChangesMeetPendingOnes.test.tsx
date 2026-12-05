import { ListSyncHarness } from '#/test-utils/listSyncHarness';
import { StoreDepartment } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';

/**
 * `sync/offline-writes`: what the server holds meets a change it has not taken.
 * Another member's change shows under it, a merged add leaves one line, and a
 * stale edit settles from the server's line.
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

describe("Another member's change shows under a pending change", () => {
  it('shows a line renamed here and ticked elsewhere with both', async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.editLine(milk!.id, { itemName: 'Oat milk' }));
    harness.server.asMember(milk!.id, { isPurchased: true });

    await harness.online({ send: false });
    await harness.receive();

    await harness.until(
      view =>
        view.bought.some(
          line => line.id === milk!.id && line.itemName === 'Oat milk',
        ),
      'Oat milk, ticked',
    );
    expect(harness.server.line(milk!.id)?.itemName).toBe('Milk');
  });
});

describe('A merged add leaves one line', () => {
  it("shows one line with the server's quantity", async () => {
    harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.addItem({ itemName: 'Milk', quantity: 2 }));

    await harness.online();
    await harness.receive();

    await harness.until(
      view =>
        view.lines.filter(line => line.itemName === 'Milk').length === 1 &&
        view.lines.some(line => line.itemName === 'Milk' && line.quantity === 3),
      'one Milk line, x3',
    );
  });

  it('ticks the kept line when the added line was ticked before it was sent', async () => {
    const [held] = harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.addItem({ itemName: 'Milk', quantity: 2 }));
    await harness.until(
      view => view.toBuy.some(line => line.id !== held!.id && line.itemName === 'Milk'),
      'the added Milk line',
    );
    const added = harness.view.toBuy.find(
      line => line.id !== held!.id && line.itemName === 'Milk',
    )!;
    await harness.act(view => view.toggleItem(added.id));

    await harness.online();
    await harness.receive();

    expect(harness.server.line(held!.id)?.isPurchased).toBe(true);
    await harness.until(
      view =>
        view.lines.filter(line => line.itemName === 'Milk').length === 1 &&
        view.bought.some(line => line.id === held!.id),
      'one Milk line, ticked',
    );
  });
});

describe("A stale edit settles from the server's line", () => {
  it("applies an edit when another member changed a different field", async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.editLine(milk!.id, { quantity: '3' }));
    harness.server.asMember(milk!.id, { aisle: StoreDepartment.DairyEggs });

    await harness.online();
    await harness.receive();

    await harness.until(
      view =>
        view.toBuy.some(
          line =>
            line.id === milk!.id &&
            line.quantity === 3 &&
            line.aisle === StoreDepartment.DairyEggs,
        ),
      "Milk x3 in the member's aisle",
    );
    expect(harness.view.notSaved.changes).toEqual([]);
    expect(told).not.toHaveBeenCalled();
  });

  it("keeps the server's line when another member changed the same field", async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.editLine(milk!.id, { quantity: '3' }));
    harness.server.asMember(milk!.id, { quantity: 5 });

    await harness.online();
    await harness.receive();

    await harness.until(
      view =>
        view.toBuy.some(line => line.id === milk!.id && line.quantity === 5) &&
        view.notSaved.changes.length === 1,
      "the member's x5, the edit not saved",
    );
    expect(harness.server.line(milk!.id)?.quantity).toBe(5);
  });

  it('reports nothing when the line already holds what was set', async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    harness.offline();
    await harness.act(view => view.editLine(milk!.id, { quantity: '3' }));
    harness.server.asMember(milk!.id, { quantity: 3 });

    await harness.online();
    await harness.receive();

    await harness.until(
      view => view.toBuy.some(line => line.id === milk!.id && line.quantity === 3),
      'Milk x3',
    );
    expect(harness.view.notSaved.changes).toEqual([]);
    expect(told).not.toHaveBeenCalled();
  });
});
