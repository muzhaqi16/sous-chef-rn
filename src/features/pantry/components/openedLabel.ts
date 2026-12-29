import type { TranslateFn } from '#i18n';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { formatDate } from '#features/pantry/hooks/usePantryItemTransformation';

/** The day a part was opened, or that it is part used where nobody said when. */
export function openedLabel(
  {
    openedAt,
    isOpened,
    status,
  }: Pick<PantryItemBatch, 'openedAt' | 'isOpened' | 'status'>,
  t: TranslateFn<'pantry'>,
): string | null {
  const date = formatDate(openedAt);
  if (date) return t('pantryItemDetail.batch.openedOn', { date });
  return isOpened && status === 'ACTIVE'
    ? t('pantryItemDetail.batch.partUsed')
    : null;
}
