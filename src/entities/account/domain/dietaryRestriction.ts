import type { Diet, Intolerance } from '#domain/diet';
import type { NamedItem } from '#domain/items/itemNames';
import type { ReligiousDiet } from './account';

/** A way of eating a person aims at, by the API's names. */
export type HealthGoal =
  | 'DIABETIC_FRIENDLY'
  | 'HEART_HEALTHY'
  | 'HIGH_PROTEIN'
  | 'LOW_CARB'
  | 'LOW_SODIUM'
  | 'SUGAR_FREE';

/** How firmly a restriction holds: an allergy must be avoided. */
export type RestrictionSeverity =
  | 'ALLERGY'
  | 'GOAL'
  | 'INTOLERANCE'
  | 'PREFERENCE';

interface Kinds {
  diet: Diet;
  intolerance: Intolerance;
  healthGoal: HealthGoal;
  religiousDiet: ReligiousDiet;
  /** A food, by its catalog item's id. */
  item: string;
}

/** What a restriction is about: exactly one kind, the others left out. */
export type RestrictionKind = {
  [K in keyof Kinds]: { readonly [P in K]: Kinds[P] } & {
    readonly [P in Exclude<keyof Kinds, K>]?: never;
  };
}[keyof Kinds];

/** One of the person's own restrictions; one kind is set, the rest null. */
export interface DietaryRestriction {
  readonly id: string;
  readonly diet: Diet | null;
  readonly intolerance: Intolerance | null;
  readonly healthGoal: HealthGoal | null;
  readonly religiousDiet: ReligiousDiet | null;
  /** The food avoided, by the catalog's names for it. */
  readonly item: ({ readonly id: string } & NamedItem) | null;
  readonly severity: RestrictionSeverity;
  readonly notes: string | null;
}
