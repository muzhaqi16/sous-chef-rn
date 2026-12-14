/** An aisle a store shelves a line in, as the server names it. */
export type Aisle =
  | 'BABY'
  | 'BAKERY'
  | 'BEVERAGES'
  | 'BREAKFAST_CEREAL'
  | 'CONDIMENTS_SPICES'
  | 'DAIRY_EGGS'
  | 'DELI'
  | 'FROZEN'
  | 'HOUSEHOLD'
  | 'INTERNATIONAL'
  | 'MEAT_SEAFOOD'
  | 'OTHER'
  | 'PANTRY'
  | 'PERSONAL_CARE'
  | 'PET'
  | 'PRODUCE'
  | 'SNACKS_CANDY';

// A record, so the type checks that the list holds every aisle once.
const EVERY_AISLE: Record<Aisle, true> = {
  BABY: true,
  BAKERY: true,
  BEVERAGES: true,
  BREAKFAST_CEREAL: true,
  CONDIMENTS_SPICES: true,
  DAIRY_EGGS: true,
  DELI: true,
  FROZEN: true,
  HOUSEHOLD: true,
  INTERNATIONAL: true,
  MEAT_SEAFOOD: true,
  OTHER: true,
  PANTRY: true,
  PERSONAL_CARE: true,
  PET: true,
  PRODUCE: true,
  SNACKS_CANDY: true,
};

export const AISLES = Object.keys(EVERY_AISLE).filter(
  (key): key is Aisle => key in EVERY_AISLE,
);

const KNOWN_AISLES: ReadonlySet<string> = new Set(AISLES);

export const isKnownAisle = (value: string): value is Aisle =>
  KNOWN_AISLES.has(value);

/** An aisle a newer server names reads as OTHER. */
export const knownAisle = (value: string): Aisle =>
  isKnownAisle(value) ? value : 'OTHER';

/** The aisle row's choice: every aisle, or one aisle's lines. */
export type AisleTab = Aisle | 'all';

/**
 * Where to go once `emptied` holds no lines: the next aisle on the walk that
 * still does, else every aisle, so a skipped one is not missed.
 */
export function aisleAfter(
  walk: readonly Aisle[],
  emptied: Aisle,
  remaining: readonly Aisle[],
): AisleTab {
  const after = walk.slice(walk.indexOf(emptied) + 1);
  return after.find(aisle => remaining.includes(aisle)) ?? 'all';
}
