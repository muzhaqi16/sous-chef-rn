import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import { useStore } from '#store';
import { changeLanguage } from '#i18n';
import type { UnitItem } from '#features/catalog/hooks/useUnitAutocomplete';
import { useUnitAutocomplete } from '#features/catalog/hooks/useUnitAutocomplete';

const CUP = {
  id: 'u1',
  name: 'Cup',
  symbol: 'cup',
  sortOrder: 1,
};
const TABLESPOON = {
  id: 'u2',
  name: 'Tablespoon',
  symbol: 'tbsp',
  sortOrder: 2,
};
const OUNCE = {
  id: 'u4',
  name: 'Ounce',
  symbol: 'oz',
  sortOrder: 3,
};

const CUBIC_CENTIMETRE = {
  id: 'u-cc',
  name: 'Cubic centimetre',
  symbol: 'cc',
  sortOrder: 4,
};

/** The API: a search finds a cup, and a cc by its full name. */
const api = () =>
  new EdgeServer().answers(SearchUnitsDocument, {
    searchUnits: [{ id: CUP.id }, { id: CUBIC_CENTIMETRE.id }],
  });

/** The picker on a device whose first sync read the units. */
const renderPicker = (server: EdgeServer) =>
  renderHookOnDevice(() => useUnitAutocomplete(), {
    link: server.link,
    seed: [theReference({ units: [CUP, TABLESPOON, OUNCE, CUBIC_CENTIMETRE] })],
  });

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

afterEach(async () => {
  await act(() => changeLanguage('en'));
});

describe('useUnitAutocomplete', () => {
  it('lists the units the device holds, and still asks the server for a term', async () => {
    const server = api();
    const picker = renderPicker(server);

    await search(picker, server, 'cu');

    expect(server.requestsFor(SearchUnitsDocument)).toEqual([
      { query: 'cu', first: 10 },
    ]);
    expect(idsOf(picker.result.current.displayItems)).toEqual(['u1', 'u-cc']);
    act(() => picker.result.current.handleSearchTermChange(''));
    expect(idsOf(picker.result.current.displayItems)).toEqual([
      'u1',
      'u2',
      'u4',
      'u-cc',
    ]);
  });

  it.each([
    ['no connection', false, null],
    ['the API down on working Wi-Fi', true, false],
  ] as const)(
    'with %s, lists every unit, finds one by any of its names in the app language, and sends nothing',
    async (_cause, isOnline, apiReachable) => {
      await act(() => changeLanguage('it'));
      useStore.setState({ isOnline, apiReachable });
      const server = api();
      const picker = renderPicker(server);

      expect(idsOf(picker.result.current.displayItems)).toEqual([
        'u1',
        'u2',
        'u4',
        'u-cc',
      ]);
      act(() => picker.result.current.handleSearchTermChange('cucchiai'));
      expect(idsOf(picker.result.current.displayItems)).toEqual(['u2']);
      act(() => picker.result.current.handleSearchTermChange('oz'));
      expect(idsOf(picker.result.current.displayItems)).toEqual(['u4']);

      expect(server.requestsFor(SearchUnitsDocument)).toEqual([]);
    },
  );

  // The device's order puts the smaller measures first, as the catalog does.
  describe('the order of its matches', () => {
    const MEASURES = [
      ['cL', 'centiliter'],
      ['dL', 'deciliter'],
      ['gal', 'gallon'],
      ['mL', 'milliliter'],
      ['tsp', 'teaspoon'],
      ['L', 'liter'],
      ['tbsp', 'tablespoon'],
      // One spelling but for its case.
      ['t', 'metric ton'],
      ['T', 'big spoon'],
    ].map(([symbol = '', name = ''], sortOrder) => ({
      id: symbol,
      name,
      symbol,
      sortOrder,
    }));

    const openPicker = (server: EdgeServer) =>
      renderHookOnDevice(() => useUnitAutocomplete(), {
        link: server.link,
        seed: [theReference({ units: MEASURES })],
      });

    it.each([
      ['L', 'en', 'L'],
      ['Liter', 'en', 'L'],
      ['tbsp.', 'it', 'tbsp'],
      ['gal', 'en', 'gal'],
      ['T', 'en', 'T'],
      // No unit is named this: a word of liter starts with it.
      ['lit', 'en', 'L'],
    ] as const)(
      'starts with the unit closest to "%s", in %s, from the device',
      async (term, language, first) => {
        await act(() => changeLanguage(language));
        useStore.setState({ isOnline: false, apiReachable: null });
        const picker = openPicker(new EdgeServer());

        act(() => picker.result.current.handleSearchTermChange(term));

        expect(idsOf(picker.result.current.displayItems)[0]).toBe(first);
      },
    );

    it('starts with the unit named, from the server', async () => {
      useStore.setState({ isOnline: true, apiReachable: true });
      const server = new EdgeServer().answers(SearchUnitsDocument, {
        searchUnits: ['cL', 'dL', 'mL', 'L'].map(id => ({ id })),
      });
      const picker = openPicker(server);

      await search(picker, server, 'liter');

      expect(idsOf(picker.result.current.displayItems)).toEqual([
        'L',
        'cL',
        'dL',
        'mL',
      ]);
    });
  });
});
