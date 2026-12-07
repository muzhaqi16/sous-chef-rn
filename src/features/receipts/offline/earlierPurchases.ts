import { see } from '#apollo/pendingWrites/seen';
import { formatShortDate } from '#utils/formatters/date';
import { formatQuantityWithUnit } from '#utils/formatQuantity';
import type { EarlierPurchase } from '../domain/earlierPurchase';
import type { EarlierPurchasesOfItemQuery } from '../hooks/useEarlierPurchases.generated';

type Connection = NonNullable<
  NonNullable<EarlierPurchasesOfItemQuery['home']>['purchasesConnection']
>;

/**
 * The user's own purchases in a read of the household's, bought between
 * `start` and `end`, newest first, each with the token a line picking it is
 * sent at.
 */
export function ownPurchases(
  connection: Connection | undefined,
  userId: string | null | undefined,
  start: number | null,
  end: number | null,
): EarlierPurchase[] {
  if (!connection || !userId || start === null || end === null) return [];
  return connection.edges
    .map(({ node }) => node)
    .filter(purchase => {
      const at = new Date(purchase.purchaseDate).getTime();
      return purchase.purchasedBy?.id === userId && at >= start && at <= end;
    })
    .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate))
    .map(purchase => ({
      id: purchase.id,
      seen: see(purchase),
      amount: formatQuantityWithUnit(purchase.quantity, {
        symbol: purchase.unitSymbol,
      }),
      boughtOn: formatShortDate(new Date(purchase.purchaseDate)),
    }));
}
