import type { Money } from '#domain/money';

/** A list of things to buy, the person's own or a home's. */
export interface ShoppingList {
  readonly id: string;
  readonly name: string;
  /** The currency its prices are in; null records them in the account's. */
  readonly currency: string | null;
  /** Whether recording a line asks what it cost. */
  readonly tracksPrices: boolean;
}

/** A list the person makes; the device mints its id. */
export interface NewShoppingList {
  readonly name: string;
  readonly description?: string | null;
  readonly isDefault?: boolean | null;
  readonly homeId?: string | null;
  readonly tags?: readonly string[] | null;
  readonly budget?: Money | null;
  /** The meal plan it is made for. */
  readonly mealPlanId?: string | null;
}

/** How often a list repeats, as the server names it. */
export type RepeatPattern =
  | 'BIWEEKLY'
  | 'CUSTOM'
  | 'DAILY'
  | 'MONTHLY'
  | 'WEEKLY';
