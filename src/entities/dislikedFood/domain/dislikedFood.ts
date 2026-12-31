import type { NamedItem } from '#domain/items/itemNames';

/**
 * A catalog food the person doesn't like, by its own id: recipes that need it,
 * or any kind of it, are suggested later and never left out.
 */
export type DislikedFood = { readonly id: string } & NamedItem;

/** How many a person may hold, which the API enforces. */
export const MAX_DISLIKED_FOODS = 100;
