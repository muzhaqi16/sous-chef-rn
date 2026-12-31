import {
  expiryAlert,
  expiryStatus,
  frozenDuration,
  isStillGoodDue,
  readExpiry,
  suggestedFreeze,
} from '#domain/expiry';
import {
  isKeptFrozen,
  type PantryItem,
} from '#entities/pantryItem/domain/pantryItem';
import { hasRunOut } from '#entities/pantryItem/domain/stockDisplay';
import type { Translate } from '#i18n/types';

/** What a pantry row says of its stack, and what it offers for it. */
interface RowStatus {
  status: {
    tone: 'pending' | 'info' | 'error' | 'warning' | 'neutral';
    text: string;
  } | null;
  /** How long freezing it would give it, beside the date that suggests it. */
  freezeTip: string | null;
  isOutOfStock: boolean;
  /** Its date passed, and a person can say it is still good. */
  canVouch: boolean;
}

/**
 * One status per row. An empty stack has nothing left to expire, so it reads as
 * out of stock whatever its date; otherwise an alerting date outranks stock,
 * and stock outranks a check.
 */
export function rowStatus(
  item: PantryItem,
  {
    today,
    isPending,
    pendingUses,
  }: {
    today: string;
    isPending: boolean;
    /** What was entered of a use only the server can convert, never a guess. */
    pendingUses: string | null;
  },
  t: Translate<'pantry'>,
): RowStatus {
  const isOutOfStock = hasRunOut(item);
  const expiry = readExpiry(
    item.expiresOn,
    item.expiryKind,
    today,
    isKeptFrozen(item),
  );
  const canVouch =
    !isOutOfStock && !!expiry && expiry.days < 0 && isStillGoodDue(item, today);
  const says = (
    status: RowStatus['status'],
    freezeTip: string | null = null,
  ) => ({
    status,
    freezeTip,
    isOutOfStock,
    canVouch,
  });

  if (isPending) {
    return says({
      tone: 'pending',
      text: pendingUses
        ? t('pantryScreen.pendingAmount', { amount: pendingUses })
        : t('status.syncing'),
    });
  }
  if (isOutOfStock) {
    return says({ tone: 'info', text: t('pantryScreen.outOfStock') });
  }
  if (!expiryAlert(expiry) && item.isLowStock) {
    return says({ tone: 'info', text: t('pantryScreen.runningLow') });
  }
  const dateStatus = expiryStatus(expiry, t);
  // Beside the expiry it answers, never beside another status.
  const freeze = dateStatus && suggestedFreeze(item, today);
  return says(
    dateStatus,
    freeze &&
      t('freeze.suggestion', { duration: frozenDuration(freeze, today, t) }),
  );
}
