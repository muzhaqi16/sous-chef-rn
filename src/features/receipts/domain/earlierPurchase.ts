import type { Seen } from '#domain/seen';

/** A purchase a receipt line can be the receipt for, as the sheet offers it. */
export interface EarlierPurchase {
  id: string;
  /** The purchase as the person sees it offered: a line picking it is sent at it. */
  seen: Seen;
  /** What was bought, "12 pc". */
  amount: string;
  /** The day it was bought, as the device shows a short date. */
  boughtOn: string;
}

/** The earlier purchase a line is the receipt for, as the person picked it. */
export type PickedPurchase = Pick<EarlierPurchase, 'id' | 'seen'>;
