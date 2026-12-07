/** A list of things to buy, the person's own or a home's. */
export interface ShoppingList {
  readonly id: string;
  /** The currency its prices are in; null records them in the account's. */
  readonly currency: string | null;
  /** Whether recording a line asks what it cost. */
  readonly tracksPrices: boolean;
}

/** How often a list repeats, as the server names it. */
export type RepeatPattern =
  | 'BIWEEKLY'
  | 'CUSTOM'
  | 'DAILY'
  | 'MONTHLY'
  | 'WEEKLY';
