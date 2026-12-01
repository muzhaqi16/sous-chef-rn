import {
  recordMock,
  renderHookWithApollo,
  type RecordedMock,
} from '#/test-utils/apolloMockProvider';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { UnitType } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { renderHook } from '@testing-library/react-native';
import { useHeldUnitResolver, useResolveUnit } from '../useResolveUnit';

const HELD = [
  { id: 'unit-lb', name: 'pound', symbol: 'lb', type: UnitType.Weight },
  {
    id: 'unit-floz',
    name: 'fluid ounce',
    symbol: 'fl oz',
    abbreviation: 'floz',
    type: UnitType.Volume,
  },
  { id: 'unit-carton', name: 'carton', symbol: 'carton', type: UnitType.Count },
  { id: 'unit-can', name: 'can', symbol: 'can', type: UnitType.Count },
  { id: 'unit-cup', name: 'cup', symbol: 'cup', type: UnitType.Volume },
];

// Held as the API names it to an Italian reader.
const TABLESPOON_IT = {
  id: 'unit-tbsp',
  name: 'tablespoon',
  symbol: 'tbsp',
  localizedSymbolForms: { one: 'cucchiaio', other: 'cucchiai' },
  localizedNameForms: { one: 'cucchiaio', other: 'cucchiai' },
  type: UnitType.Volume,
};

let result: { current: ReturnType<typeof useResolveUnit> };
let fired: RecordedMock['fired'];

/** Mounts the hook over the device's state, with the API answering `answer`. */
function mountWith(
  state: {
    isOnline?: boolean;
    apiReachable?: boolean | null;
    cachedUnits?: Array<(typeof HELD)[number] | typeof TABLESPOON_IT>;
  },
  answer: { id: string } | null = { id: 'from-api' },
) {
  useStore.setState({
    isOnline: true,
    apiReachable: null,
    cachedUnits: [],
    ...state,
  });
  const unit = recordMock(GetUnitBySymbolDocument, {
    data: { unitBySymbol: answer && { id: answer.id } },
  });
  fired = unit.fired;
  ({ result } = renderHookWithApollo(() => useResolveUnit(), {
    operationMocks: [unit.mock],
  }));
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useResolveUnit', () => {
  beforeEach(() => mountWith({}));

  it('returns currentUnitId if already set', async () => {
    expect(await result.current.resolveUnitId('existing-unit-id', 'kg')).toBe(
      'existing-unit-id',
    );
    expect(fired).toEqual([]);
  });

  it('returns null for empty symbol when no currentUnitId', async () => {
    expect(await result.current.resolveUnitId(null, '   ')).toBeNull();
    expect(fired).toEqual([]);
  });

  it('queries for unit by symbol and returns the id', async () => {
    expect(await result.current.resolveUnitId(null, 'kg')).toBe('from-api');
    expect(fired).toContainEqual({ symbol: 'kg' });
  });

  it('trims whitespace from symbol before querying', async () => {
    await result.current.resolveUnitId(null, '  oz  ');

    expect(fired).toContainEqual({ symbol: 'oz' });
  });

  it('returns null when query returns no unit', async () => {
    mountWith({}, null);

    expect(await result.current.resolveUnitId(null, 'xyz')).toBeNull();
  });
});

describe('useResolveUnit device first', () => {
  describe('online', () => {
    beforeEach(() => mountWith({ cachedUnits: HELD }));

    it.each([
      ['its symbol', 'lb', 'unit-lb'],
      ['its name, in any case', 'Pound', 'unit-lb'],
      ['its abbreviation', 'FLOZ', 'unit-floz'],
      ['a plural', 'lbs', 'unit-lb'],
    ])(
      'resolves a held unit by %s without asking the API',
      async (_how, text, id) => {
        expect(await result.current.resolveUnitId(null, text)).toBe(id);
        expect(fired).toEqual([]);
      },
    );

    it('reads a longer name typed with one letter wrong, and says what kind of unit it is', async () => {
      expect(await result.current.unitToAdopt('cartoon', null)).toEqual({
        id: 'unit-carton',
        symbol: 'carton',
        label: 'carton',
        type: UnitType.Count,
      });
      expect(await result.current.unitToAdopt('pund', null)).toEqual({
        id: 'unit-lb',
        symbol: 'lb',
        label: 'lb',
        type: UnitType.Weight,
      });
      expect(fired).toEqual([]);
    });

    it.each([
      ['periods and spaces', 'Fl. Oz.', 'unit-floz'],
      ['run together', 'fl.oz.', 'unit-floz'],
      ['spaced out', 'fl   oz', 'unit-floz'],
    ])(
      'reads a unit spelled with %s as the API does',
      async (_how, text, id) => {
        expect(await result.current.resolveUnitId(null, text)).toBe(id);
        expect(fired).toEqual([]);
      },
    );

    it('asks the API, online, for a unit the device does not hold', async () => {
      expect(await result.current.resolveUnitId(null, 'tin')).toBe('from-api');
      expect(fired).toContainEqual({ symbol: 'tin' });
    });
  });

  it('asks the API nothing while it is down on working Wi-Fi', async () => {
    mountWith({ cachedUnits: HELD, apiReachable: false });

    expect(await result.current.resolveUnitId(null, 'tin')).toBeNull();
    expect(fired).toEqual([]);
  });

  describe('offline', () => {
    beforeEach(() => mountWith({ cachedUnits: HELD, isOnline: false }));

    it('guesses no typo in a short text, nor between two units as close', async () => {
      // `cap` is one letter from both can and cup, and short besides.
      expect(await result.current.unitToAdopt('cap', null)).toBeNull();
      expect(await result.current.unitToAdopt('cups', null)).toEqual(
        expect.objectContaining({ id: 'unit-cup' }),
      );
    });

    it('answers nothing offline for a unit the device does not hold', async () => {
      expect(await result.current.resolveUnitId(null, 'tin')).toBeNull();
      expect(fired).toEqual([]);
    });
  });
});

