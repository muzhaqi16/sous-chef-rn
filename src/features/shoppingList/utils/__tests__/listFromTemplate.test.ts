import {
  listFromTemplate,
  type CopyableLine,
  type CopyableList,
} from '../listFromTemplate';

/**
 * A copy is the source's settings plus every line with its details, whatever
 * its purchase state, each landing unpurchased under a fresh id.
 */

let minted = 0;
const mintId = () => `line-${++minted}`;

const line = (over: Partial<CopyableLine> = {}): CopyableLine => ({
  id: 'src-1',
  itemName: 'Tomatoes',
  quantity: 2,
  quantityInput: '2',
  categoryName: 'Produce',
  notes: 'ripe',
  unitLabel: 'pc',
  unitId: 'unit-1',
  itemId: 'item-1',
  positionKey: 'a0',
  brandName: 'Mutti',
  netWeight: 14,
  netWeightUnitId: 'unit-oz',
  priority: 2,
  estimatedPrice: { amount: 1.5, currencyCode: 'USD' },
  preferredStore: { id: 'store-1', name: 'Corner Shop' },
  movedToAisle: 'PANTRY',
  ...over,
});

const source = (over: Partial<CopyableList> = {}): CopyableList => ({
  id: 'template-1',
  name: 'Weekly Staples',
  description: 'Every week',
  budgetAmount: { amount: 40, currencyCode: 'USD' },
  tags: ['staples'],
  homeId: 'home-1',
  lines: [line()],
  ...over,
});

beforeEach(() => {
  minted = 0;
});

describe('listFromTemplate', () => {
  it('carries the settings a new list holds', () => {
    const { list } = listFromTemplate(source(), {
      name: 'Groceries',
      currency: 'USD',
      mintId,
    });

    expect(list).toEqual({
      name: 'Groceries',
      description: 'Every week',
      budget: { amount: 40, currencyCode: 'USD' },
      tags: ['staples'],
      homeId: 'home-1',
    });
  });

  // The new list is in its creator's currency, which refuses another's amount.
  it("leaves out the budget and prices in another currency than the new list's", () => {
    const { list, lines } = listFromTemplate(source(), {
      name: 'Groceries',
      currency: 'EUR',
      mintId,
    });

    expect(list).not.toHaveProperty('budget');
    expect(lines).toMatchObject([{ brandName: 'Mutti', estimatedPrice: null }]);
  });

  // The API refuses a line whose store its list's home can't see.
  it.each([
    ['the same home', undefined, 'home-1', { id: 'store-1' }],
    ['another home', 'home-2', 'home-2', null],
    ['no home', null, undefined, null],
  ])(
    "keeps each line's store only within its home: %s",
    (_where, homeId, copiedTo, preferredStore) => {
      const { list, lines } = listFromTemplate(source(), {
        name: 'Groceries',
        currency: 'USD',
        homeId,
        mintId,
      });

      expect(list.homeId).toBe(copiedTo);
      expect(lines).toMatchObject([{ preferredStore, movedToAisle: 'PANTRY' }]);
    },
  );

  it('omits a setting the source does not carry rather than holding null', () => {
    const { list } = listFromTemplate(
      source({
        description: null,
        budgetAmount: null,
        tags: null,
        homeId: null,
      }),
      { name: 'Groceries', currency: 'USD', mintId },
    );

    expect(list).toEqual({ name: 'Groceries' });
  });

  it('mints one id per line', () => {
    const { lines } = listFromTemplate(
      source({ lines: [line({ id: 'a' }), line({ id: 'b' })] }),
      { name: 'Groceries', currency: 'USD', mintId },
    );

    expect(lines.map(l => l.id)).toEqual(['line-1', 'line-2']);
  });

  it('carries each line as it shows, with every detail the person gave it', () => {
    const { lines } = listFromTemplate(source(), {
      name: 'G',
      currency: 'USD',
      mintId,
    });

    expect(lines).toEqual([
      {
        id: 'line-1',
        name: 'Tomatoes',
        itemId: 'item-1',
        unitId: 'unit-1',
        unitLabel: 'pc',
        quantity: 2,
        quantityInput: '2',
        categoryName: 'Produce',
        notes: 'ripe',
        positionKey: 'a0',
        brandName: 'Mutti',
        netWeight: 14,
        netWeightUnitId: 'unit-oz',
        priority: 2,
        estimatedPrice: { amount: 1.5, currencyCode: 'USD' },
        preferredStore: { id: 'store-1', name: 'Corner Shop' },
        movedToAisle: 'PANTRY',
      },
    ]);
  });

  it('keeps a line with no catalog item by its written name', () => {
    const { lines, skipped } = listFromTemplate(
      source({ lines: [line({ itemId: null, unitId: null })] }),
      { name: 'G', currency: 'USD', mintId },
    );

    expect(skipped).toEqual([]);
    expect(lines).toMatchObject([
      { name: 'Tomatoes', itemId: null, unitId: null, unitLabel: 'pc' },
    ]);
  });

  it('reports a line naming neither an item nor a name rather than sending it blank', () => {
    const { lines, skipped } = listFromTemplate(
      source({ lines: [line({ id: 'ghost', itemId: null, itemName: null })] }),
      { name: 'G', currency: 'USD', mintId },
    );

    expect(lines).toEqual([]);
    expect(skipped).toEqual([
      { sourceId: 'ghost', reason: 'line-names-nothing' },
    ]);
  });

  it('completes for the lines it can copy when one cannot be expressed', () => {
    const { lines, skipped } = listFromTemplate(
      source({
        lines: [
          line({ id: 'ok' }),
          line({ id: 'ghost', itemId: null, itemName: null }),
        ],
      }),
      { name: 'G', currency: 'USD', mintId },
    );

    expect(lines).toHaveLength(1);
    expect(skipped).toHaveLength(1);
  });

  it('copies an empty template as an empty list rather than refusing', () => {
    const { list, lines, skipped } = listFromTemplate(source({ lines: [] }), {
      name: 'Groceries',
      currency: 'USD',
      mintId,
    });

    expect(list.name).toBe('Groceries');
    expect(lines).toEqual([]);
    expect(skipped).toEqual([]);
  });
});
