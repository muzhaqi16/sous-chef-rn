import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  GetCommonUnitsDocument,
  SearchUnitsDocument,
} from '#operations/item/unit.generated';
import { useStore } from '#store';
import type { UnitItem } from '#features/catalog/hooks/useUnitAutocomplete';
import { useUnitAutocomplete } from '#features/catalog/hooks/useUnitAutocomplete';

const CUP = {
  id: 'u1',
  name: 'Cup',
  symbol: 'cup',
  localizedSymbolForms: { one: 'cup', other: 'cups' },
};
const TABLESPOON = {
  id: 'u2',
  name: 'Tablespoon',
  symbol: 'tbsp',
  localizedSymbolForms: { one: 'cucchiaio', other: 'cucchiai' },
  localizedNameForms: { one: 'cucchiaio', other: 'cucchiai' },
};
const OUNCE = {
  id: 'u4',
  name: 'Ounce',
  symbol: 'oz',
  localizedSymbolForms: { one: 'oz', other: 'oz' },
};
const COMMON = [CUP, TABLESPOON, OUNCE];

/** The API: its common units are COMMON; a search finds a cup and a cc. */
const api = () =>
  new EdgeServer()
    .answers(GetCommonUnitsDocument, { units: COMMON })
    .answers(SearchUnitsDocument, {
      searchUnits: [
        CUP,
        { id: 'u-cc', name: 'Cubic centimetre', symbol: 'cc' },
      ],
    });

/** The device holds the common units, fetched just now. */
const holdingCommonUnits = () =>
  useStore.setState({ cachedUnits: COMMON, lastUnitsFetchedAt: Date.now() });

const renderPicker = (server: EdgeServer) =>
  renderHookOnDevice(() => useUnitAutocomplete(), { link: server.link });

const idsOf = (units: readonly UnitItem[]) => units.map(unit => unit.id);

/** Searches `term`, and waits for the server's answer. */
async function search(
  picker: ReturnType<typeof renderPicker>,
  server: EdgeServer,
  term: string,
) {
  act(() => picker.result.current.handleSearchTermChange(term));
  await server.requested(SearchUnitsDocument);
  await server.answered(SearchUnitsDocument);
}

describe('useUnitAutocomplete', () => {
  it('fetches the common units when the device holds none, keeps them, and still asks the server for a term', async () => {
    const server = api();
    const picker = renderPicker(server);
    await server.requested(GetCommonUnitsDocument);
    await server.answered(GetCommonUnitsDocument);

    await search(picker, server, 'cu');

    expect(server.requestsFor(SearchUnitsDocument)).toEqual([
      { query: 'cu', limit: 10 },
    ]);
    expect(idsOf(picker.result.current.displayItems)).toEqual(['u1', 'u-cc']);
    act(() => picker.result.current.handleSearchTermChange(''));
    expect(idsOf(picker.result.current.displayItems)).toEqual([
      'u1',
      'u2',
      'u4',
    ]);
  });

  it('fetches no common units while the ones held are fresh', async () => {
    holdingCommonUnits();
    const server = api();
    const picker = renderPicker(server);

    await search(picker, server, 'cu');

    expect(server.requestsFor(GetCommonUnitsDocument)).toEqual([]);
  });

  it.each([
    ['no connection', false, null],
    ['the API down on working Wi-Fi', true, false],
  ] as const)(
    'with %s, finds a held unit by any of its names, and sends nothing',
    (_cause, isOnline, apiReachable) => {
      holdingCommonUnits();
      useStore.setState({ isOnline, apiReachable });
      const server = api();
      const picker = renderPicker(server);

      act(() => picker.result.current.handleSearchTermChange('cucchiai'));
      expect(idsOf(picker.result.current.displayItems)).toEqual(['u2']);
      act(() => picker.result.current.handleSearchTermChange('oz'));
      expect(idsOf(picker.result.current.displayItems)).toEqual(['u4']);

      expect(server.requestsFor(SearchUnitsDocument)).toEqual([]);
      expect(server.requestsFor(GetCommonUnitsDocument)).toEqual([]);
    },
  );
});
