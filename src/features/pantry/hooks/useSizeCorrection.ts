import {
  batchesOfStackNow,
  pantryItemsNow,
} from '#entities/pantryItem/pantryItemData';
import { useUnitIndex } from '#entities/unit/unitData';
import { useCorrectPackageSize } from '#features/pantry/offline/pantryData';
import type { PackageSizeCorrectionInput } from '#features/pantry/types';
import { packageHolds } from '#features/pantry/utils/correctWeightFormConfig';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { formatNetWeightDisplay } from '#utils/formatQuantity';

type Holds = ReturnType<typeof packageHolds>;

/** What a batch's package holds now, and its stack's name. */
function heldNow(pantryItemId: string, batchId: string) {
  const [stack] = pantryItemsNow([pantryItemId]);
  const batch = batchesOfStackNow(pantryItemId).find(
    ({ id }) => id === batchId,
  );
  return stack && batch
    ? { name: stack.name, holds: packageHolds(stack, batch) }
    : null;
}

/**
 * The size that stood before, stated again; null where stating it would not
 * bring it back: there was none, or it was of another kind.
 */
function statedAgain(
  { amount, unit, countType }: Holds,
  { unitId, unitType }: PackageSizeCorrectionInput,
): Omit<PackageSizeCorrectionInput, 'reason'> | null {
  if (amount === null || !unit) return null;
  const isCount = unitType === 'COUNT';
  if (isCount !== (countType === 'COUNT')) return null;
  if (isCount && unit.id !== unitId) return null;
  return { amount, unitId: unit.id, unitType: countType };
}

/** Corrects what a batch's package holds, and says so, with Undo. */
export function useSizeCorrection(pantryItemId: string) {
  const { t } = useTranslation('pantry');
  const { correctPackageSize } = useCorrectPackageSize();
  const units = useUnitIndex();

  /** Resolves null once it stands, else why it was refused, for its field. */
  const correctSize = async (
    batchId: string,
    input: PackageSizeCorrectionInput,
  ): Promise<string | null> => {
    const before = heldNow(pantryItemId, batchId);
    const refused = await correctPackageSize(pantryItemId, batchId, input);
    if (refused) return refused;

    if (!before) return null;
    // As stated: the rows hold the size before it where only the server converts.
    const size = formatNetWeightDisplay(input.amount, units.get(input.unitId));
    const earlier = statedAgain(before.holds, input);
    toastService.success(t('itemForm.saved', { name: before.name }), {
      detail: size ? t('correctWeight.sizeNow', { size }) : undefined,
      action: earlier
        ? {
            label: t('labels.undo'),
            onPress: () => {
              void undo(batchId, earlier);
            },
          }
        : undefined,
    });
    return null;
  };

  const undo = async (
    batchId: string,
    earlier: Omit<PackageSizeCorrectionInput, 'reason'>,
  ) => {
    const refused = await correctSize(batchId, {
      ...earlier,
      reason: t('correctWeight.undoReason'),
    });
    if (refused) toastService.error(refused);
  };

  return { correctSize };
}
