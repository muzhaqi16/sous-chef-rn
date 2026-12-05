import { makeCache } from '#apollo/cache';
import { dropUnitSystemAnswers } from '#apollo/utils/unitSystemAnswers';

const rootFields = (cache: ReturnType<typeof makeCache>) =>
  Object.keys(cache.extract().ROOT_QUERY ?? {});

describe('dropUnitSystemAnswers', () => {
  it('drops both pickers, so each is asked again in the new system', () => {
    const cache = makeCache();
    cache.restore({
      ROOT_QUERY: {
        __typename: 'Query',
        'consumptionUnitsForPantryItem({"pantryItemId":"p1"})': [],
        'restockUnitsForPantryItem({"pantryItemId":"p1"})': [],
        me: null,
      },
    });

    dropUnitSystemAnswers(cache);

    expect(rootFields(cache)).toEqual(['__typename', 'me']);
  });
});
