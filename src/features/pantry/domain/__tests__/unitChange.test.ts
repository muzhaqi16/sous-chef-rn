import {
  unitChangeMode,
  type UnitChangeMode,
  type UnitChangePreview,
} from '../unitChange';

type Judged = Pick<
  UnitChangePreview,
  'conflictingPantryItemId' | 'method' | 'refusal'
>;

/** A route the server would take, with what the test turns on. */
const route = (over: Partial<Judged> = {}): Judged => ({
  conflictingPantryItemId: null,
  method: 'CONVERSION',
  refusal: null,
  ...over,
});

/** The server's refusal of `field`; an approximate route needs a resolution. */
const refusal = (field: string, needsResolution = false) => ({
  code: needsResolution ? 'UNIT_CHANGE_NEEDS_RESOLUTION' : 'VALIDATION_FAILED',
  field,
  needsResolution,
});

describe('unitChangeMode', () => {
  it.each<[string, Judged, UnitChangeMode]>([
    ['an exact route as a summary', route(), 'summary'],
    ['a recount as a summary', route({ method: 'RECOUNT' }), 'summary'],
    [
      'an approximate route as the estimate or an amount',
      route({ refusal: refusal('resolution', true) }),
      'estimate',
    ],
    [
      'no route as an amount to enter',
      route({ method: null, refusal: refusal('quantity') }),
      'recount',
    ],
    [
      'a measure becoming a count as one package size to enter',
      route({ method: null, refusal: refusal('packageSize') }),
      'packageSize',
    ],
    [
      'an item already held in the new unit as refused',
      route({ conflictingPantryItemId: 'pi-2' }),
      'refused',
    ],
  ])('reads %s', (_case, preview, mode) => {
    expect(unitChangeMode(preview)).toBe(mode);
  });
});
