import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { theReference } from '#/test-utils/builders/reference';
import { useStore } from '#store';
import { useHeldUnitResolver, useResolveUnit } from '../useResolveUnit';

type HeldUnit = Record<string, unknown> & { id: string };

const HELD: HeldUnit[] = [
  { id: 'unit-lb', name: 'pound', symbol: 'lb', type: 'WEIGHT' },
  {
    id: 'unit-floz',
    name: 'fluid ounce',
    symbol: 'fl oz',
    type: 'VOLUME',
  },
  { id: 'unit-carton', name: 'carton', symbol: 'carton', type: 'COUNT' },
  { id: 'unit-can', name: 'can', symbol: 'can', type: 'COUNT' },
  { id: 'unit-cup', name: 'cup', symbol: 'cup', type: 'VOLUME' },
];

// Held as the API names it to an Italian reader.
const TABLESPOON_IT: HeldUnit = {
  id: 'unit-tbsp',
  name: 'tablespoon',
  symbol: 'tbsp',
  localizedSymbolForms: { one: 'cucchiaio', other: 'cucchiai' },
  localizedNameForms: { one: 'cucchiaio', other: 'cucchiai' },
  type: 'VOLUME',
};

/** A held unit no label of which reads as `oz`: only the API's aliases name it. */
const AVOIRDUPOIS_OUNCE: HeldUnit = {
  id: 'api-oz',
  name: 'avoirdupois ounce',
  symbol: 'avdp oz',
  type: 'WEIGHT',
};

/** The API: it names a unit for every symbol but `xyz`. */
const api = () =>
  new EdgeServer().answersFrom(GetUnitBySymbolDocument, ({ symbol }) => ({
    unitBySymbol: symbol === 'xyz' ? null : { id: `api-${String(symbol)}` },
  }));

/** The symbols the API was asked for. */
const asked = (server: EdgeServer) =>
  server.requestsFor(GetUnitBySymbolDocument).map(({ symbol }) => symbol);

/** What `run` resolves to, once what it changed has rendered. */
async function answered<T>(run: () => Promise<T>): Promise<T | undefined> {
  let value: T | undefined;
  await act(async () => {
    value = await run();
  });
  return value;
}

interface Device {
  held?: HeldUnit[];
  isOnline?: boolean;
  apiReachable?: boolean | null;
}

/** The resolver on a device holding `held` units, its API at `server`. */
function resolverOn(
  server: EdgeServer,
  { held = HELD, isOnline = true, apiReachable = null }: Device = {},
) {
  useStore.setState({ isOnline, apiReachable });
  const { result } = renderHookOnDevice(() => useResolveUnit(), {
    link: server.link,
    seed: [theReference({ units: held })],
  });
  return {
    id: (picked: string | null, text: string) =>
      answered(() => result.current.resolveUnitId(picked, text)),
    adopt: (text: string, picked: string | null = null) =>
      answered(() => result.current.unitToAdopt(text, picked)),
  };
}

