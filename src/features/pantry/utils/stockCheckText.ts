import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import { countedAmount } from '#entities/pantryItem/domain/countEntry';
import type { StockDoubtReason } from '#entities/pantryItem/domain/stockCheck';
import { leftAsRead } from '#entities/pantryItem/domain/stockDisplay';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import { formatQuantityWithUnit } from '#utils/formatQuantity';
import { formatRelativeToNow } from '#utils/formatters/date';
import type {
  CheckFound,
  FirstAnswer,
  FrozenNote,
  GivenAnswer,
} from '#features/pantry/domain/stockCheck';
import type { StockCheckRow } from '#features/pantry/hooks/useStockCheck';
import { enteredBy, type StockCountValues } from './stockCountFormConfig';
import { wasteReasonLabel } from './wasteReasons';

export const FIRST_ANSWER_LABELS: Record<
  FirstAnswer,
  TranslationKey<'pantry'>
> = {
  STILL_GOOD: 'pantryScreen.stockCheckStillGood',
  STILL_HAVE: 'pantryScreen.stockCheckStillHave',
  USED_UP: 'pantryScreen.stockCheckGone',
  FROZE_IT: 'freeze.stated',
};

/** What the link to an answer one tap further says, and the way back to it. */
export const REFINEMENT_LABELS: Record<
  GivenAnswer,
  TranslationKey<'pantry'>
> = {
  SOME_LEFT: 'pantryScreen.stockCheckDifferentAmount',
  STILL_GOOD: 'pantryScreen.stockCheckAmountRight',
  STILL_HAVE: 'pantryScreen.stockCheckAmountRight',
  THREW_OUT: 'pantryScreen.stockCheckThrewItOut',
  USED_UP: 'pantryScreen.stockCheckUsedUp',
  FROZE_LATE: 'freeze.afterDate',
  FROZE_IT: 'freeze.beforeDate',
};

export const FROZEN_NOTE_LABELS: Record<
  FrozenNote,
  TranslationKey<'pantry'>
> = {
  countedBefore: 'freeze.countedBefore',
  staysPast: 'freeze.staysPast',
  unseen: 'stillGood.unseen',
};

/** Why the server doubts a stack, in the app's words; null for one this build predates. */
const reasonLabel = (
  reason: StockDoubtReason,
): TranslationKey<'pantry'> | null => {
  switch (reason) {
    case 'NOT_CONFIRMED_RECENTLY':
      return 'pantryScreen.stockDoubtNotConfirmed';
    case 'PAST_EXPIRY':
      return 'pantryScreen.stockDoubtPastExpiry';
    case 'PAST_PREDICTED_RUN_OUT':
      return 'pantryScreen.stockDoubtPastRunOut';
    case 'PREDICTED_RUN_OUT_SOON':
      return 'pantryScreen.stockDoubtRunOutSoon';
    default:
      return null;
  }
};

/**
 * The server's evidence on a row, in the app's words. The date it was last
 * confirmed says "not checked in a while" with the time in it, so it stands in
 * for that reason; a stack the server gave no answer for is not known.
 */
const evidenceOf = (row: StockCheckRow, t: Translate<'pantry'>): string[] => {
  const confirmed = row.lastConfirmedAt
    ? t('pantryScreen.stockLastConfirmed', {
        when: formatRelativeToNow(new Date(row.lastConfirmedAt)),
      })
    : null;
  const reasons = row.reasons.flatMap(reason => {
    if (reason === 'NOT_CONFIRMED_RECENTLY' && confirmed) {
      return [];
    }
    const key = reasonLabel(reason);
    return key ? [t(key)] : [];
  });
  return [
    ...(row.level === null ? [t('pantryScreen.stockLevelUnknown')] : []),
    ...reasons,
    ...(confirmed ? [confirmed] : []),
  ];
};

/**
 * The evidence on rows: what every row shares, said once above them, and what
 * is each row's own, in the order of the rows.
 */
export function evidenceOnRows(
  rows: readonly StockCheckRow[],
  t: Translate<'pantry'>,
): { shared: string[]; own: string[][] } {
  const said = rows.map(row => evidenceOf(row, t));
  const [first = []] = said;
  const shared = first.filter(part => said.every(row => row.includes(part)));
  return {
    shared,
    own: said.map(row => row.filter(part => !shared.includes(part))),
  };
}

/** What a row's count comes to; null where it leaves the amount as recorded. */
const amountAfter = (
  { opening }: Pick<StockCheckRow, 'opening'>,
  count: StockCountValues,
): string | null => {
  const entered = enteredBy(opening, count);
  if (entered.went === 'nowhere') return null;
  const { quantity, unit } = countedAmount(opening, entered);
  return formatQuantityWithUnit(leftAsRead(quantity, 'COUNT'), unit);
};

/** What the pantry says is left, and what a count being entered makes it. */
export function amountText(
  row: Pick<StockCheckRow, 'amount' | 'opening'>,
  count: StockCountValues | undefined,
  t: Translate<'pantry'>,
): string | null {
  const after = count ? amountAfter(row, count) : null;
  return row.amount !== null && after !== null
    ? t('unitChange.beforeAfter', { before: row.amount, after })
    : row.amount;
}

/** A folded row's Threw out, with its reason. */
export const threwOutText = (reason: WasteReason, t: Translate<'pantry'>) =>
  `${t('pantryItemDetail.batch.wasted')} · ${wasteReasonLabel(reason, t)}`;

/** How a saved check found the stacks; empty where it found none. */
export const foundText = (
  { right, changed, gone, frozen }: CheckFound,
  t: Translate<'pantry'>,
): string =>
  [
    right > 0 && t('pantryScreen.stockCheckRight', { count: right }),
    changed > 0 && t('pantryScreen.stockCheckChanged', { count: changed }),
    gone > 0 && t('pantryScreen.stockCheckAreGone', { count: gone }),
    frozen > 0 && t('pantryScreen.stockCheckAreFrozen', { count: frozen }),
  ]
    .filter(Boolean)
    .join(', ');
