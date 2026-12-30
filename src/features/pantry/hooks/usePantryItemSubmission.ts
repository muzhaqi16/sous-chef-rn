import { useTranslation } from '#i18n';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { piecesHeld } from '#entities/unit/domain/piecesHeld';
import { useUnitIndex } from '#entities/unit/unitData';
import { contentsOf } from '#domain/stockAmount';
import { statedContents } from '#utils/packageContents';
import { parseFractionalInput } from '#utils/fractionUtils';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { refByIdOrName } from '#utils/refInput';
import { toDateKey } from '#domain/dateKey';
import type { AddPantryItemFormData } from '#features/pantry/types';
import { usePreferredCurrency } from '#hooks/settings/useMoney';

export function usePantryItemSubmission({
  pantryId,
  onSuccess,
}: {
  pantryId: string | undefined;
  onSuccess: () => void;
}) {
  const { t } = useTranslation('pantry');
  const { addItem, adding } = usePantryIntake(pantryId);
  const asksCost = useBudgetAndPricesEnabled();
  const preferredCurrency = usePreferredCurrency();
  const units = useUnitIndex();

  const handleConfirm = async ({
    itemName,
    quantityInput,
    unitId,
    unitType,
    sizeInput,
    sizeUnitDisplay,
    sizeUnitId,
    sizeUnitType,
    storageState,
    expirationDate,
    selectedStorageLocationId,
    storageLocation,
    storageNotes,
    condition,
    tags,
    brand,
    category,
    minQuantity,
    restockQuantity,
    storeId,
    storeName,
    costPerUnit,
    acquisitionMethod,
  }: AddPantryItemFormData) => {
    // No validation here. The sheet's yup schema owns it and reports on the
    // field; `handleSubmit` only reaches this on a valid form. `quantity` is
    // therefore known to parse.
    const quantity = parseFractionalInput(quantityInput);
    if (quantity === null) return;

    const contents = statedContents({
      unitType,
      sizeInput,
      sizeUnitDisplay,
      sizeUnitId,
      sizeUnitType,
    });
    const pack = contents && piecesHeld(contents, unitId, units);
    const { packageSize, measurementProfile } = contentsOf(
      pack ? null : contents,
    );
    const landsIn = pack?.unitId ?? unitId;

    // Typed for one of what was counted, as a cost is: a pack's is its pieces.
    const levelOf = (typed: string) =>
      typed.trim() ? parseDecimalInput(typed) * (pack?.quantity ?? 1) : null;
    const levels = {
      minQuantity: levelOf(minQuantity),
      restockQuantity: levelOf(restockQuantity),
    };

    // Sent only when the user gave some: `storeId` comes from a picked store
    // (no free-text store name), and `acquisitionMethod` rides along with any
    // purchase field or a non-default method. With prices off, no cost is sent,
    // whatever the hidden field holds.
    const parsedCost =
      asksCost && costPerUnit.trim()
        ? parseDecimalInput(costPerUnit)
        : undefined;
    const costValue =
      parsedCost !== undefined && !isNaN(parsedCost) && parsedCost > 0
        ? parsedCost
        : undefined;
    // A typed cost is in the account's currency, as the form shows it, and for
    // one of what was counted: a pack's is shared by its pieces.
    const cost =
      costValue === undefined
        ? undefined
        : {
            amount: costValue / (pack?.quantity ?? 1),
            currencyCode: preferredCurrency,
          };
    const purchase =
      storeId || costValue !== undefined || acquisitionMethod !== 'PURCHASED'
        ? {
            storeId: storeId ?? undefined,
            costPerUnit: cost,
            acquisitionMethod,
          }
        : undefined;

    const expiresOn = expirationDate ? toDateKey(expirationDate) : undefined;
    const tagList = tags
      ? tags
          .split(',')
          .map(tag => tag.trim())
          .filter(Boolean)
      : undefined;
    const input = {
      // The form resolves a typed unit before it submits and refuses text no unit has.
      amount: {
        measured: {
          quantity: quantity * (pack?.quantity ?? 1),
          unit: landsIn ? { id: landsIn } : null,
        },
      },
      storage: {
        storageState: storageState ?? undefined,
        condition,
        location: refByIdOrName(selectedStorageLocationId, storageLocation),
        storageNotes: storageNotes.trim() || undefined,
      },
      purchase,
      expiresOn,
      tags: tagList,
      thresholds:
        levels.minQuantity !== null || levels.restockQuantity !== null
          ? {
              minQuantity: levels.minQuantity ?? undefined,
              restockQuantity: levels.restockQuantity ?? undefined,
            }
          : undefined,
      netWeight: packageSize ?? undefined,
      measurementProfile,
      item: {
        inline: {
          name: itemName.trim(),
          brand: brand.trim() || undefined,
          category: refByIdOrName(null, category),
        },
      },
    };

    // What the row shows until the server answers, beyond what `input` states.
    const local = {
      expiresOn: expiresOn ?? null,
      storageLocationId: selectedStorageLocationId,
      location: storageLocation.trim() || null,
      ...levels,
      condition,
      acquisitionMethod,
      costPerUnit: cost ?? null,
      store: storeId ? { id: storeId, name: storeName.trim() } : null,
      storageNotes: storageNotes.trim() || null,
      tags: tagList ?? [],
    };

    // A refusal naming a field (`packageSize` is reachable from this form)
    // reads as its localized `errors.field.*` copy.
    const outcome = await addItem(itemName.trim(), input, {
      local,
      present: 'alert',
      fallback: t('errors.addItemFailed'),
    });
    // Applied or queued — the item stays (and replays if queued offline). A
    // held product joins its stack or opens its own, never refused.
    if (outcome.status === 'added') onSuccess();
  };

  return { handleConfirm, loading: adding };
}
