import { ListSyncHarness } from '#/test-utils/listSyncHarness';

/**
 * `sync/offline-writes` § A change shows at once: a change to a list shows as
 * soon as it is made, with or without the server.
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

it('shows a line ticked offline as ticked at once', async () => {
  const [milk] = harness.server.holds('Milk');
  await harness.boot();
  expect(harness.view.toBuy.map(line => line.id)).toEqual([milk!.id]);
  harness.offline();

  await harness.act(view => view.toggleItem(milk!.id));

  await harness.until(
    view =>
      view.bought.some(line => line.id === milk!.id && line.isPurchased) &&
      !view.toBuy.some(line => line.id === milk!.id),
    'Milk ticked',
  );
  expect(harness.server.line(milk!.id)?.isPurchased).toBe(false);
});

it('shows a line added offline on the list at once', async () => {
  harness.server.holds('Milk');
  await harness.boot();
  harness.offline();

  await harness.act(view => view.addItem({ itemName: 'Eggs', quantity: 12 }));

  await harness.until(
    view =>
      view.toBuy.some(line => line.itemName === 'Eggs' && line.quantity === 12),
    'Eggs x12 to buy',
  );
  expect([...harness.server.lines.values()].map(line => line.itemName)).toEqual(
    ['Milk'],
  );
});
