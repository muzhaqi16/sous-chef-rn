import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import type { Seed } from '#/test-utils/builders/seed';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { SearchBrandsDocument } from '#operations/item/item.generated';
import { useStore } from '#store';
import { logger } from '#utils/environment';
import { useBrandAutocomplete } from '#features/catalog/hooks/useBrandAutocomplete';

const HEINZ = { id: 'b1', name: 'Heinz' };
const KRAFT = { id: 'b3', name: 'Kraft' };
const HELLMANN = { id: 'brand-Hellmann', name: 'Hellmann' };
const HEARTH = { id: 'b5', name: 'Hearth Bakery' };

/** Hellmann's stocked in the pantry, and Hearth Bakery and Heinz on a brand list. */
const HELD = [
  anAccount({
    id: 'user-1',
    brandLists: [
      {
        id: 'list-favourites',
        name: 'Favourites',
        brands: [
          { entryId: 'e1', brandId: HEARTH.id, name: HEARTH.name },
          { entryId: 'e2', brandId: HEINZ.id, name: HEINZ.name },
        ],
      },
    ],
  }),
  aHome({ id: 'home-1', pantries: ['pantry-1'] }),
  aPantry({
    id: 'pantry-1',
    homeId: 'home-1',
    items: [
      aPantryItem({ id: 'stack-mayo', name: 'Mayonnaise', brand: 'Hellmann' }),
    ],
  }),
];

/** The API: a brand search finds Hearty Harvest. */
const api = () =>
  new EdgeServer().answers(SearchBrandsDocument, {
    brandsConnection: {
      totalCount: 1,
      edges: [{ node: { id: 'b9', name: 'Hearty Harvest' } }],
    },
  });

const renderPicker = (
  server: EdgeServer,
  suggestedBrands: { id: string; name: string }[],
  seed: readonly Seed[] = [],
) =>
  renderHookOnDevice(() => useBrandAutocomplete({ suggestedBrands }), {
    link: server.link,
    seed,
  });

afterEach(() => useStore.setState({ isOnline: true, apiReachable: null }));

describe('useBrandAutocomplete', () => {
  it('offers the suggested brands before a search, and searches the whole catalog for the last term typed', async () => {
    const server = api().holds(SearchBrandsDocument);
    const picker = renderPicker(server, [HEINZ, KRAFT]);

    expect(picker.result.current.displayItems).toEqual([
      { ...HEINZ, isSuggested: true },
      { ...KRAFT, isSuggested: true },
    ]);

    act(() => picker.result.current.handleSearchTermChange('he'));
    await server.requested(SearchBrandsDocument);
    act(() => picker.result.current.handleSearchTermChange('hea'));
    await server.requested(SearchBrandsDocument, 2);
    await server.release(SearchBrandsDocument);

    expect(server.requestsFor(SearchBrandsDocument)).toEqual([
      { search: 'he', first: 20 },
      { search: 'hea', first: 20 },
    ]);
    expect(picker.result.current.displayItems).toEqual([
      { id: 'b9', name: 'Hearty Harvest', isSuggested: false },
    ]);
    // The search the next one replaced is no failure.
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it.each([
    ['no connection', false, null],
    ['the API down on working Wi-Fi', true, false],
  ] as const)(
    'with %s, finds among the suggested brands and those held rows and brand lists name, each once, and sends nothing',
    (_cause, isOnline, apiReachable) => {
      const server = api().health('down');
      useStore.setState({ isOnline, apiReachable });
      const picker = renderPicker(server, [HEINZ], HELD);

      act(() => picker.result.current.handleSearchTermChange('he'));

      expect(picker.result.current.displayItems).toEqual([
        { ...HEINZ, isSuggested: true },
        { ...HELLMANN, isSuggested: true },
        { ...HEARTH, isSuggested: true },
      ]);
      expect(server.requestsFor(SearchBrandsDocument)).toEqual([]);
    },
  );
});
