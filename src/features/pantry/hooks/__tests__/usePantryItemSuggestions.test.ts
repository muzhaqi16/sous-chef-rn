import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { displayNames } from '#/test-utils/builders/itemNames';
import { aPantry } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { inLanguage } from '#/test-utils/inLanguage';
import { GetPantryItemSuggestionsDocument } from '#features/pantry/graphql/pantry.generated';
import { requirePlatform } from '#platform/install';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { usePantryItemSuggestions } from '../usePantryItemSuggestions';

const prefetch = jest
  .spyOn(requirePlatform('imagePrefetch'), 'prefetch')
  .mockImplementation();

const TODAY = todayKey();

/** A suggested food; a low-stock or expiring one also says what it has left. */
interface Row {
  id: string;
  name?: string;
  displayNames?: ReturnType<typeof displayNames>;
  imageUrl?: string | null;
  /** What a held stack holds, in its own unit. */
  currentAmount?: { value: number; unitId: string } | null;
  defaultUnitId?: string | null;
  defaultUnit?: {
    id: string;
    symbol: string;
    type?: 'COUNT';
    localizedSymbolForms: { one: string; other: string };
  } | null;
  daysUntilExpiry?: number | null;
}

interface Sections {
  lowStock?: Row[];
  expiringSoon?: Row[];
  recentlyDeleted?: Row[];
  frequentlyAdded?: Row[];
  popular?: Row[];
}

const MILK: Row = {
  id: 'sug-1',
  name: 'Milk',
  imageUrl: 'https://cdn.test/milk.jpg',
};

const row = (over: Row) => ({
  itemId: `item-${over.id}`,
  categoryName: null,
  pantryItemId: null,
  defaultUnitId: null,
  ...over,
});

/** A server suggesting these, each in its section. */
const suggesting = ({
  lowStock = [],
  expiringSoon = [],
  recentlyDeleted = [],
  frequentlyAdded = [],
  popular = [],
}: Sections = {}) =>
  new EdgeServer().answers(GetPantryItemSuggestionsDocument, {
    pantry: {
      id: 'pantry-1',
      suggestions: {
        lowStock: lowStock.map(over => ({
          ...row(over),
          source: 'LOW_STOCK' as const,
          currentAmount: null,
          defaultUnit: null,
          ...over,
        })),
        expiringSoon: expiringSoon.map(over => ({
          ...row(over),
          source: 'EXPIRING_SOON' as const,
          daysUntilExpiry: null,
          ...over,
        })),
        recentlyDeleted: recentlyDeleted.map(over => ({
          ...row(over),
          source: 'RECENTLY_DELETED' as const,
        })),
        frequentlyAdded: frequentlyAdded.map(over => ({
          ...row(over),
          source: 'FREQUENTLY_ADDED' as const,
        })),
        popular: popular.map(over => ({
          ...row(over),
          source: 'POPULAR' as const,
        })),
      },
    },
  });

function renderSuggestions(
  server: EdgeServer,
  options: Partial<Parameters<typeof usePantryItemSuggestions>[0]> = {},
) {
  return renderHookOnDevice(
    () => usePantryItemSuggestions({ pantryId: 'pantry-1', ...options }),
    { seed: [anAccount(), aPantry({ id: 'pantry-1' })], link: server.link },
  );
}