describe('useResolveUnit', () => {
  it('keeps a picked unit, and asks the API for one its labels do not name, its text trimmed', async () => {
    const server = api();
    const resolve = resolverOn(server, { held: [...HELD, AVOIRDUPOIS_OUNCE] });

    expect(await resolve.id('picked-unit', 'kg')).toBe('picked-unit');
    expect(await resolve.id(null, '   ')).toBeNull();
    expect(await resolve.id(null, '  oz  ')).toBe('api-oz');
    expect(await resolve.id(null, 'xyz')).toBeNull();
    expect(asked(server)).toEqual(['oz', 'xyz']);
  });

  it.each([
    ['its symbol', 'lb', 'unit-lb'],
    ['its name, in any case', 'Pound', 'unit-lb'],
    ['a plural', 'lbs', 'unit-lb'],
    ['periods and spaces, as the API spells it', 'Fl. Oz.', 'unit-floz'],
    ['its words run together', 'fl.oz.', 'unit-floz'],
    ['its words spaced out', 'fl   oz', 'unit-floz'],
  ])(
    'resolves a held unit by %s without asking the API',
    async (_how, text, id) => {
      const server = api();

      expect(await resolverOn(server).id(null, text)).toBe(id);
      expect(asked(server)).toEqual([]);
    },
  );

  it('reads a longer name typed with one letter wrong, and says what kind of unit it is', async () => {
    const server = api();
    const resolve = resolverOn(server);

    expect(await resolve.adopt('cartoon')).toEqual({
      id: 'unit-carton',
      symbol: 'carton',
      label: 'carton',
      type: 'COUNT',
    });
    expect(await resolve.adopt('pund')).toEqual({
      id: 'unit-lb',
      symbol: 'lb',
      label: 'lb',
      type: 'WEIGHT',
    });
    expect(asked(server)).toEqual([]);
  });

  it.each([
    ['while it is down on working Wi-Fi', { apiReachable: false }],
    ['offline', { isOnline: false }],
  ])(
    'asks the API nothing %s, and finds no unit the device does not hold',
    async (_when, network) => {
      const server = api();

      expect(await resolverOn(server, network).id(null, 'tin')).toBeNull();
      expect(asked(server)).toEqual([]);
    },
  );

  it('guesses no typo in a short text, nor between two units as close', async () => {
    const resolve = resolverOn(api(), { isOnline: false });

    // `cap` is one letter from both can and cup, and short besides.
    expect(await resolve.adopt('cap')).toBeNull();
    expect(await resolve.adopt('cups')).toEqual(
      expect.objectContaining({ id: 'unit-cup' }),
    );
  });

  it.each([
    ['its Italian name', 'cucchiaio'],
    ['its Italian plural', 'Cucchiai'],
    ['its canonical symbol', 'tbsp'],
    ['its canonical name', 'tablespoon'],
  ])('resolves a unit held in the app language by %s', async (_how, text) => {
    const resolve = resolverOn(api(), {
      held: [...HELD, TABLESPOON_IT],
      isOnline: false,
    });

    // The canonical symbol is what a check compares; the label, what shows.
    expect(await resolve.adopt(text)).toEqual({
      id: 'unit-tbsp',
      symbol: 'tbsp',
      label: 'cucchiaio',
      type: 'VOLUME',
    });
  });

  it('resolves the canonical symbol when the units are named in Albanian', async () => {
    const resolve = resolverOn(api(), {
      held: [
        {
          ...TABLESPOON_IT,
          localizedSymbolForms: { one: 'lugë gjelle', other: 'lugë gjelle' },
          localizedNameForms: { one: 'lugë gjelle', other: 'lugë gjelle' },
        },
      ],
      isOnline: false,
    });

    expect(await resolve.id(null, 'tbsp')).toBe('unit-tbsp');
    expect(await resolve.id(null, 'lugë gjelle')).toBe('unit-tbsp');
  });

  describe('before a form validates', () => {
    it('adopts the unit a typed plural names when nothing is picked, and leaves an empty field as it is', async () => {
      const server = api();
      const resolve = resolverOn(server, { isOnline: false });

      expect(await resolve.adopt('cans')).toEqual({
        id: 'unit-can',
        symbol: 'can',
        label: 'can',
        type: 'COUNT',
      });
      expect(await resolve.adopt('  ')).toBeNull();
      expect(asked(server)).toEqual([]);
    });

    it('relabels a pick only where its text names that same unit', async () => {
      const resolve = resolverOn(api(), { isOnline: false });

      expect(await resolve.adopt('cans', 'unit-can')).toEqual(
        expect.objectContaining({ id: 'unit-can', label: 'can' }),
      );
      expect(await resolve.adopt('lb', 'unit-can')).toBeNull();
      expect(await resolve.adopt('tin', 'unit-can')).toBeNull();
    });
  });
});

describe('useHeldUnitResolver', () => {
  it('keeps a pick whatever its text reads, else takes the held unit the text names', () => {
    const { result } = renderHookOnDevice(() => useHeldUnitResolver(), {
      seed: [theReference({ units: HELD })],
    });
    const { pickedOrHeld } = result.current;

    expect(pickedOrHeld('unit-lb', 'WEIGHT', 'cans')).toEqual({
      id: 'unit-lb',
      type: 'WEIGHT',
    });
    expect(pickedOrHeld(null, null, 'cans')).toEqual({
      id: 'unit-can',
      type: 'COUNT',
    });
    expect(pickedOrHeld(null, null, 'ca')).toEqual({ id: null, type: null });
  });
});
