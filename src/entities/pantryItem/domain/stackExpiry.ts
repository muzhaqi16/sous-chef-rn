import { expiryAlert, readExpiry, type ExpiryKind } from '#domain/expiry';

interface DatedStack {
  readonly quantity: number;
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
}

const alertOf = (
  { quantity, expiresOn, expiryKind }: DatedStack,
  today: string,
) =>
  quantity > 0 ? expiryAlert(readExpiry(expiresOn, expiryKind, today)) : null;

/** You still have some, and its row warns: due within the window, or a guess only just past. */
export const isExpiringSoon = (stack: DatedStack, today: string): boolean =>
  alertOf(stack, today) === 'warning';

/** You still have some, and its row says expired. A date of today is expiring. */
export const isExpired = (stack: DatedStack, today: string): boolean =>
  alertOf(stack, today) === 'danger';
