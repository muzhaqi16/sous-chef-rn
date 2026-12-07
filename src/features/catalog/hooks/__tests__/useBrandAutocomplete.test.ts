import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { SearchBrandsDocument } from '#operations/item/item.generated';
import { useStore } from '#store';
import { useBrandAutocomplete } from '#features/catalog/hooks/useBrandAutocomplete';

const HEINZ = { id: 'b1', name: 'Heinz' };
const KRAFT = { id: 'b3', name: 'Kraft' };
const HELLMANN = { id: 'b4', name: 'Hellmann' };

/** The API: a brand search finds Hearty Harvest. */
const api = () =>
  new EdgeServer().answers(SearchBrandsDocument, {
    brands: {
      totalCount: 1,
      edges: [{ node: { id: 'b9', name: 'Hearty Harvest' } }],
    },
  });

const renderPicker = (
  server: EdgeServer,
  suggestedBrands: { id: string; name: string }[],
) =>
  renderHookOnDevice(() => useBrandAutocomplete({ suggestedBrands }), {
    link: server.link,
  });

describe('useBrandAutocomplete', () => {
  it('offers the suggested brands before a search, and searches the whole catalog for a term', async () => {
    const server = api();
    const picker = renderPicker(server, [HEINZ, KRAFT]);

    expect(picker.result.current.displayItems).toEqual([
      { ...HEINZ, isSuggested: true },
      { ...KRAFT, isSuggested: true },
    ]);

    act(() => picker.result.current.handleSearchTermChange('he'));
    await server.requested(SearchBrandsDocument);
    await server.answered(SearchBrandsDocument);

    expect(server.requestsFor(SearchBrandsDocument)).toEqual([
      { search: 'he', limit: 20 },
    ]);
    expect(picker.result.current.displayItems).toEqual([
      { id: 'b9', name: 'Hearty Harvest', isSuggested: false },
    ]);
  });

  it.each([
    ['no connection', false, null],
    ['the API down on working Wi-Fi', true, false],
  ] as const)(
    'with %s, finds among the suggested and held brands, each once, and sends nothing',
    (_cause, isOnline, apiReachable) => {
      useStore.setState({
        isOnline,
        apiReachable,
        cachedBrands: [HEINZ, HELLMANN, KRAFT],
      });
      const server = api();
      const picker = renderPicker(server, [HEINZ]);

      act(() => picker.result.current.handleSearchTermChange('he'));

      expect(picker.result.current.displayItems).toEqual([
        { ...HEINZ, isSuggested: true },
        { ...HELLMANN, isSuggested: true },
      ]);
      expect(server.requestsFor(SearchBrandsDocument)).toEqual([]);
    },
  );
});
