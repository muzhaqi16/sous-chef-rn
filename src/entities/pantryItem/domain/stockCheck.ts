/** What a stock check found of a stack. */
export type StockCheckAnswer =
  | 'SOME_LEFT'
  | 'STILL_GOOD'
  | 'STILL_HAVE'
  | 'THREW_OUT'
  | 'USED_UP';

export const STOCK_CHECK_ANSWERS: readonly StockCheckAnswer[] = [
  'SOME_LEFT',
  'STILL_GOOD',
  'STILL_HAVE',
  'THREW_OUT',
  'USED_UP',
];

/** How sure the server is that a stack holds what it records. */
export type StockConfidence = 'HIGH' | 'LOW' | 'MEDIUM';

/** Why the server doubts a stack's recorded stock. */
export type StockDoubtReason =
  | 'NOT_CONFIRMED_RECENTLY'
  | 'PAST_EXPIRY'
  | 'PAST_PREDICTED_RUN_OUT'
  | 'PREDICTED_RUN_OUT_SOON';
