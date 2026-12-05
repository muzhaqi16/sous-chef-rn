import { ListSyncHarness } from '#/test-utils/listSyncHarness';

/**
 * `sync/answer-ordering`, through the list's own hooks: an answer older than
 * the row the device holds never replaces it, and a newer one always lands.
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

describe("An answer older than the device's copy does not replace it", () => {
  it('keeps a confirmed tick when a read sent before it answers late', async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    const late = await harness.lateRead();

    await harness.act(view => view.toggleItem(milk!.id));
    expect(harness.server.line(milk!.id)?.isPurchased).toBe(true);
    await harness.deliver(late);

    await harness.until(
      view => view.bought.some(line => line.id === milk!.id),
      'Milk ticked',
    );
    expect(harness.view.toBuy.map(line => line.id)).toEqual([]);
  });

  it("keeps another member's rename when an earlier read answers after it", async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    const late = await harness.lateRead();
    harness.server.asMember(milk!.id, { itemName: 'Oat milk' });
    // The tick's answer carries the line as the server holds it, rename and all.
    await harness.act(view => view.toggleItem(milk!.id));
    await harness.until(
      view => view.bought.some(line => line.itemName === 'Oat milk'),
      'the rename shown on the line',
    );

    await harness.deliver(late);

    await harness.until(
      view => view.toBuy.length === 0,
      'the list caught up',
    );
    expect(harness.view.bought.map(line => line.itemName)).toEqual([
      'Oat milk',
    ]);
  });

  it("lands a late list's rows and keeps the renamed row's new name", async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    harness.server.holds('Bread');
    const late = await harness.lateRead();
    harness.server.asMember(milk!.id, { itemName: 'Oat milk' });
    await harness.act(view => view.toggleItem(milk!.id));
    await harness.until(
      view => view.bought.some(line => line.itemName === 'Oat milk'),
      'the rename shown on the line',
    );

    await harness.deliver(late);

    await harness.until(
      view => view.toBuy.some(line => line.itemName === 'Bread'),
      'Bread from the late read',
    );
    expect(harness.view.toBuy.map(line => line.itemName)).toEqual(['Bread']);
    expect(harness.view.bought.map(line => line.itemName)).toEqual([
      'Oat milk',
    ]);
  });
});

describe('Newer answers still land', () => {
  it("shows another member's change on the next answer", async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    harness.server.asMember(milk!.id, { itemName: 'Oat milk' });

    await harness.receive();

    await harness.until(
      view => view.toBuy.some(line => line.itemName === 'Oat milk'),
      'the rename',
    );
  });

  it('shows a field the server worked out again at the same version', async () => {
    const [milk] = harness.server.holds('Milk');
    await harness.boot();
    harness.server.rework(milk!.id, { quantity: 4 });

    await harness.receive();

    await harness.until(
      view =>
        view.toBuy.some(line => line.id === milk!.id && line.quantity === 4),
      'Milk x4',
    );
  });
});
