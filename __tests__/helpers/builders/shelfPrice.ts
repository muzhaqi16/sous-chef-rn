/**
 * An item's shelf prices, in the app's terms, as the server answers a list
 * line's ask for them (`StoreShelfPrices`). A store's price is current, at its
 * usual and its low over 90 days, in US dollars a pound, with no sale, price
 * per kg, L or piece, or aisle, unless its seed says otherwise.
 */
import type { Unmasked } from '@apollo/client/masking';
import type { PriceBasis } from '#graphql/generated/schemaTypes';
import type { StoreShelfPricesQuery } from '#features/catalog/hooks/useStoreShelfPrices.generated';
import type { MockPart } from '../apolloMockProvider';
import { namedUnit, theUnits } from './reference';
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
  product: { id: string; name: string };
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

const unitOf = namedUnit;

const amountIn = (currencyCode: string) => (amount: number) => ({
  amount,
  currencyCode,
});

const storePriceOf = (seed: ShelfPriceSeed) => {
  const money = amountIn(seed.currency ?? 'USD');
  return {
    store: seed.store,
    price: money(seed.price),
    regularPrice: money(seed.was ?? seed.price),
    onPromotion: seed.was !== undefined,
    typicalPrice: money(seed.usual ?? seed.price),
    lowestPrice: money(seed.lowest ?? seed.price),
    coveredDays: seed.days ?? 90,
    normalizedPrice: seed.perBasis ? money(seed.perBasis.price) : null,
    normalizedBasis: seed.perBasis?.basis ?? null,
    isCurrent: seed.current ?? true,
    confirmedAt: seed.seenAt ?? SHELF_PRICE_SEEN,
    aisle: seed.aisle ?? null,
    unit: unitOf(seed.per ?? 'lb'),
  };
};

const similarPriceOf = (seed: SimilarPriceSeed) => {
  const money = amountIn(seed.currency ?? 'USD');
  return {
    store: seed.store,
    product: seed.product,
    price: money(seed.price),
    unit: unitOf(seed.per ?? 'pc'),
    packageNetWeight: seed.size?.value ?? null,
    packageNetWeightUnit: seed.size ? unitOf(seed.size.unit) : null,
    normalizedPrice: money(seed.perBasis.price),
    basis: seed.perBasis.basis,
  };
};

/** The units the prices are sold and sized in, held as the reference data. */
export const theShelfPriceUnits = (
  prices: readonly ShelfPriceSeed[],
  similar: readonly SimilarPriceSeed[] = [],
): Seed =>
  theUnits(
    ...new Set([
      ...prices.map(seed => seed.per ?? 'lb'),
      ...similar.flatMap(seed => [
        seed.per ?? 'pc',
        ...(seed.size ? [seed.size.unit] : []),
      ]),
    ]),
  );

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
