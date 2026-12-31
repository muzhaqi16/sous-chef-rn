/**
 * Whether buying up to `stockUpTo` clears the low mark: a level under it leaves
 * the item running low however much is bought. A level not set clears any.
 */
export const clearsLowMark = (
  stockUpTo: number | null,
  alertDownTo: number | null,
): boolean =>
  stockUpTo === null || alertDownTo === null || stockUpTo >= alertDownTo;
