import { act, renderHook } from '@testing-library/react-native';
import type { MadeList } from '#features/mealPlan/domain/madeList';
import { zustandStorage } from '#store/deviceStorage';

const made = (lineId: string): MadeList => ({
  lineIds: [lineId],
  atHome: [],
  toCheck: [],
  pantryId: null,
  inDoubt: [],
  isCheckOffered: false,
  isPartlyChecked: false,
});

/** The store as the app meets it: its module loads at its first use. */
const firstUse = () => require('../madeLists') as typeof import('../madeLists');

describe('what making a list decided', () => {
  it('is kept beside the lists made before, and in place of the oldest', async () => {
    await zustandStorage.setItem(
      'sous-chef-made-lists',
      JSON.stringify({ state: { lists: { earlier: made('a') } }, version: 2 }),
    );
    const { updateMadeList, useMadeList } = firstUse();
    const kept = (listId: string) =>
      renderHook(() => useMadeList(listId)).result.current;

    await act(() => updateMadeList('new', () => made('b')));

    expect(kept('new')).toEqual(made('b'));
    expect(kept('earlier')).toEqual(made('a'));

    for (let at = 1; at < 20; at++) {
      await act(() => updateMadeList(`later-${at}`, () => made(`${at}`)));
    }

    expect(kept('earlier')).toBeUndefined();
    expect(kept('new')).toEqual(made('b'));
  });
});
