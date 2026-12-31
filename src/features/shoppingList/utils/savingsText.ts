import type { Translate } from '#i18n/types';
import type {
  SavingsLine,
  SavingsLineKind,
  SavingsStore,
} from '#features/shoppingList/domain/savings';

type T = Translate<'shoppingList'>;

/** The list's store; else not enough prices; else the saving, or none. */
export function storeSavingText(store: SavingsStore, t: T): string | null {
  if (store.isTarget) return t('listSavings.listStore');
  if (store.total === null) return t('listSavings.notEnoughPrices');
  const { saving } = store;
  if (!saving) return null;
  const count = saving.coveredLines;
  if (saving.kind === 'aboutTheSame') {
    return t('listSavings.aboutTheSameOnItems', { count });
  }
  const { amount } = saving;
  return saving.kind === 'save'
    ? t('listSavings.saveOnItems', { amount, count })
    : t('listSavings.moreOnItems', { amount, count });
}

/** What a price that is not the product's own is marked as. */
export function priceKindText(kind: SavingsLineKind, t: T): string | null {
  switch (kind) {
    case 'similar':
      return t('listSavings.similar');
    case 'estimated':
      return t('listSavings.estimated');
    case 'same':
    case 'none':
      return null;
  }
}

/** The list store's price for the line, and the gap where both are on the shelf. */
function comparisonText(line: SavingsLine, t: T): string | null {
  if (!line.atListStore) return null;
  const there = t('listSavings.atListStore', { price: line.atListStore });
  if (!line.difference) return there;
  const gap =
    line.difference.kind === 'cheaper'
      ? t('listSavings.cheaperBy', { amount: line.difference.amount })
      : t('listSavings.dearerBy', { amount: line.difference.amount });
  return `${there} · ${gap}`;
}

/** A line's facts, one to a row line: the product, why it's estimated, the gap, its age. */
export const savingsLineFacts = (line: SavingsLine, t: T) => ({
  product: line.product,
  estimated: line.kind === 'estimated' ? t('listSavings.estimatedHint') : null,
  comparison: comparisonText(line, t),
  lastSeen: line.lastSeen,
});
