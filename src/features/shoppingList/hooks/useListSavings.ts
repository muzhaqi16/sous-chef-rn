import { skipToken, useQuery } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import type { Translate } from '#i18n/types';
import type { ReadingSystem } from '#domain/measure';
import { usePreservedValue } from '#hooks/utils/usePreservedValue';
import { useIsApiUnavailable, useUsesWithoutAccount } from '#store/useAppStore';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import type { Money } from '#domain/money';
import { useCurrencyDecimals, type DecimalsOf } from '#hooks/settings/useMoney';
import { chainOption, storeOption, type StoreOption } from '#domain/stores';
import { formatMonthDay } from '#utils/formatters/date';
import {
  formatApproximateCurrency,
  formatCurrency,
  formatDistance,
} from '#utils/formatters/number';
import { formatPackageSize } from '#utils/formatQuantity';
import type { SavingsLineKind } from '#features/shoppingList/domain/savings';
import { savingsLineKindOf } from '#features/shoppingList/graphql/storeLineMatch';
import {
  useNamedLines,
  type NamedLine,
} from '#features/shoppingList/offline/namedLines';
import {
  ListSavingsDocument,
  type ListSavingsQuery,
} from './useListSavings.generated';
import {
  type ChainIndex,
  useChainIndex,
} from '#entities/storeChain/storeChainData';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { moneyOf } from '#entities/currency/moneyData';

type Answer = ListSavingsQuery['shoppingListStoreSavings'];
type Candidate = Answer['candidates'][number];
type Line = Candidate['lines'][number];

/** One line at one store, worded. */
export interface SavingsLine {
  lineId: string;
  name: string;
  photoUrl: string | null;
  kind: SavingsLineKind;
  /** What the line's quantity costs there; null for no price. */
  price: string | null;
  /** The product a similar price came from, and its size. */
  product: string | null;
  /** When a stale price was seen. */
  lastSeen: string | null;
  /** The line's price at the list's store, at another store. */
  atListStore: string | null;
  /** Against the list's store, where both price it on the shelf. */
  difference: { kind: 'cheaper' | 'dearer'; amount: string } | null;
}

/** What a store saves against the list's store, worded. */
export type StoreSaving =
  | { kind: 'aboutTheSame'; coveredLines: number }
  | { kind: 'save' | 'more'; amount: string; coveredLines: number };

/** One store the list is compared at. */
export interface SavingsStore {
  option: StoreOption;
  isTarget: boolean;
  /** Null until its own and similar prices cover half the lines. */
  total: string | null;
  saving: StoreSaving | null;
  /** "Prices from ALDI Wilkinsburg, 4 mi away": where its prices come from. */
  standIn: string | null;
  lines: SavingsLine[];
}

export interface ListSavings {
  /** When the server answered: the prices are as of then. */
  answeredAt: string;
  stores: SavingsStore[];
}

const onShelf = (kind: SavingsLineKind) =>
  kind === 'same' || kind === 'similar';

/**
 * The answer, worded: every rule (kinds, the 8-day staleness, half coverage,
 * the lines a saving covers, "about the same", stand-ins) is the server's.
 */
