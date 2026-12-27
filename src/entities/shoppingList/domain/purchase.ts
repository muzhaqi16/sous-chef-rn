import type { Money } from '#domain/money';

/** The store a purchase is made at, by the name it had then. */
export interface PurchaseStore {
  readonly id: string;
  readonly name: string;
}

/** What recording a line's purchase states. */
export interface PurchaseAmounts {
  readonly purchasedQuantity: number;
  /**
   * PER UNIT — the API multiplies it by `purchasedQuantity` to record
   * `Purchase.totalPrice`, and move-to-pantry derives its per-unit cost from it.
   */
  readonly purchasedPrice: number | null;
  /** The store picked for this item alone; else it is bought where the trip is. */
  readonly picked?: PurchaseStore | null;
}

/**
 * The product a purchase bought, where the line names a concept above it: a
 * catalog item, or a barcode's product record, whose pack the price is for.
 */
export type BoughtProduct =
  | { readonly itemId: string }
  | { readonly variationId: string };

/** One purchase of a line's item, as its history lists it. */
export interface ItemPurchase {
  readonly id: string;
  /** When it was bought: the receipt's day when a receipt backs it. */
  readonly purchasedAt: string;
  readonly quantity: number;
  readonly unitPrice: Money | null;
  readonly totalPrice: Money | null;
  /** The unit as it was bought in: its canonical symbol, which the app translates, or the line's own word. */
  readonly unitLabel: string;
  /** The store it was bought at, as named then; null when none was recorded. */
  readonly storeName: string | null;
  /** Who recorded it; null once their account is gone. */
  readonly purchasedBy: {
    readonly id: string;
    readonly email: string | null;
    readonly displayName: string | null;
    readonly profile: {
      readonly id: string;
      readonly displayName: string | null;
    } | null;
  } | null;
}