describe('useResolveUnit in the app language', () => {
  beforeEach(() =>
    mountWith({ cachedUnits: [...HELD, TABLESPOON_IT], isOnline: false }),
  );

  it.each([
    ['its Italian name', 'cucchiaio'],
    ['its Italian plural', 'Cucchiai'],
    ['its canonical symbol', 'tbsp'],
    ['its canonical name', 'tablespoon'],
  ])('resolves a held unit offline by %s', async (_how, text) => {
    // The canonical symbol is what a check compares; the label, what shows.
    expect(await result.current.unitToAdopt(text, null)).toEqual({
      id: 'unit-tbsp',
      symbol: 'tbsp',
      label: 'cucchiaio',
      type: UnitType.Volume,
    });
    expect(fired).toEqual([]);
  });

  it('resolves the canonical symbol when the units are named in Albanian', async () => {
    mountWith({
      cachedUnits: [
        {
          ...TABLESPOON_IT,
          localizedSymbolForms: { one: 'lugë gjelle', other: 'lugë gjelle' },
          localizedNameForms: { one: 'lugë gjelle', other: 'lugë gjelle' },
        },
      ],
      isOnline: false,
    });
    expect(await result.current.resolveUnitId(null, 'tbsp')).toBe('unit-tbsp');
    expect(await result.current.resolveUnitId(null, 'lugë gjelle')).toBe(
      'unit-tbsp',
    );
  });
});

describe('useResolveUnit before a form validates', () => {
  beforeEach(() => mountWith({ cachedUnits: HELD, isOnline: false }));

  it('adopts the unit a typed plural names when nothing is picked', async () => {
    expect(await result.current.unitToAdopt('cans', null)).toEqual({
      id: 'unit-can',
      symbol: 'can',
      label: 'can',
      type: UnitType.Count,
    });
  });

  it('relabels a pick only where its text names that same unit', async () => {
    expect(await result.current.unitToAdopt('cans', 'unit-can')).toEqual(
      expect.objectContaining({ id: 'unit-can', label: 'can' }),
    );
    expect(await result.current.unitToAdopt('lb', 'unit-can')).toBeNull();
    expect(await result.current.unitToAdopt('tin', 'unit-can')).toBeNull();
  });

  it('leaves an empty field as it is', async () => {
    expect(await result.current.unitToAdopt('  ', null)).toBeNull();
    expect(fired).toEqual([]);
  });
});

describe('useHeldUnitResolver', () => {
  const pickedOrHeld = () => {
    useStore.setState({ cachedUnits: HELD });
    return renderHook(() => useHeldUnitResolver()).result.current.pickedOrHeld;
  };

  it('keeps a pick whatever its text reads', () => {
    expect(pickedOrHeld()('unit-lb', UnitType.Weight, 'cans')).toEqual({
      id: 'unit-lb',
      type: UnitType.Weight,
    });
  });

  it('takes the held unit typed text names once the pick is dropped', () => {
    expect(pickedOrHeld()(null, null, 'cans')).toEqual({
      id: 'unit-can',
      type: UnitType.Count,
    });
  });

  it('holds no unit for text naming none the device holds', () => {
    expect(pickedOrHeld()(null, null, 'ca')).toEqual({ id: null, type: null });
  });
});