function toListSavings(
  answer: Answer,
  lineNamed: ReadonlyMap<string, NamedLine>,
  t: Translate,
  readingSystem: ReadingSystem,
  decimalsOf: DecimalsOf,
  { units, chains }: { units: UnitIndex; chains: ChainIndex },
): ListSavings {
  const placesOf = (code: string) => decimalsOf(code) ?? 2;
  const money = ({ amount, currencyCode }: Money) =>
    formatCurrency(amount, currencyCode, decimalsOf(currencyCode));
  // "About": to the whole unit, where one is not too coarse.
  const roughly = ({ amount, currencyCode }: Money) =>
    Math.abs(amount) >= 1
      ? formatApproximateCurrency(Math.abs(amount), currencyCode)
      : money({ amount: Math.abs(amount), currencyCode });
  const minor = ({ amount, currencyCode }: Money) =>
    Math.round(amount * 10 ** placesOf(currencyCode));

  const target = answer.candidates.find(candidate => candidate.isTarget);
  const atTarget = new Map(
    (target?.lines ?? []).map(line => [line.line.id, line]),
  );

  const lineOf = (
    line: Line,
    named: NamedLine,
    isTarget: boolean,
  ): SavingsLine => {
    const kind = savingsLineKindOf(line.kind);
    const amount =
      kind === 'none' || !line.totalPrice ? null : moneyOf(line.totalPrice);
    const there = isTarget ? undefined : atTarget.get(line.line.id);
    const thereKind = there ? savingsLineKindOf(there.kind) : 'none';
    const therePrice = thereKind === 'none' ? null : there?.totalPrice;
    const thereAmount = therePrice ? moneyOf(therePrice) : null;
    // Only shelf prices at both compare, as the server's saving counts them,
    // and only in one currency.
    const gap =
      amount !== null &&
      thereAmount !== null &&
      amount.currencyCode === thereAmount.currencyCode &&
      onShelf(kind) &&
      onShelf(thereKind)
        ? minor(thereAmount) - minor(amount)
        : 0;
    const size = line.packageSize
      ? formatPackageSize(
          line.packageSize.value,
          heldEntry(units, line.packageSize.unit),
        )
      : null;
    return {
      lineId: named.id,
      name: named.name,
      photoUrl: named.photoUrl,
      kind,
      price: amount === null ? null : money(amount),
      product:
        kind === 'similar' && line.product
          ? [line.product.name, size].filter(Boolean).join(' · ')
          : null,
      lastSeen:
        !line.isCurrent && line.observedAt
          ? t('listSavings.lastSeen', {
              date: formatMonthDay(new Date(line.observedAt)),
            })
          : null,
      atListStore: thereAmount === null ? null : money(thereAmount),
      difference:
        gap === 0 || amount === null
          ? null
          : {
              kind: gap > 0 ? 'cheaper' : 'dearer',
              amount: money({
                amount: Math.abs(gap) / 10 ** placesOf(amount.currencyCode),
                currencyCode: amount.currencyCode,
              }),
            },
    };
  };

  const storeOf = (candidate: Candidate): SavingsStore | null => {
    const chain = heldEntry(chains, candidate.chain);
    const option = candidate.store
      ? storeOption(candidate.store)
      : chain
      ? chainOption(chain)
      : null;
    if (!option) return null;
    const answered = candidate.savingVsTarget;
    const saving = answered && {
      ...answered,
      savedAmount: moneyOf(answered.savedAmount),
    };
    return {
      option,
      isTarget: candidate.isTarget,
      total: candidate.total === null ? null : money(moneyOf(candidate.total)),
      saving: !saving
        ? null
        : saving.isAboutTheSame
        ? { kind: 'aboutTheSame', coveredLines: saving.coveredLines }
        : {
            kind: saving.savedAmount.amount > 0 ? 'save' : 'more',
            amount: roughly(saving.savedAmount),
            coveredLines: saving.coveredLines,
          },
      standIn: candidate.standIn
        ? t('listSavings.standIn', {
            store: candidate.standIn.store.name,
            distance: formatDistance(
              candidate.standIn.distanceKm,
              readingSystem,
              t,
            ),
          })
        : null,
      // A line the held list lacks is gone from it.
      lines: candidate.lines.flatMap(line => {
        const named = lineNamed.get(line.line.id);
        return named ? [lineOf(line, named, candidate.isTarget)] : [];
      }),
    };
  };

  return {
    answeredAt: answer.answeredAt,
    stores: answer.candidates.flatMap(candidate => storeOf(candidate) ?? []),
  };
}

/**
 * Could you save? The list at its store and the household's usual stores,
 * line by line. Nothing is asked with Budget & prices off. `cache-first`
 * reads the answer the section stored, so a store's item view asks nothing
 * and opens offline.
 */
export function useListSavings(
  listId: string | undefined,
  fetchPolicy: 'cache-and-network' | 'cache-first' = 'cache-and-network',
) {
  const { t } = useTranslation();
  const readingSystem = useReadingSystem();
  const decimalsOf = useCurrencyDecimals();
  const units = useUnitIndex();
  const chains = useChainIndex();
  const pricesShown = useBudgetAndPricesEnabled();
  const unavailable = useIsApiUnavailable();
  const withoutAccount = useUsesWithoutAccount();
  const { data, loading, error, refetch } = useQuery(
    ListSavingsDocument,
    listId && pricesShown
      ? {
          variables: { listId },
          // Prices move as items are ticked: each open asks again.
          fetchPolicy,
          // A preview: the resync would spend the per-minute budget.
          refetchOn: false,
        }
      : skipToken,
  );
  const asked = !!listId && pricesShown;
  // A failed refresh answers no data: this list's last answer stands. A
  // skipped query keeps its last answer too, which may be another list's.
  const preserved = usePreservedValue(
    asked ? data?.shoppingListStoreSavings : undefined,
    undefined,
    listId ?? '',
  );
  const answer = asked ? preserved : undefined;
  const lineNamed = useNamedLines([
    ...new Set(
      (answer?.candidates ?? []).flatMap(candidate =>
        candidate.lines.map(({ line }) => line.id),
      ),
    ),
  ]);
  return {
    /**
     * Budget & prices is on and there is a list: the comparison is asked for.
     * The server compares, so nothing stands in for it without an account.
     */
    offered: asked && !withoutAccount,
    savings: answer
      ? toListSavings(answer, lineNamed, t, readingSystem, decimalsOf, {
          units,
          chains,
        })
      : null,
    loading: loading && !answer,
    /** The request failed or never could: the last answer, if any, stands. */
    failed: !!error || unavailable,
    retry: () => {
      if (asked) void refetch();
    },
  };
}

/** One store's lines, from the answer the section stored; null until read. */
export function useStoreSavingsLines(listId: string, storeKey: string) {
  const { savings, loading, retry } = useListSavings(listId, 'cache-first');
  return {
    store:
      savings?.stores.find(candidate => candidate.option.key === storeKey) ??
      null,
    loading,
    retry,
  };
}
