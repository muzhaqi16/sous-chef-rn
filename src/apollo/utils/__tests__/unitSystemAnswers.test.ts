import { makeCache } from '#apollo/cache';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { dropUnitSystemAnswers } from '#apollo/utils/unitSystemAnswers';
import { updateUserPreferencesWrite } from '#apollo/pendingWrites/sharedWrites';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';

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

describe('a settings write', () => {
  const replay = (input: Record<string, unknown>) => {
    const cache = makeCache();
    cache.restore({
      ROOT_QUERY: {
        __typename: 'Query',
        'consumptionUnitsForPantryItem({"pantryItemId":"p1"})': [],
      },
    });
    updateUserPreferencesWrite.write.online?.commit?.(
      cache,
      {
        id: 'write-1',
        operationName: operationNameOf(UpdateUserPreferencesDocument),
        document: UpdateUserPreferencesDocument,
        variables: { input },
        inputs: { fields: {} },
      },
      null,
    );
    return rootFields(cache);
  };

  it('drops the pickers when the answered write set the unit system', () => {
    expect(replay({ regional: { preferredUnitSystem: 'IMPERIAL' } })).toEqual([
      '__typename',
    ]);
  });

  it('keeps them for a settings write that left the unit system alone', () => {
    expect(replay({ regional: { language: 'es' } })).toContain(
      'consumptionUnitsForPantryItem({"pantryItemId":"p1"})',
    );
    expect(replay({ ui: { theme: 'DARK' } })).toContain(
      'consumptionUnitsForPantryItem({"pantryItemId":"p1"})',
    );
  });
});
