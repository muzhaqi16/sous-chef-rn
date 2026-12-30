/**
 * An item's shelf prices, in the app's terms, as the server answers a list
 * line's ask for them (`StoreShelfPrices`). A store's price is current, at its
 * usual and its low over 90 days, in US dollars a pound, with no sale, price
 * per kg, L or piece, or aisle, unless its seed says otherwise.
 */
import type { Unmasked } from '@apollo/client/masking';
import { type PriceBasis, UnitType } from '#graphql/generated/schemaTypes';
import type { StoreShelfPricesQuery } from '#features/catalog/hooks/useStoreShelfPrices.generated';
import type { MockPart } from '../apolloMockProvider';
import { type ItemNames, namesConnection } from './itemNames';
import { namedUnit, theReference, unitIdOf } from './reference';
import type { Seed } from './seed';

/** A price per kg, L or piece. */
export interface PerBasisSeed {
  basis: PriceBasis;
  price: number;
}

export interface ShelfPriceSeed {
  store: { id: string; name: string };
  price: number;
  /** Its currency; US dollars unless said. */
  currency?: string;
  /** The unit it is sold in, by symbol; a pound unless said. */
  per?: string;
  /** The regular price a sale replaces; unstated, it is not on sale. */
  was?: number;
  /** What it usually costs; unstated, its price. */
  usual?: number;
  /** Its lowest price; unstated, its price. */
  lowest?: number;
  /** The days of history the usual and the low span; 90 unless said. */
  days?: number;
  perBasis?: PerBasisSeed;
  /** False for a price the store has stopped listing. */
  current?: boolean;
  /** When the store last listed it. */
  seenAt?: string;
  aisle?: string;
}

export interface SimilarPriceSeed {
  store: { id: string; name: string };
  product: { id: string; name: string; names?: ItemNames };
  price: number;
  /** The unit it is sold in, by symbol; a piece unless said. */
  per?: string;
  /** Its package's size. */
  size?: { value: number; unit: string };
  perBasis: PerBasisSeed;
  currency?: string;
}

type Answer = MockPart<Unmasked<StoreShelfPricesQuery>>;

export const SHELF_PRICE_SEEN = '2026-10-16T18:11:52.922Z';

/** The unit a normalized price is per: 1 kg, 1 L or 1 piece. */
const BASIS_UNIT = {
  PER_KG: 'kg',
  PER_L: 'L',
  EACH: 'pc',
} as const satisfies Record<PriceBasis, string>;

/** What the price builders' units measure; a basis reads it off its unit. */
const UNIT_TYPES = new Map<string, UnitType>([
  ['kg', UnitType.Weight],
  ['lb', UnitType.Weight],
  ['L', UnitType.Volume],
  ['pc', UnitType.Count],
]);

/** `amount` for one of the unit `symbol` names, as the API states a price. */
const priceIn = (currencyCode: string) => (amount: number, symbol: string) => ({
  money: { amount: String(amount), currencyCode },
  per: { value: 1, unitId: unitIdOf(symbol), unit: namedUnit(symbol) },
});

const storePriceOf = (seed: ShelfPriceSeed) => {
  const price = priceIn(seed.currency ?? 'USD');
  const sold = seed.per ?? 'lb';
  return {
    store: seed.store,
    price: price(seed.price, sold),
    regularPrice: price(seed.was ?? seed.price, sold),
    isOnPromotion: seed.was !== undefined,
    typicalPrice: price(seed.usual ?? seed.price, sold),
    lowestPrice: price(seed.lowest ?? seed.price, sold),
    coveredDays: seed.days ?? 90,
    normalizedPrice: seed.perBasis
      ? price(seed.perBasis.price, BASIS_UNIT[seed.perBasis.basis])
      : null,
    isCurrent: seed.current ?? true,
    confirmedAt: seed.seenAt ?? SHELF_PRICE_SEEN,
    aisle: seed.aisle ?? null,
  };
};

const similarPriceOf = (seed: SimilarPriceSeed) => {
  const price = priceIn(seed.currency ?? 'USD');
  return {
    store: seed.store,
    product: {
      id: seed.product.id,
      name: seed.product.name,
      displayNamesConnection: namesConnection(seed.product.names),
    },
    price: price(seed.price, seed.per ?? 'pc'),
    packageSize: seed.size
      ? { value: seed.size.value, unit: namedUnit(seed.size.unit) }
      : null,
    normalizedPrice: price(
      seed.perBasis.price,
      BASIS_UNIT[seed.perBasis.basis],
    ),
  };
};

/** The units the prices are sold, sized and normalized in, held as the reference data. */
export const theShelfPriceUnits = (
  prices: readonly ShelfPriceSeed[],
  similar: readonly SimilarPriceSeed[] = [],
): Seed => {
  const symbols = new Set([
    ...prices.flatMap(seed => [
      seed.per ?? 'lb',
      ...(seed.perBasis ? [BASIS_UNIT[seed.perBasis.basis]] : []),
    ]),
    ...similar.flatMap(seed => [
      seed.per ?? 'pc',
      BASIS_UNIT[seed.perBasis.basis],
      ...(seed.size ? [seed.size.unit] : []),
    ]),
  ]);
  return theReference({
    units: [...symbols].map(symbol => ({
      id: unitIdOf(symbol),
      symbol,
      ...(UNIT_TYPES.has(symbol) && { type: UNIT_TYPES.get(symbol) }),
    })),
  });
};

/**
 * The server's answer for `itemId`: its price at each store in the order
 * given, then another product of its kind at the stores `similar` names.
 */
export const aShelfPricesAnswer = (
  itemId: string,
  prices: readonly ShelfPriceSeed[],
  similar: readonly SimilarPriceSeed[] = [],
): Answer => ({
  item: {
    id: itemId,
    storePrices: prices.map(storePriceOf),
    similarStorePrices: similar.map(similarPriceOf),
  },
});