/** The suggestions once the server has answered. */
async function answered(server: EdgeServer) {
  const { result } = renderSuggestions(server);
  await server.answered(GetPantryItemSuggestionsDocument);
  return result;
}

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('usePantryItemSuggestions', () => {
  it('is loading until the server answers', async () => {
    const server = suggesting({ lowStock: [MILK] }).holds(
      GetPantryItemSuggestionsDocument,
    );
    const { result } = renderSuggestions(server);
    await server.receives(GetPantryItemSuggestionsDocument);

    expect(result.current.state).toBe('loading');
    expect(result.current.grouped.lowStock).toEqual([]);

    await server.release(GetPantryItemSuggestionsDocument);
    expect(result.current.state).toBe('ready');
  });

  it('shows each row with its image, and none for a row without one', async () => {
    const result = await answered(
      suggesting({ lowStock: [MILK, { id: 'sug-2', imageUrl: null }] }),
    );

    expect(
      (result.current.grouped.lowStock ?? []).map(({ imageUrl }) => imageUrl),
    ).toEqual(['https://cdn.test/milk.jpg', null]);
  });

  it('groups suggestions by section', async () => {
    const result = await answered(
      suggesting({
        lowStock: [{ id: '1' }, { id: '3' }],
        expiringSoon: [{ id: '2' }],
        popular: [{ id: '4' }],
        frequentlyAdded: [{ id: '5' }],
        recentlyDeleted: [{ id: '6' }],
      }),
    );

    const ids = (rows: readonly { id: string }[] = []) =>
      rows.map(({ id }) => id);
    expect(ids(result.current.grouped.lowStock)).toEqual(['1', '3']);
    expect(ids(result.current.grouped.expiringSoon)).toEqual(['2']);
    expect(ids(result.current.grouped.popular)).toEqual(['4']);
    expect(ids(result.current.grouped.frequentlyAdded)).toEqual(['5']);
    expect(ids(result.current.grouped.recentlyDeleted)).toEqual(['6']);
  });

  it("names a catalog food in the app's language, and an entry as the pantry has it", async () => {
    const result = await answered(
      suggesting({
        lowStock: [{ id: '1', name: 'Milk' }],
        recentlyDeleted: [{ id: '2', name: 'Milk' }],
        frequentlyAdded: [
          {
            id: '3',
            name: 'Milk',
            displayNames: displayNames({ es: 'Leche' }),
          },
        ],
        popular: [
          {
            id: '4',
            name: 'Eggs',
            displayNames: displayNames({ es: 'Huevos' }),
          },
        ],
      }),
    );

    await inLanguage('es', () => {
      const { lowStock, recentlyDeleted, frequentlyAdded, popular } =
        result.current.grouped;
      expect(
        [lowStock, recentlyDeleted, frequentlyAdded, popular].map(
          rows => rows?.[0]?.name,
        ),
      ).toEqual(['Milk', 'Milk', 'Leche', 'Huevos']);
    });
  });

  describe('the context a row shows in place of its category', () => {
    const litres = {
      defaultUnitId: 'unit-l',
      defaultUnit: {
        id: 'unit-l',
        symbol: 'L',
        localizedSymbolForms: { one: 'L', other: 'L' },
      },
    };

    it('says how much a low-stock stack has left', async () => {
      const result = await answered(
        suggesting({
          lowStock: [
            {
              ...MILK,
              currentAmount: { value: 2, unitId: 'unit-l' },
              ...litres,
            },
            {
              ...MILK,
              id: 'sug-2',
              currentAmount: { value: 0.52, unitId: 'unit-case' },
              defaultUnitId: 'unit-case',
              defaultUnit: {
                id: 'unit-case',
                symbol: 'case',
                type: 'COUNT',
                localizedSymbolForms: { one: 'case', other: 'cases' },
              },
            },
          ],
        }),
      );
      expect(
        result.current.grouped.lowStock?.map(({ subtitle }) => subtitle),
      ).toEqual(['2 L left', '1/2 case left']);
    });

    it('names no amount in a unit the device does not hold', async () => {
      const result = await answered(
        suggesting({
          lowStock: [
            {
              ...MILK,
              currentAmount: { value: 2, unitId: 'unheld' },
              ...litres,
            },
          ],
        }),
      );
      expect(result.current.grouped.lowStock?.[0]?.subtitle).toBeNull();
    });

    it('says when an expiring stack expires', async () => {
      const result = await answered(
        suggesting({ expiringSoon: [{ ...MILK, daysUntilExpiry: 1 }] }),
      );
      expect(result.current.grouped.expiringSoon?.[0]?.subtitle).toBe(
        'Expires tomorrow',
      );
    });

    it('leaves a catalog row to its category', async () => {
      const result = await answered(suggesting({ popular: [MILK] }));
      expect(result.current.grouped.popular?.[0]?.subtitle).toBeNull();
    });
  });

  it('is empty when the server has no suggestions', async () => {
    const result = await answered(suggesting());

    expect(result.current.state).toBe('empty');
  });

  describe('a read that produced nothing', () => {
    it('is an error when the read fails online', async () => {
      const result = await answered(
        suggesting().fails(
          GetPantryItemSuggestionsDocument,
          new Error('Failed'),
        ),
      );

      expect(result.current.state).toBe('error');
    });

    it('is offline when the server is unreachable and nothing was read', async () => {
      useStore.setState({ isOnline: false, apiReachable: null });
      const result = await answered(
        suggesting().fails(
          GetPantryItemSuggestionsDocument,
          new Error('Failed'),
        ),
      );

      expect(result.current.state).toBe('offline');
    });

    it('retries the read', async () => {
      const server = suggesting({ lowStock: [MILK] }).fails(
        GetPantryItemSuggestionsDocument,
        new Error('Failed'),
        { times: 1 },
      );
      const result = await answered(server);
      expect(result.current.state).toBe('error');

      act(() => {
        result.current.refetch();
      });
      await server.answered(GetPantryItemSuggestionsDocument, 2);

      expect(result.current.state).toBe('ready');
    });
  });

  describe('image preloading', () => {
    it('preloads the images the rows have', async () => {
      await answered(
        suggesting({
          lowStock: [
            { id: '1', imageUrl: 'https://cdn.test/img1.jpg' },
            { id: '2', imageUrl: 'https://cdn.test/img2.jpg' },
            { id: '3', imageUrl: null },
          ],
        }),
      );

      expect(prefetch).toHaveBeenCalledWith([
        'https://cdn.test/img1.jpg',
        'https://cdn.test/img2.jpg',
      ]);
    });

    it('preloads nothing when there are no suggestions', async () => {
      await answered(suggesting());

      expect(prefetch).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['without a pantry', { pantryId: undefined }],
    ['when skipped', { skip: true }],
  ])('reads nothing %s', (_, options) => {
    const server = suggesting({ lowStock: [MILK] });
    const { result } = renderSuggestions(server, options);

    expect(result.current.state).toBe('empty');
    expect(server.requestsFor(GetPantryItemSuggestionsDocument)).toEqual([]);
  });

  it('asks for the day and the limit it is given', async () => {
    const server = suggesting({ lowStock: [MILK] });
    renderSuggestions(server, { limit: 5 });
    await server.answered(GetPantryItemSuggestionsDocument);

    expect(server.requestsFor(GetPantryItemSuggestionsDocument)).toEqual([
      { pantryId: 'pantry-1', first: 5, today: TODAY },
    ]);
  });
});
