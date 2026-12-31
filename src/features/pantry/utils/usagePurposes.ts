import type { UsagePurpose } from '#entities/pantryItem/domain/usage';
import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import { isOwnKey } from '#domain/isOwnKey';

const LABEL_KEYS: Record<UsagePurpose, TranslationKey<'pantry'>> = {
  ADJUSTMENT: 'usagePurpose.ADJUSTMENT',
  COOKING: 'usagePurpose.COOKING',
  GENERAL: 'usagePurpose.GENERAL',
  GIFT: 'usagePurpose.GIFT',
  MEAL_PREP: 'usagePurpose.MEAL_PREP',
  RESTOCK: 'usagePurpose.RESTOCK',
  SNACK: 'usagePurpose.SNACK',
  TRANSFER: 'usagePurpose.TRANSFER',
  WASTE: 'usagePurpose.WASTE',
};

/** What food was used for, as a use offers it, the likeliest first. */
export const USE_PURPOSE_OPTIONS: ReadonlyArray<{
  labelKey: TranslationKey<'pantry'>;
  value: UsagePurpose;
}> = [
  { labelKey: 'consumeItem.purposeCooking', value: 'COOKING' },
  { labelKey: 'labels.mealPrep', value: 'MEAL_PREP' },
  { labelKey: 'usagePurpose.SNACK', value: 'SNACK' },
  { labelKey: 'labels.general', value: 'GENERAL' },
  { labelKey: 'usagePurpose.GIFT', value: 'GIFT' },
  { labelKey: 'consumeItem.purposeTransfer', value: 'TRANSFER' },
];

/**
 * What moved the stock, as a history says it. The server can send a member
 * newer than this build, which reads as unknown, never as the raw member.
 */
export const usagePurposeLabel = (
  purpose: UsagePurpose,
  t: Translate<'pantry'>,
): string =>
  isOwnKey(LABEL_KEYS, purpose) ? t(LABEL_KEYS[purpose]) : t('labels.unknown');
