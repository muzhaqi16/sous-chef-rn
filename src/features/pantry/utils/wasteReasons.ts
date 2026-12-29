import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import type { WasteReason } from '#entities/pantryItem/domain/usage';

/** The reason every waste picker starts on. */
export const DEFAULT_WASTE_REASON: WasteReason = 'EXPIRED';

/** Why food went to waste, as every waste picker offers it, the likeliest first. */
export const WASTE_REASON_OPTIONS: ReadonlyArray<{
  labelKey: TranslationKey<'pantry'>;
  value: WasteReason;
}> = [
  { labelKey: 'labels.expired', value: 'EXPIRED' },
  { labelKey: 'recordWaste.reasonSpoiled', value: 'SPOILED' },
  { labelKey: 'labels.mold', value: 'MOLD' },
  { labelKey: 'labels.pest', value: 'PEST' },
  { labelKey: 'labels.cookingFail', value: 'COOKING_FAIL' },
  { labelKey: 'recordWaste.reasonSpilled', value: 'SPILLED' },
  { labelKey: 'recordWaste.reasonBurnt', value: 'BURNT' },
  { labelKey: 'labels.overstock', value: 'OVERSTOCK' },
  { labelKey: 'recordWaste.reasonBadTaste', value: 'TASTE' },
  { labelKey: 'labels.gaveAway', value: 'GAVE_AWAY' },
  { labelKey: 'labels.unknownLoss', value: 'UNKNOWN_LOSS' },
  { labelKey: 'itemType.OTHER', value: 'OTHER' },
];

/** A reason as every picker offers it; unknown for one this build predates. */
export const wasteReasonLabel = (
  reason: WasteReason,
  t: Translate<'pantry'>,
): string =>
  t(
    WASTE_REASON_OPTIONS.find(({ value }) => value === reason)?.labelKey ??
      'labels.unknown',
  );
