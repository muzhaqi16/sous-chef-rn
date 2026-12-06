import { anAccount } from '#/test-utils/builders/account';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { useListAsksPrice, useListTracksPrices } from '../useListAsksPrice';

// The long-press sheet gathers prices before Budget & prices is on, so a list
// tracks them whatever the switch; recording asks only with prices on. A list
// not read yet tracks them, as tracking is on by default.
describe('a list asking what a line cost', () => {
  it.each([
    ['a list that tracks prices', true, true, true, true],
    ['a list that does not', true, false, false, false],
    ['prices off, a list that tracks', false, true, false, true],
    ['prices off, a list that does not', false, false, false, false],
    ['a list the device has not read yet', true, null, true, true],
  ])('on %s', (_case, pricesOn, tracksPrices, asks, tracks) => {
    const seed: Seed[] = [anAccount({ pricesOn })];
    if (tracksPrices !== null) {
      seed.push(aShoppingList({ id: 'list-1', tracksPrices }));
    }

    const { result } = renderHookOnDevice(
      () => ({
        asks: useListAsksPrice('list-1'),
        tracks: useListTracksPrices('list-1'),
      }),
      { seed },
    );

    expect(result.current).toEqual({ asks, tracks });
  });
});
