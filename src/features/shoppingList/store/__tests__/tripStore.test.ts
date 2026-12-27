import { renderHook, waitFor } from '@testing-library/react-native';
import { zustandStorage } from '#store/deviceStorage';

const ALDI = { id: 'store-1', name: 'ALDI' };
const GIANT_EAGLE = { id: 'store-2', name: 'Giant Eagle' };

/** The store as the app meets it: its module loads at its first use. */
const firstUse = () => require('../tripStore') as typeof import('../tripStore');

describe('the trips a device keeps', () => {
  it('hold the one started as they load beside those kept before', async () => {
    const trips = { earlier: { store: ALDI, lastActiveAt: Date.now() } };
    await zustandStorage.setItem(
      'sous-chef-shopping-trips',
      JSON.stringify({ state: { trips }, version: 1 }),
    );
    const { startTrip, useTripOn } = firstUse();

    startTrip('new', GIANT_EAGLE);

    const { result } = renderHook(() => [
      useTripOn('earlier'),
      useTripOn('new'),
    ]);
    await waitFor(() => expect(result.current).toEqual([ALDI, GIANT_EAGLE]));
  });
});
