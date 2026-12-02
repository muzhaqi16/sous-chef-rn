import { useEffect, useState } from 'react';
import { skipToken, useFragment, useQuery } from '@apollo/client/react';
import { heldReplica } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import { decodeRow } from '#replica/rowTables';
import { useTableRead } from '#replica/useLiveRows';
import { resolveCurrency, usePreferredCurrency } from '#domain/money';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { logger } from '#utils/environment';
import type { FormatCurrency } from '#domain/money';
import {
  ListCostToGoDocument,
  UseListCostToGo_ListFragmentDoc,
  type UseListCostToGo_ListFragment,
} from './useListCostToGo.generated';

/** How long the unbought lines stay unchanged before the cost is asked again. */
const REPRICE_QUIET_MS = 1500;

/**
 * What a list's unbought lines will cost: each one's estimate, else its
 * suggestion. `total` is null when no unbought line has a price.
 */
export type ListCostToGo = Omit<
  UseListCostToGo_ListFragment['costToGo'],
  '__typename'
>;

interface PricedLines {
  /** The list's currency, else the account's: the one the sum is in. */
  currency: string;
  sum: number;
  pricedLines: number;
  lines: number;
}

/**
 * The API's rule over the held lines not yet bought: each one's estimated
 * price, else its suggested price, times its quantity (1 when unset). A price
 * in another currency than the list's is left out, as an unpriced line is.
 */
function pricedLinesOf(
  store: RowStore,
  listId: string,
  preferred: string,
): PricedLines | null {
  const [list] = store.read(
    `SELECT currency FROM ${SHOPPING_LIST_TABLE.name} WHERE id = ?`,
    [listId],
  );
  if (!list) return null;
  const currency = resolveCurrency(
    typeof list.currency === 'string' ? list.currency : null,
    preferred,
  );
  const unbought = store
    .read(
      `SELECT * FROM ${SHOPPING_LIST_ITEM_TABLE.name} WHERE listId = ? AND (isPurchased = 0 OR isPurchased IS NULL)`,
      [listId],
    )
    .map(row => decodeRow(SHOPPING_LIST_ITEM_TABLE, row));
  let sum = 0;
  let pricedLines = 0;
  for (const line of unbought) {
    const price = line.priceEstimate.estimated ?? line.suggestedPrice?.price;
    if (price?.currencyCode !== currency) continue;
    pricedLines += 1;
    sum += price.amount * (line.quantity ?? 1);
  }
  return { currency, sum, pricedLines, lines: unbought.length };
}

/**
 * The cost to go from the held lines, as the server sums it, so it shows
 * offline and moves with each tick. The amount shows at its currency's places.
 */
function useRowCostToGo(listId: string | null): ListCostToGo | null {
  const preferred = usePreferredCurrency();
  const priced = useTableRead(
    heldReplica(),
    [SHOPPING_LIST_ITEM_TABLE.name, SHOPPING_LIST_TABLE.name],
    `cost-to-go:${listId ?? ''}:${preferred}`,
    store => (listId ? pricedLinesOf(store, listId, preferred) : null),
    null,
  );
  if (!priced) return null;
  return {
    // Null when no line counted is priced, so an unknown cost never reads 0.
    total:
      priced.pricedLines === 0
        ? null
        : {
            __typename: 'CurrencyAmount',
            amount: priced.sum,
            currencyCode: priced.currency,
          },
    pricedLines: priced.pricedLines,
    lines: priced.lines,
  };
}

/** The list's cost to go as the device last read it; null until it has. */
export function useListCostToGo(
  listId: string | null | undefined,
): ListCostToGo | null {
  const onRows = heldReplica() !== null;
  const read = useFragment({
    fragment: UseListCostToGo_ListFragmentDoc,
    fragmentName: 'useListCostToGo_list',
    from: !onRows && listId ? { __typename: 'ShoppingList', id: listId } : null,
  });
  const local = useRowCostToGo(onRows ? listId ?? null : null);
  if (onRows) return local;
  return read.complete ? read.data.costToGo : null;
}

/**
 * Store mode's cost to go, read on its own and asked again once the unbought
 * lines (`linesKey`) stop changing, so a run of check-offs costs one read.
 * Offline it asks nothing: the resync when the API is back catches it up.
 */
export function useLiveCostToGo(
  listId: string,
  linesKey: string,
): ListCostToGo | null {
  // Held rows answer it locally, so only Apollo's path asks the server again.
  const onRows = heldReplica() !== null;
  const offline = useIsApiUnavailable();
  const { refetch, error } = useQuery(
    ListCostToGoDocument,
    onRows ? skipToken : { variables: { id: listId } },
  );
  useApolloErrorLogger(ListCostToGoDocument, error);

  const [seen, setSeen] = useState(linesKey);
  const [changes, setChanges] = useState(0);
  const [asked, setAsked] = useState(0);
  if (linesKey !== seen) {
    setSeen(linesKey);
    // The first lines loaded are the ones the read just priced.
    if (seen !== '') setChanges(changes + 1);
  }
  if (offline && asked !== changes) setAsked(changes);

  useEffect(() => {
    if (onRows || offline || asked === changes) return;
    const timer = setTimeout(() => {
      setAsked(changes);
      refetch().catch((reason: unknown) =>
        logger.warn('Re-reading the cost to go failed', reason),
      );
    }, REPRICE_QUIET_MS);
    return () => clearTimeout(timer);
  }, [onRows, offline, asked, changes, refetch]);

  return useListCostToGo(listId);
}

/** The cost to go as money, or null when nothing is priced. */
export const formatCostToGo = (
  cost: ListCostToGo,
  format: FormatCurrency,
): string | null =>
  cost.total ? format(cost.total.amount, cost.total.currencyCode) : null;
