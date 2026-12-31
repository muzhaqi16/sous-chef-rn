import type { StoreOption } from '#domain/stores';

/** How a line is priced at a store, as the server judged it. */
export type SavingsLineKind = 'same' | 'similar' | 'estimated' | 'none';

/** One line at one store, worded. */
export interface SavingsLine {
  lineId: string;
  name: string;
  photoUrl: string | null;
  kind: SavingsLineKind;
  /** What the line's quantity costs there; null for no price. */
  price: string | null;
  /** The product a similar price came from, and its size. */
  product: string | null;
  /** When a stale price was seen. */
  lastSeen: string | null;
  /** The line's price at the list's store, at another store. */
  atListStore: string | null;
  /** Against the list's store, where both price it on the shelf. */
  difference: { kind: 'cheaper' | 'dearer'; amount: string } | null;
}

/** What a store saves against the list's store, worded. */
export type StoreSaving =
  | { kind: 'aboutTheSame'; coveredLines: number }
  | { kind: 'save' | 'more'; amount: string; coveredLines: number };

/** One store the list is compared at. */
export interface SavingsStore {
  option: StoreOption;
  isTarget: boolean;
  /** Null until its own and similar prices cover half the lines. */
  total: string | null;
  saving: StoreSaving | null;
  /** "Prices from ALDI Wilkinsburg, 4 mi away": where its prices come from. */
  standIn: string | null;
  lines: SavingsLine[];
}

export interface ListSavings {
  /** When the server answered: the prices are as of then. */
  answeredAt: string;
  stores: SavingsStore[];
}
