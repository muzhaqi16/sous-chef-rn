import { skipToken, useFragment, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { type CatalogNameOf, useCatalogName } from '#hooks/data/useCatalogName';
import {
  priceBasisOf,
  pricePerBasis,
  type Money,
  type PriceBasis,
} from '#domain/money';
import { useCurrencyDecimals, type DecimalsOf } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { firstNonBlank } from '#domain/firstNonBlank';
import { formatMonthDay } from '#utils/formatters/date';
import { amountAsShown, formatCurrency } from '#utils/formatters/number';
import {
  StoreShelfPricesDocument,
  UseStoreShelfPrices_ItemFragmentDoc,
  type UseStoreShelfPrices_ItemFragment,
} from './useStoreShelfPrices.generated';
import { formatPackageSize, unitLabel } from '#utils/formatQuantity';
import {
  type UnitIndex,
  unitOfAmount,
  useUnitIndex,
} from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { moneyOf } from '#entities/currency/moneyData';

/** Why a store's row is tagged: the list is kept for it, or is shopped there. */
export type ShelfPriceTag = 'listStore' | 'shoppedStore';

/** One store's shelf price for an item, worded for its row. */
export interface StoreShelfPriceRow {
  storeId: string;
  storeName: string;
  /** What a shopper pays now, per the unit it is sold in. */
  price: string;
  /** The price per kg, L or piece, where it differs from `price`. */
  perBasis: string | null;
  /** The regular price a promotion replaces; set only on a sale. */
  wasPrice: string | null;
  usual: string | null;
  lowest: string | null;
  /** When the store last listed it; set only for a price that is not current. */
  lastSeen: string | null;
  aisle: string | null;
  isCheapest: boolean;
  tag: ShelfPriceTag | null;
}

/** Another product of the item's kind at one store, worded for its row. */
export interface SimilarShelfPriceRow {
  storeId: string;
  storeName: string;
  /** The product priced and its size: "Appleton Farms Bacon · 12 oz". */
  product: string;
  /** What a shopper pays now, per the unit it is sold in. */
  price: string;
  /** The price per kg, L or piece. */
  perBasis: string | null;
  /** Cheaper per kg, L or piece than the cheapest current same-product price. */
  mightBeCheaper: boolean;
}

type StorePrice = UseStoreShelfPrices_ItemFragment['storePrices'][number];
type SimilarPrice =
  UseStoreShelfPrices_ItemFragment['similarStorePrices'][number];

// Compared as a shopper reads them.
const shownOf = ({ amount, currencyCode }: Money, decimalsOf: DecimalsOf) =>
  amountAsShown(amount, decimalsOf(currencyCode));

const moneyIn =
  (decimalsOf: DecimalsOf) =>
  ({ amount, currencyCode }: Money) =>
    formatCurrency(amount, currencyCode, decimalsOf(currencyCode));

/** What a price per kg, L or piece is per; null while its unit is not held. */
function basisOf(
  units: UnitIndex,
  normalized: { per: { unitId: string } } | null,
): PriceBasis | null {
  const unit = unitOfAmount(units, normalized?.per);
  return unit ? priceBasisOf(unit.type) : null;
}

// Prices compare only on one basis and in one currency.
const comparableKey = (basis: PriceBasis, currencyCode: string) =>
  `${basis}:${currencyCode}`;

interface SoldPrice {
  price: Money;
  unit: Parameters<typeof unitLabel>[0];
  basis: PriceBasis | null | undefined;
  normalizedPrice: Money | null | undefined;
}

/**
 * A price as sold, and its price per kg, L or piece where that differs: a
 * piece at its own per-piece price reads "$3.49 each", once.
 */
function pricesOf(
  t: Translate<'catalog'>,
  decimalsOf: DecimalsOf,
  { price, unit, basis, normalizedPrice }: SoldPrice,
): { price: string; perBasis: string | null } {
  const money = moneyIn(decimalsOf);
  const asSold = shownOf(price, decimalsOf);
  const normalized =
    normalizedPrice == null ? null : shownOf(normalizedPrice, decimalsOf);
  return {
    price:
      basis === 'EACH' && normalized === asSold
        ? t('labels.pricePer.each', { price: money(price) })
        : t('labels.pricePer.unit', {
            price: money(price),
            unit: unitLabel(unit),
          }),
    perBasis:
      basis && normalizedPrice != null && normalized !== asSold
        ? pricePerBasis(t, basis, money(normalizedPrice))
        : null,
  };
}

/** The days the API's typical and lowest prices span. */
const PRICE_HISTORY_DAYS = 90;
/** Under this many days with a price, the usual and the low name their span. */
const SHORT_HISTORY_DAYS = 30;

/** Where a row stands among the others, which its own fields cannot say. */
type RowMarks = Pick<StoreShelfPriceRow, 'isCheapest' | 'tag'>;

function rowOf(
  node: StorePrice,
  marks: RowMarks,
  t: Translate<'catalog'>,
  decimalsOf: DecimalsOf,
  units: UnitIndex,
): StoreShelfPriceRow {
  const money = moneyIn(decimalsOf);
  const shown = (amount: Money) => shownOf(amount, decimalsOf);
  const price = shown(moneyOf(node.price.money));
  const typical = shown(moneyOf(node.typicalPrice.money));
  const short = node.coveredDays < SHORT_HISTORY_DAYS;

  let usual: string | null = null;
  if (typical !== price) {
    const typicalText = money(moneyOf(node.typicalPrice.money));
    usual = short
      ? t('storeShelfPrices.usuallyOver', {
          price: typicalText,
          count: node.coveredDays,
        })
      : t('storeShelfPrices.usually', { price: typicalText });
  }

  return {
    storeId: node.store.id,
    storeName: node.store.name,
    ...pricesOf(t, decimalsOf, {
      price: moneyOf(node.price.money),
      unit: heldEntry(units, node.price.per.unit),
      basis: basisOf(units, node.normalizedPrice),
      normalizedPrice:
        node.normalizedPrice && moneyOf(node.normalizedPrice.money),
    }),
    wasPrice: node.isOnPromotion
      ? t('storeShelfPrices.was', {
          price: money(moneyOf(node.regularPrice.money)),
        })
      : null,
    usual,
    lowest:
      node.isCurrent &&
      price <= shown(moneyOf(node.lowestPrice.money)) &&
      price < typical
        ? t('storeShelfPrices.lowestIn', {
            count: short ? node.coveredDays : PRICE_HISTORY_DAYS,
          })
        : null,
    lastSeen: node.isCurrent
      ? null
      : t('storeShelfPrices.lastSeen', {
          date: formatMonthDay(new Date(node.confirmedAt)),
        }),
    aisle: firstNonBlank(node.aisle) ?? null,
    ...marks,
  };
}

function similarRowOf(
  similar: SimilarPrice,
  cheapestSame: ReadonlyMap<string, number>,
  t: Translate<'catalog'>,
  decimalsOf: DecimalsOf,
  units: UnitIndex,
  nameOf: CatalogNameOf,
): SimilarShelfPriceRow {
  const normalized = moneyOf(similar.normalizedPrice.money);
  const basis = basisOf(units, similar.normalizedPrice);
  const cheapest = basis
    ? cheapestSame.get(comparableKey(basis, normalized.currencyCode))
    : undefined;
  const size = similar.packageSize
    ? formatPackageSize(
        similar.packageSize.value,
        heldEntry(units, similar.packageSize.unit),
      )
    : null;
  return {
    storeId: similar.store.id,
    storeName: similar.store.name,
    product: [nameOf(similar.product), size].filter(Boolean).join(' · '),
    ...pricesOf(t, decimalsOf, {
      price: moneyOf(similar.price.money),
      unit: heldEntry(units, similar.price.per.unit),
      basis,
      normalizedPrice: normalized,
    }),
    mightBeCheaper:
      cheapest !== undefined && shownOf(normalized, decimalsOf) < cheapest,
  };
}

/**
 * The similar products worth showing: at a store that lacks the item, or
 * cheaper per kg, L or piece than the item there.
 */
function similarRowsOf(
  prices: UseStoreShelfPrices_ItemFragment['storePrices'],
  similar: UseStoreShelfPrices_ItemFragment['similarStorePrices'],
  t: Translate<'catalog'>,
  decimalsOf: DecimalsOf,
  units: UnitIndex,
  nameOf: CatalogNameOf,
): SimilarShelfPriceRow[] {
  const current = prices.filter(node => node.isCurrent);
  const cheapestSame = new Map<string, number>();
  const sameAt = new Map<string, StorePrice>();
  for (const node of current) {
    sameAt.set(node.store.id, node);
    const basis = basisOf(units, node.normalizedPrice);
    if (!basis || !node.normalizedPrice) continue;
    const money = moneyOf(node.normalizedPrice.money);
    const key = comparableKey(basis, money.currencyCode);
    const shown = shownOf(money, decimalsOf);
    const held = cheapestSame.get(key);
    if (held === undefined || shown < held) cheapestSame.set(key, shown);
  }
  return similar
    .filter(row => {
      const same = sameAt.get(row.store.id);
      if (!same) return true;
      const basis = basisOf(units, row.normalizedPrice);
      const theirs = moneyOf(row.normalizedPrice.money);
      const ours = same.normalizedPrice && moneyOf(same.normalizedPrice.money);
      return (
        basis !== null &&
        basisOf(units, same.normalizedPrice) === basis &&
        ours !== null &&
        ours.currencyCode === theirs.currencyCode &&
        shownOf(theirs, decimalsOf) < shownOf(ours, decimalsOf)
      );
    })
    .map(row => similarRowOf(row, cheapestSame, t, decimalsOf, units, nameOf));
}

/** Whether a host shows its prices section: any store priced either way. */
export const hasShelfPrices = (prices: {
  rows: readonly unknown[];
  similarRows: readonly unknown[];
}): boolean => prices.rows.length > 0 || prices.similarRows.length > 0;

/**
 * An item's shelf price at each store that collected one, in the server's
 * order: current prices cheapest first, then the stale; then another product
 * of its kind at each of the household's stores, where it lacks the item or
 * costs less per unit. Nothing is asked or shown without a list, with Budget
 * & prices off, or with the build's `storeShelfPrices` off. The row of
 * `tagged`, when it names a store, is tagged as what it is.
 */
export function useStoreShelfPrices(
  itemId: string | undefined,
  listId: string | null | undefined,
  tagged: { storeId: string | undefined; as: ShelfPriceTag },
) {
  const { t } = useTranslation('catalog');
  const decimalsOf = useCurrencyDecimals();
  const units = useUnitIndex();
  const nameOf = useCatalogName();
  const offered = useFeatureFlag('storeShelfPrices');
  const pricesShown = useBudgetAndPricesEnabled();
  const subject =
    offered && pricesShown && itemId && listId ? { itemId, listId } : null;
  // A store-mode scan's lookup stores these with the item, so this asks only
  // for an item that came another way.
  const { error } = useQuery(
    StoreShelfPricesDocument,
    subject
      ? { variables: { itemId: subject.itemId }, fetchPolicy: 'cache-first' }
      : skipToken,
  );
  useApolloErrorLogger(StoreShelfPricesDocument, error);
  const item = useFragment({
    fragment: UseStoreShelfPrices_ItemFragmentDoc,
    fragmentName: 'useStoreShelfPrices_item',
    from: subject ? { __typename: 'Item', id: subject.itemId } : null,
  });

  const prices = item.complete ? item.data.storePrices : [];
  return {
    similarRows: item.complete
      ? similarRowsOf(
          prices,
          item.data.similarStorePrices,
          t,
          decimalsOf,
          units,
          nameOf,
        )
      : [],
    rows: prices.map((node, index) =>
      rowOf(
        node,
        {
          // The server ranks the current prices it can compare first, by what
          // a kg, L or piece costs: a first row that is neither says none is.
          isCheapest:
            index === 0 &&
            node.isCurrent &&
            node.normalizedPrice !== null &&
            prices.length > 1,
          tag: node.store.id === tagged.storeId ? tagged.as : null,
        },
        t,
        decimalsOf,
        units,
      ),
    ),
  };
}
