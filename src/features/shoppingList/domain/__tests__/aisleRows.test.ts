import {
  groupByAisle,
  linesInAisle,
} from '#features/shoppingList/domain/aisleRows';
import type { ShoppingListRowItem } from '#features/shoppingList/domain/listRow';

/** A line to buy, under the aisle the server names. */
const line = (id: string, storeDepartment: string): ShoppingListRowItem => ({
  id,
  isPurchased: false,
  positionKey: id,
  storeDepartment,
});

const ids = (entries: ReturnType<typeof groupByAisle>) =>
  entries.map(entry => entry.id);

describe('groupByAisle', () => {
  const milk = line('milk', 'DAIRY_EGGS');
  const apples = line('apples', 'PRODUCE');
  const soap = line('soap', 'OTHER');
  const peas = line('peas', 'FROZEN');
  const yogurt = line('yogurt', 'DAIRY_EGGS');

  it("puts each aisle's lines under its heading, in the route's walk", () => {
    const grouped = groupByAisle(
      [milk, apples, yogurt],
      ['PRODUCE', 'DAIRY_EGGS'],
    );

    expect(ids(grouped)).toEqual([
      'aisle:PRODUCE',
      'apples',
      'aisle:DAIRY_EGGS',
      'milk',
      'yogurt',
    ]);
    expect(grouped[2]).toMatchObject({ count: 2 });
  });

  // Offline with no cached route, or a route naming fewer aisles than the list.
  it('follows the route with the aisles it leaves out, in list order, OTHER last', () => {
    const grouped = groupByAisle([soap, peas, milk, apples], ['DAIRY_EGGS']);

    expect(ids(grouped)).toEqual([
      'aisle:DAIRY_EGGS',
      'milk',
      'aisle:FROZEN',
      'peas',
      'aisle:PRODUCE',
      'apples',
      'aisle:OTHER',
      'soap',
    ]);
  });

  it('places OTHER where the route walks it', () => {
    const grouped = groupByAisle([milk, soap], ['OTHER', 'DAIRY_EGGS']);

    expect(ids(grouped)).toEqual([
      'aisle:OTHER',
      'soap',
      'aisle:DAIRY_EGGS',
      'milk',
    ]);
  });

  it('reads a department, or a route stop, this build does not know as OTHER', () => {
    const grouped = groupByAisle(
      [line('wipes', 'HARDWARE'), milk],
      ['HARDWARE', 'DAIRY_EGGS'],
    );

    expect(ids(grouped)).toEqual([
      'aisle:DAIRY_EGGS',
      'milk',
      'aisle:OTHER',
      'wipes',
    ]);
  });

  // FlashList re-renders every cell whose item changes identity.
  it('hands back the same entries for the same lines and route', () => {
    const rows = [milk, apples];
    const route = ['PRODUCE'];

    expect(groupByAisle(rows, route)).toBe(groupByAisle(rows, route));
    expect(groupByAisle(rows, route)).not.toBe(groupByAisle(rows, null));
  });
});

describe('linesInAisle', () => {
  const milk = line('milk', 'DAIRY_EGGS');
  const apples = line('apples', 'PRODUCE');
  const yogurt = line('yogurt', 'DAIRY_EGGS');
  const grouped = groupByAisle(
    [milk, apples, yogurt],
    ['PRODUCE', 'DAIRY_EGGS'],
  );

  it("hands back one aisle's lines without its heading", () => {
    expect(linesInAisle(grouped, 'DAIRY_EGGS')).toEqual([milk, yogurt]);
    expect(linesInAisle(grouped, 'FROZEN')).toEqual([]);
  });

  it('hands back the same lines for the same list and aisle', () => {
    expect(linesInAisle(grouped, 'PRODUCE')).toBe(
      linesInAisle(grouped, 'PRODUCE'),
    );
  });
});
