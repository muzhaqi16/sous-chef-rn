import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { type Seed, seedDevice } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import { Telemetry } from '#services/telemetry';
import { useStore } from '#store';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';
import { useListShareOffer } from '../useListShareOffer';

const ME = { id: 'user-1', name: 'Me' };
const HOME = { id: 'home-1', name: 'Family' };

const lines = (toBuy: number, bought = 0) =>
  Array.from({ length: toBuy + bought }, (_, index) =>
    aListLine({
      id: `line-${index}`,
      name: `Item ${index}`,
      bought: index >= toBuy,
    }),
  );

/** The person's own list of five things to buy, unless said. */
const aList = (list: Partial<ShoppingListSeed> = {}) =>
  aShoppingList({ id: 'list-1', owner: ME, lines: lines(5), ...list });

interface Open {
  listId: string;
  inView: boolean;
}

/** The offer over the list on screen, whose lines count themselves. */
function useOfferOnScreen({ listId, inView }: Open) {
  const { unpurchased } = usePaginatedShoppingItems({ listId }).state;
  return useListShareOffer({
    listId,
    inView,
    toBuy: unpurchased.items.length,
  });
}

const openList = (
  seed: readonly Seed[],
  { listId = 'list-1', inView = true }: Partial<Open> = {},
) =>
  renderHookOnDevice(useOfferOnScreen, {
    initialProps: { listId, inView },
    seed: [anAccount({ id: ME.id }), ...seed],
  });

/** What the feed lands while the list is on screen. */
const lands = (...seeds: readonly Seed[]) => act(() => seedDevice(...seeds));

const counted = (event: string) =>
  jest
    .mocked(Telemetry.trackEvent)
    .mock.calls.filter(([name]) => name === event).length;

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('a list worth sharing', () => {
  it('is offered once its fifth item is added', () => {
    const { result } = openList([aList({ lines: lines(4) })]);
    expect(result.current.open).toBe(false);

    lands(aList());

    expect(result.current.open).toBe(true);
  });

  it('is offered in a home the person has to themselves', () => {
    const { result } = openList([aHome(HOME), aList({ home: HOME })]);

    expect(result.current.open).toBe(true);
  });

  it('is offered once everyone it was shared with is removed', () => {
    const { result } = openList([
      aList({ collaborators: [{ personId: 'ann', status: 'REMOVED' }] }),
    ]);

    expect(result.current.open).toBe(true);
  });
});

describe('a list that is not offered', () => {
  it.each([
    ['shared with someone', aList({ collaborators: [{ personId: 'ann' }] })],
    [
      'someone is invited to',
      aList({ collaborators: [{ personId: 'ann', status: 'PENDING' }] }),
    ],
    ['with four things to buy and more bought', aList({ lines: lines(4, 6) })],
    [
      'owned by someone else',
      aList({
        owner: { id: 'ann', name: 'Ann' },
        collaborators: [{ personId: ME.id }],
      }),
    ],
    ['in a home the device does not hold', aList({ home: HOME })],
  ])('is one %s', (_, list) => {
    const { result } = openList([list]);

    expect(result.current.open).toBe(false);
    expect(counted('list_share_offer_shown')).toBe(0);
  });

  it('is one in a home someone else is in', () => {
    const { result } = openList([
      aHome({ ...HOME, members: [{ userId: 'ann', name: 'Ann' }] }),
      aList({ home: HOME }),
    ]);

    expect(result.current.open).toBe(false);
  });
});

describe('the offer', () => {
  it('is made once per list, whatever is added after it is dismissed', () => {
    const { result, rerender } = openList([
      aList(),
      aList({ id: 'list-2', lines: [] }),
    ]);

    act(() => result.current.dismiss());
    lands(aList({ lines: lines(9) }));
    expect(result.current.open).toBe(false);

    // Another list is offered for itself.
    rerender({ listId: 'list-2', inView: true });
    lands(aList({ id: 'list-2' }));
    expect(result.current.open).toBe(true);

    rerender({ listId: 'list-1', inView: true });
    expect(result.current.open).toBe(false);
  });

  it('is not made again when the list opens anew, until the session ends', async () => {
    const first = openList([aList()]);
    expect(first.result.current.open).toBe(true);
    first.unmount();

    const again = openList([aList()]);
    expect(again.result.current.open).toBe(false);
    again.unmount();

    await act(() => useStore.getState().endSession('signed_out'));
    expect(openList([aList()]).result.current.open).toBe(true);
  });

  it('counts being shown and being taken, once each', () => {
    const { result } = openList([aList()]);
    lands(aList({ lines: lines(7) }));
    act(() => result.current.take());

    expect(result.current.open).toBe(false);
    expect(counted('list_share_offer_shown')).toBe(1);
    expect(counted('list_share_offer_taken')).toBe(1);
  });

  it('waits while the server is out of reach, then is made', () => {
    useStore.setState({ apiReachable: false });
    const { result } = openList([aList()]);
    expect(result.current.open).toBe(false);

    act(() => {
      useStore.setState({ apiReachable: true });
    });

    expect(result.current.open).toBe(true);
  });

  it('waits while the list is out of view, as behind store mode', () => {
    const { result, rerender } = openList([aList()], { inView: false });
    expect(result.current.open).toBe(false);
    expect(counted('list_share_offer_shown')).toBe(0);

    rerender({ listId: 'list-1', inView: true });
    expect(result.current.open).toBe(true);

    // Leaving for a screen over the list and coming back finds it still open.
    rerender({ listId: 'list-1', inView: false });
    expect(result.current.open).toBe(true);
  });
});
