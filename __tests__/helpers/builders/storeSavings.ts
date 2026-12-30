/**
 * A list's stores compared, as the server answers it, in the app's terms. A
 * store totals $60 with no saving against the list's store; a line's price
 * there is the same product's, current, $3.49 and seen the morning of the
 * answer. A line it prices is one of the list's, seeded at version 1.
 */
import type { Money } from '#domain/money';
import { money } from '../fixtures/money';
import type { ListSavingsQuery } from '#features/shoppingList/hooks/useListSavings.generated';
import { StoreLineMatch } from '#graphql/generated/schemaTypes';
import { type ItemNames, namesConnection } from './itemNames';
import { namedUnit, theReference, unitIdOf } from './reference';
import type { Seed } from './seed';
import type { ShoppingListLineSeed } from './shoppingList';

type Answer = ListSavingsQuery['shoppingListStoreSavings'];
type Candidate = Answer['candidates'][number];
type Cell = Candidate['lines'][number];

/** When the server answered. */
export const ANSWERED_AT = '2026-10-29T15:00:00.000Z';
const SEEN_TODAY = '2026-10-29T09:00:00.000Z';

const usd = (amount: number): Money => ({ amount, currencyCode: 'USD' });

const moneyRow = ({
  amount,
  currencyCode,
}: Money): NonNullable<Candidate['total']> => money(amount, currencyCode);

/** A store a comparison names. */
export interface ComparedStore {
  id: string;
  name: string;
}

export const GIANT_EAGLE: ComparedStore = {
  id: 's-ge',
  name: 'Giant Eagle Banksville',
};
export const ALDI: ComparedStore = { id: 's-aldi', name: 'ALDI Banksville' };
export const KROGER: ComparedStore = {
  id: 's-kroger',
  name: 'Kroger Mt Lebanon',
};

/** One line's price at a store. */
export interface StorePriceSeed {
  line: ShoppingListLineSeed;
  /** How the store's product stands for the line: the same one unless stated. */
  match?: StoreLineMatch;
  /** $3.49 unless stated; null where it has none. */
  price?: Money | null;
  /** The moment it was last seen, for a price that is not current. */
  lastSeen?: string;
  /** The store's own product, with the size of one package. */
  product?: {
    id: string;
    name: string;
    /** Its name in other languages. */
    names?: ItemNames;
    size?: { weight: number; unit: string };
  };
}

/** A store compared with the list's own. */
export interface ComparedStoreSeed {
  /** The store; null for a chain the household shops at but holds no store of. */
  store: ComparedStore | null;
  chain?: { id: string; name: string };
  /** The list's own store, which the others are compared against. */
  isListStore?: boolean;
  /** Another store whose prices it takes, this far away. */
  pricesFrom?: { store: ComparedStore; km: number };
  /** $60 unless stated; null where too few lines are priced. */
  total?: Money | null;
  /** What it saves against the list's $60, over the lines it covers. */
  saving?: { amount: number; coveredLines: number; isAboutTheSame?: boolean };
  prices?: readonly StorePriceSeed[];
}

const cellOf = ({
  line,
  match = StoreLineMatch.Same,
  price = usd(3.49),
  lastSeen,
  product,
}: StorePriceSeed): Cell => ({
  __typename: 'StoreSavingsLine',
  line: {
    __typename: 'ShoppingListItem',
    version: line.version ?? 1,
    id: line.id,
  },
  kind: match,
  totalPrice: price && moneyRow(price),
  isCurrent: lastSeen === undefined,
  observedAt: lastSeen ?? SEEN_TODAY,
  product: product
    ? {
        __typename: 'Item',
        version: 1,
        id: product.id,
        name: product.name,
        displayNamesConnection: namesConnection(product.names),
      }
    : null,
  packageSize: product?.size
    ? {
        __typename: 'Quantity',
        value: product.size.weight,
        unit: namedUnit(product.size.unit),
      }
    : null,
});

const candidateOf = ({
  store,
  chain,
  isListStore = false,
  pricesFrom,
  total = usd(60),
  saving,
  prices = [],
}: ComparedStoreSeed): Candidate => ({
  __typename: 'StoreSavingsCandidate',
  store: store && { __typename: 'Store', ...store, address: null },
  chain: chain ? { __typename: 'StoreChain', id: chain.id } : null,
  isTarget: isListStore,
  standIn: pricesFrom
    ? {
        __typename: 'PriceStandIn',
        distanceKm: pricesFrom.km,
        store: { __typename: 'Store', ...pricesFrom.store },
      }
    : null,
  total: total && moneyRow(total),
  savingVsTarget: saving
    ? {
        __typename: 'StoreSaving',
        savedAmount: moneyRow(usd(saving.amount)),
        targetAmount: moneyRow(usd(60)),
        coveredLines: saving.coveredLines,
        isAboutTheSame: saving.isAboutTheSame ?? false,
      }
    : null,
  lines: prices.map(cellOf),
});

/** The chains and package units `stores` name, as the device's reference data holds them. */
export const theComparedReference = (
  stores: readonly ComparedStoreSeed[],
): Seed =>
  theReference({
    chains: stores.flatMap(({ chain }) => (chain ? [chain] : [])),
    units: stores.flatMap(({ prices = [] }) =>
      prices.flatMap(({ product }) =>
        product?.size
          ? [{ id: unitIdOf(product.size.unit), symbol: product.size.unit }]
          : [],
      ),
    ),
  });

/** The server's answer comparing `stores`, the list's own among them. */
export const storesCompared = (
  stores: readonly ComparedStoreSeed[],
): { shoppingListStoreSavings: Answer } => ({
  shoppingListStoreSavings: {
    __typename: 'ShoppingListStoreSavings',
    answeredAt: ANSWERED_AT,
    candidates: stores.map(candidateOf),
  },
});
