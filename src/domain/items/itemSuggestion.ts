import type { Unit } from '#domain/reference';

/** The unit a found item is added in. */
export interface SuggestedUnit {
  readonly id: string;
  readonly name: string;
  readonly symbol: string;
  readonly localizedSymbol: string;
  /** Its symbol in the app's language, by plural category. */
  readonly localizedSymbolForms: {
    readonly one: string;
    readonly other: string;
  };
}

/** A brand or category a found item names. */
export interface SuggestedLabel {
  readonly id: string;
  readonly name: string;
}

/**
 * A catalog item a search found, as the item pickers list it and the device
 * keeps it to offer offline.
 */
export interface ItemSuggestion {
  readonly id: string;
  readonly name: string;
  /** Its photo's URL; null when it has none. */
  readonly imageUrl: string | null;
  /** The unit it is added in; null when it names none. */
  readonly defaultUnit: SuggestedUnit | null;
  readonly brands: SuggestedLabel[];
  /** Its primary category; null when it has none. */
  readonly category: SuggestedLabel | null;
}

/**
 * An item a held row names, as an item picker offers it offline: a pantry
 * stack, a list line or a recipe line, with the unit and brand that row holds.
 */
export interface HeldItem {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string | null;
  /** The unit the row holds it in; null when it names none the device holds. */
  readonly unit: Unit | null;
  readonly brand: SuggestedLabel | null;
  readonly category: SuggestedLabel | null;
}
