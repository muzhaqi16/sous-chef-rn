import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { SuggestedUnit } from '#domain/items/itemSuggestion';
import {
  AutocompleteItemsDocument,
  SearchItemsSemanticDocument,
} from '#operations/item/item.generated';
import { useStore } from '#store';
import { useItemAutocomplete } from '#features/catalog/hooks/useItemAutocomplete';

const LITRE: SuggestedUnit = {
  id: 'unit-l',
  name: 'litre',
  symbol: 'L',
  localizedSymbol: 'L',
  localizedSymbolForms: { one: 'L', other: 'L' },
};
const PIECE: SuggestedUnit = {
  id: 'unit-pc',
  name: 'piece',
  symbol: 'pc',
  localizedSymbol: 'pc',
  localizedSymbolForms: { one: 'pc', other: 'pc' },
};

const CATALOG = [
  {
    id: 'milk',
    name: 'Milk',
    imageUrl: null,
    defaultUnit: LITRE,
    brands: [{ id: 'b1', name: 'Dairyland' }],
    category: { id: 'dairy', name: 'Dairy' },
  },
  {
    id: 'mince',
    name: 'Mince',
    imageUrl: null,
    defaultUnit: null,
    brands: [],
    category: null,
  },
];

const CHICKEN_BREAST = {
  id: 'chicken',
  name: 'Chicken Breast',
  imageUrl: null,
  quickAddUnit: PIECE,
  brands: [{ id: 'ib1', brand: { id: 'b2', name: 'Farmhouse' } }],
  categories: [
    { id: 'ic1', isPrimary: false, category: { id: 'meat', name: 'Meat' } },
    {
      id: 'ic2',
      isPrimary: true,
      category: { id: 'poultry', name: 'Poultry' },
    },
  ],
};

/**
 * The API: autocomplete finds the catalog's items whose name starts with the
 * term; the meaning search finds Chicken Breast.
 */
const api = () =>
  new EdgeServer()
    .answersFrom(AutocompleteItemsDocument, variables => {
      const { query } = variables.input as { query: string };
      const suggestions = CATALOG.filter(item =>
        item.name.toLowerCase().startsWith(query.toLowerCase()),
      );
      return {
        autocompleteItems: { totalCount: suggestions.length, suggestions },
      };
    })
    .answersFrom(SearchItemsSemanticDocument, () => ({
      searchItemsSemantic: [CHICKEN_BREAST],
    }));

const renderPicker = (server: EdgeServer) =>
  renderHookOnDevice(() => useItemAutocomplete({ debounceMs: 0 }), {
    link: server.link,
  });

/** Searches `term`, and waits for autocomplete's `nth` answer. */
async function search(
  picker: ReturnType<typeof renderPicker>,
  server: EdgeServer,
  term: string,
  nth = 1,
) {
  act(() => picker.result.current.handleSearchTermChange(term));
  await server.requested(AutocompleteItemsDocument, nth);
  await server.answered(AutocompleteItemsDocument, nth);
}

afterEach(() => {
  useStore.setState({
    isOnline: true,
    apiReachable: null,
    cachedItemSuggestions: [],
  });
});

describe('useItemAutocomplete', () => {
  it('lists what autocomplete finds, each in its own unit, and asks nothing more', async () => {
    const server = api();
    const picker = renderPicker(server);

    await search(picker, server, 'mil');

    expect(server.requestsFor(AutocompleteItemsDocument)).toEqual([
      { input: { query: 'mil', limit: 10 } },
    ]);
    expect(picker.result.current.displayItems).toEqual([
      {
        id: 'milk',
        name: 'Milk',
        imageUrl: null,
        defaultUnit: LITRE,
        brands: [{ id: 'b1', name: 'Dairyland' }],
        category: { id: 'dairy', name: 'Dairy' },
      },
    ]);
    expect(picker.result.current.isLoading).toBe(false);
  });

  it("asks the meaning search once the typing pauses on a miss, and offers its hit in the household's unit", async () => {
    const server = api();
    const picker = renderPicker(server);

    await search(picker, server, 'chiken');
    await search(picker, server, 'chiken brest', 2);
    // Loading through the quiet window, so no empty state shows before it.
    expect(picker.result.current.isLoading).toBe(true);
    await server.requested(SearchItemsSemanticDocument);
    await server.answered(SearchItemsSemanticDocument);

    expect(server.requestsFor(SearchItemsSemanticDocument)).toEqual([
      { prompt: 'chiken brest', first: 10 },
    ]);
    expect(picker.result.current.displayItems).toEqual([
      {
        id: 'chicken',
        name: 'Chicken Breast',
        imageUrl: null,
        defaultUnit: PIECE,
        brands: [{ id: 'b2', name: 'Farmhouse' }],
        category: { id: 'poultry', name: 'Poultry' },
      },
    ]);
    expect(picker.result.current.isLoading).toBe(false);
  });

  it.each([
    ['no connection', false, null],
    ['the API down on working Wi-Fi', true, false],
  ] as const)(
    'with %s, finds among the items earlier searches listed, and sends nothing',
    async (_cause, isOnline, apiReachable) => {
      const server = api();
      const earlier = renderPicker(server);
      await search(earlier, server, 'mi');
      earlier.unmount();

      useStore.setState({ isOnline, apiReachable });
      const picker = renderPicker(server);
      // A seen item is found by a search, never offered unasked.
      act(() => picker.result.current.handleSearchTermChange('m'));
      expect(picker.result.current.displayItems).toEqual([]);
      act(() => picker.result.current.handleSearchTermChange('mil'));

      expect(picker.result.current.displayItems).toEqual([
        expect.objectContaining({ id: 'milk', defaultUnit: LITRE }),
      ]);
      expect(server.requestsFor(AutocompleteItemsDocument)).toEqual([
        { input: { query: 'mi', limit: 10 } },
      ]);
    },
  );
});
