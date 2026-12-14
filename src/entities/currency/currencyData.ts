import { asc } from 'drizzle-orm';
import { feedEngine } from '#apollo/feed/feedEngine';
import type { Currency } from '#domain/reference';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { kindRead } from '#replica/heldIndex';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { CURRENCY_TABLE, currencyRows } from './currencyRows.generated';

const currenciesIn = (store: RowStore): readonly Currency[] | null =>
  kindRead(store, SyncScopeKind.Reference)
    ? rowDb(store)
        .select({
          id: currencyRows.id,
          currencyCode: currencyRows.currencyCode,
          name: currencyRows.name,
          symbol: currencyRows.symbol,
          decimalPlaces: currencyRows.decimalPlaces,
          isActive: currencyRows.isActive,
        })
        .from(currencyRows)
        .orderBy(asc(currencyRows.currencyCode))
        .all()
    : null;

/** Every currency, retired ones included; null until the reference data is held. */
export const useCurrencies = (): readonly Currency[] | null =>
  useTableRead(
    heldReplica(),
    CURRENCY_TABLE.name,
    'currencies',
    currenciesIn,
    null,
  );

/** Asks the feed for the currencies again, as a failed read's retry does. */
export const readCurrenciesAgain = (): void => {
  feedEngine.retry();
};
