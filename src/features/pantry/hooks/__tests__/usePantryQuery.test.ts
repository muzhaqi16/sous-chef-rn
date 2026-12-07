import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useIsPantryQueryComplete } from '#store/useAppStore';
import { usePantryQuery } from '../usePantryQuery';

/** The signed-in person's home, its pantry holding oats and milk. */
const STOCKED = [
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aPantry({
    id: 'pantry-1',
    homeId: 'home-1',
    items: [
      aPantryItem({ id: 'i-oats', name: 'Oats' }),
      aPantryItem({ id: 'i-milk', name: 'Milk' }),
    ],
  }),
];

/** The read, and whether it says the pantry read settled. */
const readOver = (read: () => ReturnType<typeof usePantryQuery>) =>
  renderHookOnDevice(
    () => ({ read: read(), settled: useIsPantryQueryComplete() }),
    { seed: STOCKED },
  );

const names = (items: readonly { name: string }[]) =>
  items.map(({ name }) => name);

describe('usePantryQuery', () => {
  it('reads nothing with no pantry', () => {
    const { result } = readOver(() => usePantryQuery(undefined));

    expect(result.current.read.state).toMatchObject({
      pantryItems: [],
      loading: false,
      skipped: true,
    });
    expect(result.current.settled).toBe(false);
  });

  it('shows the stacks the pantry holds, and says the read settled', () => {
    const { result } = readOver(() => usePantryQuery('pantry-1'));

    expect(names(result.current.read.state.pantryItems).sort()).toEqual([
      'Milk',
      'Oats',
    ]);
    expect(result.current.read.state.totalCount).toBe(2);
    expect(result.current.read.state.loading).toBe(false);
    expect(result.current.settled).toBe(true);
  });

  it('filters and orders as asked', () => {
    const byName = [{ field: 'ITEM_NAME', direction: 'ASC' }] as const;
    const { result } = readOver(() =>
      usePantryQuery('pantry-1', null, [...byName]),
    );
    const searched = readOver(() =>
      usePantryQuery('pantry-1', { search: 'oat' }, [...byName]),
    );

    expect(names(result.current.read.state.pantryItems)).toEqual([
      'Milk',
      'Oats',
    ]);
    expect(names(searched.result.current.read.state.pantryItems)).toEqual([
      'Oats',
    ]);
  });

  it('stands down while skipped, and reads once the skip lifts', () => {
    let skip = true;
    const { result, rerender } = readOver(() =>
      usePantryQuery('pantry-1', null, null, { skip }),
    );

    expect(result.current.read.state.skipped).toBe(true);
    expect(result.current.read.state.pantryItems).toEqual([]);

    skip = false;
    rerender(undefined);

    expect(result.current.read.state.skipped).toBe(false);
    expect(result.current.read.state.pantryItems).toHaveLength(2);
  });
});
