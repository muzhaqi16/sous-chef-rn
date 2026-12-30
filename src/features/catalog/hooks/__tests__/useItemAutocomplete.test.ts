import { Fragment, createElement, useEffect } from 'react';
import { View } from 'react-native';
import { Text } from '#components/atoms/Text';
import { act, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import { namesConnection } from '#/test-utils/builders/itemNames';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import type { Seed } from '#/test-utils/builders/seed';
import {
  EdgeServer,
  renderHookOnDevice,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { inLanguage } from '#/test-utils/inLanguage';
import type { SuggestedUnit } from '#domain/items/itemSuggestion';
import {
  ItemSuggestionsDocument,
  SearchItemsSemanticDocument,
} from '#operations/item/item.generated';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { useItemAutocomplete } from '#features/catalog/hooks/useItemAutocomplete';

const LITRE: SuggestedUnit = {
  id: 'unit-l',
  name: 'litre',
  symbol: 'L',
};
const PIECE: SuggestedUnit = {
  id: 'unit-pc',
  name: 'piece',
  symbol: 'pc',
};

const CATALOG = [
  {
    id: 'milk',
    name: 'Milk',
    displayNamesConnection: namesConnection({ es: 'Leche', it: 'Latte' }),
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
  displayNamesConnection: namesConnection({ es: 'Pechuga de pollo' }),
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
    .answersFrom(ItemSuggestionsDocument, variables => {
      const { query } = variables.input as { query: string };
      return {
        itemSuggestions: CATALOG.filter(item =>
          item.name.toLowerCase().startsWith(query.toLowerCase()),
        ),
      };
    })
    .answersFrom(SearchItemsSemanticDocument, () => ({
      searchItemsSemantic: [CHICKEN_BREAST],
    }));

/** Milk stocked in the pantry, by the piece. */
const MILK_STOCKED = [
  anAccount({ id: 'user-1' }),
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aPantry({
    id: 'pantry-1',
    homeId: 'home-1',
    items: [
      aPantryItem({
        id: 'stack-milk',
        item: { id: 'milk' },
        name: 'Milk',
        unit: { symbol: 'pc' },
      }),
    ],
  }),
];

const renderPicker = (server: EdgeServer, seed: readonly Seed[] = []) =>
  renderHookOnDevice(() => useItemAutocomplete({ debounceMs: 0 }), {
    link: server.link,
    seed,
  });

/** The link dropped: the API's probe finds it down, and nothing proves it back. */
/** An item picker on screen with `term` typed in, listing what it offers. */
function ItemPicker({ term }: { term: string }) {
  const { displayItems, handleSearchTermChange } = useItemAutocomplete({
    debounceMs: 0,
  });
  useEffect(() => handleSearchTermChange(term), [term, handleSearchTermChange]);
  return createElement(
    View,
    null,
    displayItems.map(item => createElement(Text, { key: item.id }, item.name)),
  );
}

const offline = (server: EdgeServer) => {
  server.health('down');
  useStore.setState({ isOnline: false, apiReachable: null });
};

/** Searches `term`, and waits for autocomplete's `nth` answer. */
async function search(
  picker: ReturnType<typeof renderPicker>,
  server: EdgeServer,
  term: string,
  nth = 1,
) {
  act(() => picker.result.current.handleSearchTermChange(term));
  await server.requested(ItemSuggestionsDocument, nth);
  await server.answered(ItemSuggestionsDocument, nth);
}

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
  resetSessionScopedStores();
});

describe('useItemAutocomplete', () => {
  it('lists what autocomplete finds, each in its own unit, and asks nothing more', async () => {
    const server = api();
    const picker = renderPicker(server);

    await search(picker, server, 'mil'.padEnd(140, 'k'));
    await search(picker, server, 'mil', 2);

    // The API takes at most 100 characters of what is typed.
    expect(server.requestsFor(ItemSuggestionsDocument)).toEqual([
      { input: { query: 'mil'.padEnd(100, 'k'), first: 10 } },
      { input: { query: 'mil', first: 10 } },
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

  it("names what either search finds in the app's language, else by its own name, and a switch asks nothing", async () => {
    const server = api();
    const picker = renderPicker(server);
    const named = () => picker.result.current.displayItems.map(i => i.name);

    await search(picker, server, 'mi');
    expect(named()).toEqual(['Milk', 'Mince']);
    await inLanguage('es', () => {
      expect(named()).toEqual(['Leche', 'Mince']);
    });

    await search(picker, server, 'chiken', 2);
    await server.answered(SearchItemsSemanticDocument);
    await inLanguage('es', () => {
      expect(named()).toEqual(['Pechuga de pollo']);
    });
    expect(server.requestsFor(ItemSuggestionsDocument)).toHaveLength(2);
    expect(server.requestsFor(SearchItemsSemanticDocument)).toHaveLength(1);
  });

  it.each([
    ['no connection', false, null],
    ['the API down on working Wi-Fi', true, false],
  ] as const)(
    'with %s, finds an item seen only in a search, and sends nothing more',
    async (_cause, isOnline, apiReachable) => {
      const server = api();
      const picker = renderPicker(server);
      await search(picker, server, 'mi');

      act(() => {
        server.health('down');
        useStore.setState({ isOnline, apiReachable });
      });
      act(() => picker.result.current.handleSearchTermChange('mil'));

      expect(picker.result.current.displayItems).toEqual([
        expect.objectContaining({ id: 'milk', defaultUnit: LITRE }),
      ]);
      expect(server.requestsFor(ItemSuggestionsDocument)).toEqual([
        { input: { query: 'mi', first: 10 } },
      ]);
    },
  );

  it('offline, finds an item a meaning search found, in the unit it was offered in', async () => {
    const server = api();
    const picker = renderPicker(server);
    await search(picker, server, 'chiken');
    await server.answered(SearchItemsSemanticDocument);

    act(() => offline(server));
    act(() => picker.result.current.handleSearchTermChange('chi'));

    expect(picker.result.current.displayItems).toEqual([
      expect.objectContaining({ id: 'chicken', defaultUnit: PIECE }),
    ]);
  });

  it('offline, finds what the device holds, in the unit it holds it in', () => {
    const server = api();
    offline(server);
    const picker = renderPicker(server, MILK_STOCKED);

    act(() => picker.result.current.handleSearchTermChange('mil'));

    expect(picker.result.current.displayItems).toEqual([
      expect.objectContaining({
        id: 'milk',
        name: 'Milk',
        defaultUnit: expect.objectContaining({ id: 'unit-pc' }),
      }),
    ]);
    expect(server.requestsFor(ItemSuggestionsDocument)).toEqual([]);
  });

  it('offline, lists an item both held and seen once, in the unit the device holds', async () => {
    const server = api();
    const picker = renderPicker(server, MILK_STOCKED);
    await search(picker, server, 'mi');

    act(() => offline(server));
    act(() => picker.result.current.handleSearchTermChange('mil'));

    expect(picker.result.current.displayItems).toEqual([
      expect.objectContaining({
        id: 'milk',
        defaultUnit: expect.objectContaining({ id: 'unit-pc' }),
      }),
    ]);
  });

  it('without an account, lists a food typed more than once once, as its newest row holds it', () => {
    const picker = renderPicker(api(), [
      aDeviceProfile(),
      aPantry({
        id: 'pantry-1',
        items: [
          aPantryItem({
            id: 'stack-new',
            item: { id: 'local-item-new' },
            name: 'Crème fraîche',
            unit: { symbol: 'pc' },
            createdAt: '2026-06-02T08:00:00.000Z',
          }),
          aPantryItem({
            id: 'stack-old',
            item: { id: 'local-item-old' },
            name: 'creme fraiche',
            unit: { symbol: 'g' },
            createdAt: '2026-06-01T08:00:00.000Z',
          }),
        ],
      }),
    ]);

    // Found as either row spells it.
    for (const typed of ['cr', 'creme', 'crème']) {
      act(() => picker.result.current.handleSearchTermChange(typed));

      expect(picker.result.current.displayItems).toEqual([
        expect.objectContaining({
          name: 'Crème fraîche',
          defaultUnit: expect.objectContaining({ symbol: 'pc' }),
        }),
      ]);
    }
  });

  it('offers a fresh picker what was seen, until the person signs out', async () => {
    const server = api();
    const view = renderOnDevice(createElement(ItemPicker, { term: 'mi' }), {
      link: server.link,
    });
    await server.answered(ItemSuggestionsDocument);
    expect(screen.getByText('Mince')).toBeOnTheScreen();

    view.rerender(createElement(Fragment));
    offline(server);
    view.rerender(createElement(ItemPicker, { term: 'mil' }));
    expect(screen.getByText('Milk')).toBeOnTheScreen();

    // The screens leave with the session; the next person's picker is new.
    view.rerender(createElement(Fragment));
    await act(() => useStore.getState().endSession('signed_out'));
    view.rerender(createElement(ItemPicker, { term: 'mil' }));

    expect(screen.queryByText('Milk')).not.toBeOnTheScreen();
  });
});
