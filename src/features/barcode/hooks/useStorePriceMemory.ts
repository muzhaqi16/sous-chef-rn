import { skipToken, useFragment, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import { PriceComparisonScope } from '#graphql/generated/schemaTypes';
import {
  priceBasisOf,
  pricePerBasis,
  type Money,
  type PriceBasis,
} from '#domain/money';
import { useCurrencyDecimals } from '#hooks/settings/useMoney';
import { formatCurrency } from '#utils/formatters/number';
import { formatMonthDay } from '#utils/formatters/date';
import { useSelectedHomeId } from '#store/useAppStore';
import {
  HouseholdUsualUnitPriceDocument,
  StorePriceMemoryDocument,
  UseStorePriceMemory_ItemFragmentDoc,
  type HouseholdUsualUnitPriceQueryVariables,
} from './useStorePriceMemory.generated';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { unitLabel } from '#utils/formatQuantity';
import {
  type UnitIndex,
  unitOfAmount,
  useUnitIndex,
} from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { moneyOf } from '#entities/currency/moneyData';

/** The newest price the household paid, worded for the card. */
export interface LastPaidLine {
  price: string;
  storeName: string | null;
  paidOn: string;
  isOnSale: boolean;
}

/** The typical price at the store being shopped, else its chain. */
export interface TypicalLine {
  price: string;
  chainName: string | null;
}

/** What a price per kg, L or piece is per; null while its unit is not held. */
function basisOf(
  units: UnitIndex,
  normalized: { per: { unitId: string } } | null | undefined,
): PriceBasis | null {
  const unit = unitOfAmount(units, normalized?.per);
  return unit ? priceBasisOf(unit.type) : null;
}

// A basis not known here: the price alone, never a blank label.
function perBasis(
  t: Translate<'barcode'>,
  basis: PriceBasis | null,
  price: string,
): string {
  return basis ? pricePerBasis(t, basis, price) ?? price : price;
}

/**
 * Store mode's price lines for a scanned product: what the household last paid
 * and usually pays, and what it typically costs here. Every line reads per kg,
 * L or each on one basis; a last price the server could not put on it shows
 * per its own unit. A line the server has nothing for is null. `unit` and
 * `recordsIn` are what the price sheet counts in and the currency it records,
 * which a typed price is compared in.
 */
export function useStorePriceMemory(
  itemId: string,
  listId: string | undefined,
  unit: { id: string; symbol: string } | undefined,
  recordsIn: string | null,
) {
  const { t } = useTranslation('barcode');
  const units = useUnitIndex();
  const homeId = useSelectedHomeId();
  const shown = listId && homeId ? { listId, homeId } : null;
  // The scan's lookup stores these with the item and the list in store mode,
  // so this asks only for an item that came another way.
  const { error: memoryError } = useQuery(
    StorePriceMemoryDocument,
    shown
      ? {
          variables: { itemId, homeId: shown.homeId },
          fetchPolicy: 'cache-first',
        }
      : skipToken,
  );
  useApolloErrorLogger(StorePriceMemoryDocument, memoryError);
  const paid = useFragment({
    fragment: UseStorePriceMemory_ItemFragmentDoc,
    fragmentName: 'useStorePriceMemory_item',
    from: shown ? { __typename: 'Item', id: itemId } : null,
    variables: { homeId: shown?.homeId ?? '' },
  });
  const { shoppingList: shopped } = useShoppingListDetails(shown?.listId);
  const summary = paid.complete ? paid.data.householdPriceSummary : undefined;
  // A list line counting in a unit of its own: the usual per one of that.
  const ownUnit =
    paid.complete && unit && unit.id !== paid.data.usualUnit.id
      ? unit
      : undefined;
  const ownUnitPrice = useQuery(
    HouseholdUsualUnitPriceDocument,
    shown && ownUnit
      ? {
          variables: {
            itemId,
            homeId: shown.homeId,
            unit: { id: ownUnit.id },
          },
          fetchPolicy: 'cache-first',
        }
      : skipToken,
  );
  useApolloErrorLogger(HouseholdUsualUnitPriceDocument, ownUnitPrice.error);
  const decimalsOf = useCurrencyDecimals();
  const money = ({ amount, currencyCode }: Money) =>
    formatCurrency(amount, currencyCode, decimalsOf(currencyCode));

  const usual = summary?.usual ?? null;
  const last = summary?.lastPaid ?? null;
  const usualBasis = usual ? basisOf(units, usual.medianPrice) : null;
  const lastBasis = basisOf(units, last?.normalizedPrice);
  const basis = usualBasis ?? lastBasis;

  let lastPaid: LastPaidLine | null = null;
  if (summary && last) {
    const normalized = last.normalizedPrice;
    lastPaid = {
      price:
        normalized && lastBasis && lastBasis === basis
          ? perBasis(t, lastBasis, money(moneyOf(normalized.money)))
          : t('labels.pricePer.unit', {
              price: money(moneyOf(last.unitPrice.money)),
              unit: unitLabel(heldEntry(units, last.unitPrice.per.unit)),
            }),
      storeName: last.store?.name ?? null,
      paidOn: formatMonthDay(new Date(last.purchasedAt)),
      isOnSale: last.isOnSale,
    };
  }

  const comparison = paid.complete ? paid.data.priceComparison : undefined;
  const store = shopped ? shopped.targetStore : undefined;
  const rows = (comparison?.rows ?? []).filter(
    row =>
      row.hasMinimumSample &&
      (basis === null || basisOf(units, row.medianPrice) === basis),
  );
  const atStore =
    store &&
    rows.find(
      row =>
        row.priceScope === PriceComparisonScope.Store &&
        row.store?.id === store.id,
    );
  const chain = store?.chain;
  const atChain =
    chain &&
    rows.find(
      row =>
        row.priceScope === PriceComparisonScope.Chain &&
        row.chain?.id === chain.id,
    );
  const typicalRow = atStore ?? atChain;

  // `skipToken` keeps the last run's answer, which may be another unit's, and
  // holds no variables before a first run.
  const asked: Partial<HouseholdUsualUnitPriceQueryVariables> =
    ownUnitPrice.variables;
  const ownUsual =
    ownUnit && asked.unit?.id === ownUnit.id && asked.homeId === shown?.homeId
      ? ownUnitPrice.data?.item?.householdPriceSummary.usual?.unitPrice
      : undefined;
  const usualPrice = ownUnit ? ownUsual : usual?.unitPrice;
  const usualPerUnit = usualPrice ? moneyOf(usualPrice.money) : null;
  /**
   * How a price per one of `unit` compares with the usual, to the currency's
   * smallest coin; null where the server could not put the usual on that unit.
   */
  const compareToUsual = (paidPerUnit: number): string | null => {
    if (!summary || !unit || usualPerUnit === null) return null;
    // The usual is in the caller's currency, the typed price in the list's.
    const { currencyCode } = usualPerUnit;
    if (currencyCode !== recordsIn) return null;
    const scale = 10 ** (decimalsOf(currencyCode) ?? 2);
    const difference =
      Math.round(paidPerUnit * scale) - Math.round(usualPerUnit.amount * scale);
    const usualText = t('labels.pricePer.unit', {
      price: money(usualPerUnit),
      unit: unitLabel(unit),
    });
    if (difference === 0) {
      return t('barcode.price.sameAsUsual', { usual: usualText });
    }
    const options = {
      difference: money({
        amount: Math.abs(difference) / scale,
        currencyCode,
      }),
      usual: usualText,
    };
    return difference > 0
      ? t('barcode.price.aboveUsual', options)
      : t('barcode.price.belowUsual', options);
  };

  return {
    lastPaid,
    usual:
      summary && usual
        ? perBasis(t, usualBasis, money(moneyOf(usual.medianPrice.money)))
        : null,
    typical:
      comparison && typicalRow
        ? {
            price: perBasis(
              t,
              basisOf(units, typicalRow.medianPrice),
              money(moneyOf(typicalRow.medianPrice.money)),
            ),
            chainName: atStore ? null : chain?.name ?? null,
          }
        : null,
    compareToUsual,
  };
}
