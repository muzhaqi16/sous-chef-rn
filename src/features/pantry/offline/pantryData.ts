/**
 * The pantry's latest writes: each takes ids and values, and states as its
 * lock the version of the stack the device holds as it sends.
 */
import type { ApolloCache } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { feedEngine } from '#apollo/feed/feedEngine';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import {
  settleMutation,
  type Settled,
  type SettleOptions,
} from '#apollo/utils/settleMutation';
import { localBrand } from '#entities/brand/localBrand';
import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import type {
  PantryItemChanges,
  PickedName,
} from '#entities/pantryItem/domain/pantryItem';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  type PantryItemBatchRow,
  type PantryItemFields,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { localStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { unitIndexIn, unitRef } from '#entities/unit/unitData';
import { heldReplica } from '#replica/heldReplica';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import type {
  PackageSizeCorrectionInput,
  Recount,
} from '#features/pantry/types';
import type {
  InventoryThresholdsInput,
  NetWeightInput,
  StorageDetailsInput,
  UpdatePantryItemInput,
} from '#graphql/generated/schemaTypes';
import { useTranslation } from '#i18n';
import { heldRow } from '#replica/useRow';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { presentFailure } from '#utils/errors/presentFailure';
import { statedAmount } from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';
import { normalizeNumericTextForApi } from '#utils/parseDecimalInput';
import { findHeldPantryItemDuplicate } from '#entities/pantryItem/pantryItemData';
import {
  adjustPantryItemQuantityWrite,
  changePantryItemItemWrite,
  correctPantryItemPackageSizeWrite,
  updatePantryItemQuantityWrite,
  updatePantryItemWrite,
  updatePantryWrite,
  type SetStockInputs,
} from './localWrites';

/** A write on a stack the device holds no version of: it fails unsent. */
const unread = (settle: SettleOptions): Promise<Settled<unknown>> =>
  settleMutation(
    () => Promise.reject(new UnreadVersionError('PantryItem')),
    settle,
  );

/** A recount: what the stack holds, set absolutely. */
export function useAdjustPantryItemQuantity() {
  const { t } = useTranslation();
  const settle: WriteSettle = { fallback: t('errors.adjustQuantityFailed') };
  const adjust = useLocalWrite(adjustPantryItemQuantityWrite, settle);

  /** Resolves whether the recount stands or waits to be sent. */
  const adjustQuantity = async (
    id: string,
    { newQuantity, reason, remainingNetWeight, units = {} }: Recount,
  ): Promise<boolean> => {
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    if (!stack) {
      await unread({
        ...settle,
        document: adjustPantryItemQuantityWrite.document,
      });
      return false;
    }
    // A figure stated in another unit is not shown ahead: only the server
    // converts it.
    const statedInOwnUnit = !units.newQuantityUnitId;
    const weightInOwnUnit = !units.remainingNetWeightUnitId;
    const inputs: SetStockInputs = {
      now: new Date().toISOString(),
      ...(statedInOwnUnit && { held: newQuantity }),
      ...(statedInOwnUnit &&
        weightInOwnUnit &&
        remainingNetWeight != null && { remainingNetWeight }),
    };
    const settled = await adjust.send(
      {
        input: {
          id,
          newQuantity,
          reason,
          version: stack.version,
          ...(remainingNetWeight != null ? { remainingNetWeight } : {}),
          ...units,
        },
      },
      inputs,
    );
    return settled.status !== 'failed';
  };

  return { adjustQuantity };
}

function scaledRemaining(
  batch: Pick<PantryItemBatchRow, 'netWeight' | 'remainingNetWeight'>,
  netWeight: number,
): number | null {
  if (batch.remainingNetWeight == null || !batch.netWeight) return null;
  return batch.remainingNetWeight * (netWeight / batch.netWeight);
}

/**
 * Corrects what a package holds. A measure restates one batch's size: the same
 * fraction remains, so the remaining weight scales. A count is what the stack
 * is used by: a new one defines it, and the one it has corrects the batch's.
 */
export function useCorrectPackageSize() {
  const { t } = useTranslation();
  const settle: WriteSettle = {
    fallback: t('errors.correctWeightFailed'),
    present: 'none',
  };
  const correct = useLocalWrite(correctPantryItemPackageSizeWrite, settle);
  const update = useLocalWrite(updatePantryItemWrite, settle);

  const refusalOf = ({ status, failure }: Settled<unknown>) =>
    status === 'failed' ? failure?.body ?? settle.fallback : null;

  /** Resolves null once it stands, else why it was refused, for its field. */
  const correctPackageSize = async (
    pantryItemId: string,
    batchId: string,
    { amount, unitId, unitType, reason }: PackageSizeCorrectionInput,
  ): Promise<string | null> => {
    const stack = heldRow(PANTRY_ITEM_TABLE, pantryItemId);
    if (!stack) {
      return refusalOf(
        await unread({
          ...settle,
          document: correctPantryItemPackageSizeWrite.document,
        }),
      );
    }

    if (unitType === 'COUNT' && stack.portionUnitId !== unitId) {
      return refusalOf(
        await update.send(
          {
            input: {
              id: pantryItemId,
              version: stack.version,
              measurementProfile: {
                portionUnitId: unitId,
                portionsPerTrackingUnit: amount,
              },
            },
          },
          {
            entity: { __typename: 'PantryItem', id: pantryItemId },
            fields: {
              portionUnitId: unitId,
              portionUnit: unitRef(unitId),
            },
          },
        ),
      );
    }

    const batch = heldRow(PANTRY_ITEM_BATCH_TABLE, batchId);
    // A batch's size is recorded in the stack's net-weight unit; a size stated
    // in another unit is converted by the server, so only its answer is shown.
    const sameUnit = unitType !== 'COUNT' && stack.netWeightUnit?.id === unitId;
    const corrected =
      batch && sameUnit
        ? {
            netWeight: amount,
            remainingNetWeight: scaledRemaining(batch, amount),
          }
        : {};

    return refusalOf(
      await correct.send(
        {
          input: {
            batchId,
            correction:
              unitType === 'COUNT'
                ? { portionsPerTrackingUnit: amount }
                : {
                    packageSize: { netWeight: amount, netWeightUnitId: unitId },
                  },
            reason,
            version: stack.version,
          },
        },
        {
          entity: { __typename: 'PantryItemBatch', id: batchId },
          fields: corrected,
        },
      ),
    );
  };

  return { correctPackageSize };
}

type FieldsInput = Omit<UpdatePantryItemInput, 'id' | 'version'>;

const refTo = ({ id, name }: PickedName) => (id ? { id } : { name });

/** The input a change sends: empty when it changes nothing. */
function fieldsInputOf(changes: PantryItemChanges): FieldsInput {
  const input: FieldsInput = {};
  if (changes.name !== undefined) input.itemName = changes.name;
  const storage: StorageDetailsInput = {};
  if (changes.storageState) storage.storageState = changes.storageState;
  if (changes.condition) storage.condition = changes.condition;
  if (changes.location !== undefined) {
    storage.location = changes.location && refTo(changes.location);
  }
  if (changes.storageNotes !== undefined) {
    storage.storageNotes = changes.storageNotes;
  }
  if (Object.keys(storage).length > 0) input.storage = storage;
  if (changes.expiresOn !== undefined) input.expiresOn = changes.expiresOn;
  if (changes.tags) input.tags = [...changes.tags];
  const thresholds: InventoryThresholdsInput = {};
  if (changes.minQuantity !== undefined) {
    thresholds.minQuantity = changes.minQuantity;
  }
  if (changes.restockQuantity !== undefined) {
    thresholds.restockQuantity = changes.restockQuantity;
  }
  if (Object.keys(thresholds).length > 0) input.thresholds = thresholds;
  const size: NetWeightInput = {};
  if (changes.netWeight !== undefined) size.netWeight = changes.netWeight;
  if (changes.netWeightUnitId !== undefined) {
    size.netWeightUnitId = changes.netWeightUnitId;
  }
  if (Object.keys(size).length > 0) input.netWeight = size;
  if (changes.brand !== undefined) {
    input.brand = changes.brand && refTo(changes.brand);
  }
  return input;
}

/** What the stack shows until the server answers, in its own fields. */
function shownFields(
  changes: PantryItemChanges,
  stack: PantryItemRow,
  cache: ApolloCache,
): Partial<PantryItemFields> {
  const { location, brand, netWeight, netWeightUnitId } = changes;
  // A size in another unit restates every batch, which only the server does.
  const sizeShown =
    netWeight !== undefined &&
    (!netWeightUnitId || netWeightUnitId === stack.netWeightUnit?.id);
  return {
    updatedAt: new Date().toISOString(),
    ...(changes.name !== undefined && { itemName: changes.name }),
    ...(changes.storageState && { storageState: changes.storageState }),
    ...(changes.condition && { condition: changes.condition }),
    ...(changes.expiresOn !== undefined && { expiresOn: changes.expiresOn }),
    ...(changes.tags && { tags: [...changes.tags] }),
    ...(changes.minQuantity !== undefined && {
      minQuantity: changes.minQuantity,
    }),
    ...(changes.restockQuantity !== undefined && {
      restockQuantity: changes.restockQuantity,
    }),
    ...(sizeShown && { netWeight }),
    ...(changes.storageNotes !== undefined && {
      storageNotes: changes.storageNotes,
    }),
    // A typed name shows under an id of its own until the server finds or
    // creates it.
    ...(location !== undefined && {
      storageLocation:
        location &&
        localStorageLocation(
          location.id ? heldRow(STORAGE_LOCATION_TABLE, location.id) : null,
          location.name,
        ),
    }),
    ...(brand !== undefined && {
      brand: brand && localBrand(cache, brand.id, brand.name),
    }),
  };
}

/** An edit of a stack's own fields; one that changes nothing stands unsent. */
export function useUpdatePantryItem() {
  const { t } = useTranslation();
  const client = useApolloClient();
  const settle: WriteSettle = {
    fallback: t('errors.updateItemFailed'),
    onConflictRefresh: () => {
      feedEngine.catchUp();
    },
  };
  const update = useLocalWrite(updatePantryItemWrite, settle);

  /** Resolves whether the edit stands or waits to be sent. */
  const updatePantryItem = async (
    id: string,
    changes: PantryItemChanges,
  ): Promise<boolean> => {
    const input = fieldsInputOf(changes);
    if (Object.keys(input).length === 0) return true;
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    if (!stack) {
      await unread({ ...settle, document: updatePantryItemWrite.document });
      return false;
    }
    const settled = await update.send(
      { input: { ...input, id, version: stack.version } },
      {
        entity: { __typename: 'PantryItem', id },
        fields: shownFields(changes, stack, client.cache),
      },
    );
    return settled.status !== 'failed';
  };

  return { updatePantryItem };
}

/** An amount as typed ("1 1/4"), in the stack's own unit unless said. */
interface TypedQuantity {
  readonly quantity: string;
  /** Stated in the count multiple the stack is shown in: a dozen. */
  readonly inShownUnit?: boolean;
}

/** Sets what a stack holds; its unit changes through a unit change. */
export function useUpdatePantryItemQuantity() {
  const { t } = useTranslation();
  const settle: WriteSettle = {
    fallback: t('errors.updateItemFailed'),
    onConflictRefresh: () => {
      feedEngine.catchUp();
    },
  };
  const setQuantity = useLocalWrite(updatePantryItemQuantityWrite, settle);

  /** Resolves whether the amount stands or waits to be sent. */
  const updateQuantity = async (
    id: string,
    { quantity, inShownUnit = false }: TypedQuantity,
  ): Promise<boolean> => {
    const typed = parseFractionalInput(quantity);
    if (typed === null) return false;
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    if (!stack) {
      await unread({
        ...settle,
        document: updatePantryItemQuantityWrite.document,
      });
      return false;
    }
    const statedIn =
      inShownUnit && stack.displayUnit
        ? unitIndexIn(heldReplica()).get(stack.displayUnit.id)
        : undefined;
    // A dozen counts in pieces, the unit its factor is stated against.
    const inputs: SetStockInputs = {
      held: statedIn ? typed * statedIn.conversionFactor : typed,
      now: new Date().toISOString(),
      ...(statedIn && {
        shown: {
          __typename: 'DisplayAmount',
          quantity: typed,
          ...statedAmount(typed, statedIn, statedIn.displayAsFraction),
          unit: unitRef(statedIn.id),
        },
      }),
    };
    const settled = await setQuantity.send(
      {
        input: {
          id,
          // Fraction kept, separators normalized: the server parses the text
          // and refuses a comma decimal.
          quantity: normalizeNumericTextForApi(quantity),
          ...(statedIn && { unitId: statedIn.id }),
          version: stack.version,
        },
      },
      inputs,
    );
    return settled.status !== 'failed';
  };

  return { updateQuantity };
}

/**
 * `receiptCorrectionRecorded`: the household's next receipt reads the stack's
 * lines as the new item. `duplicate`: the pantry already holds the new item in
 * this unit, so nothing moved; that stack is named. Any other failure is
 * already reported.
 */
type MoveOutcome =
  | { status: 'moved'; receiptCorrectionRecorded: boolean }
  | { status: 'duplicate'; existingPantryItemId: string }
  | { status: 'failed' };

/**
 * Moves a stack onto another catalog item, keeping all of its stock. A stack
 * of that item in this unit the device holds is named before anything is sent.
 */
export function useMovePantryItem() {
  const { t } = useTranslation();
  const settle: WriteSettle = {
    title: t('relinkItem.failedTitle'),
    fallback: t('relinkItem.failedBody'),
  };
  const relink = useLocalWrite(changePantryItemItemWrite, {
    ...settle,
    present: 'none',
  });

  const moveToItem = async (
    id: string,
    picked: { id: string; name: string },
    onConflictRefresh: () => void,
  ): Promise<MoveOutcome> => {
    const stack = heldRow(PANTRY_ITEM_TABLE, id);
    if (!stack) {
      await unread({ document: ChangePantryItemItemDocument, ...settle });
      return { status: 'failed' };
    }
    const held = findHeldPantryItemDuplicate(stack.pantryId, {
      itemId: picked.id,
      unitId: stack.unit.id,
    });
    if (held) {
      return {
        status: 'duplicate',
        existingPantryItemId: held.existingPantryItemId,
      };
    }
    const settled = await relink.send(
      { input: { id, itemId: picked.id, version: stack.version } },
      { itemName: picked.name },
    );
    // Queued: the household's next receipt learns of it once the server has it.
    if (settled.status === 'queued') {
      return { status: 'moved', receiptCorrectionRecorded: false };
    }

    const payload = appliedPayload(settled.data);
    if (payload) {
      return {
        status: 'moved',
        receiptCorrectionRecorded: payload.receiptCorrectionRecorded,
      };
    }
    const refusal = settled.data?.changePantryItemItem;
    if (refusal?.__typename === 'DuplicatePantryItemError') {
      const [existingPantryItemId] = refusal.existingPantryItemIds;
      if (existingPantryItemId) {
        return { status: 'duplicate', existingPantryItemId };
      }
    }
    if (settled.failure) presentFailure(settled.failure, { onConflictRefresh });
    return { status: 'failed' };
  };

  return { moveToItem, moving: relink.sending };
}

/**
 * A pantry's name and description, set absolutely, so a queued replay lands
 * the same; a save made elsewhere since is refused, not overwritten.
 */
export function useSavePantry() {
  const { t } = useTranslation();
  const settle: WriteSettle = {
    fallback: t('errors.saveSettingsFailed'),
    onConflictRefresh: () => {
      feedEngine.catchUp();
    },
  };
  const update = useLocalWrite(updatePantryWrite, settle);

  /** Resolves whether the save stands or waits to be sent. */
  const savePantry = async (
    id: string,
    fields: { name: string; description: string },
  ): Promise<boolean> => {
    const pantry = heldRow(PANTRY_TABLE, id);
    if (!pantry) {
      await unread({ ...settle, document: updatePantryWrite.document });
      return false;
    }
    const settled = await update.send(
      { input: { id, ...fields, version: pantry.version } },
      { entity: { __typename: 'Pantry', id }, fields },
    );
    return settled.status !== 'failed';
  };

  return { savePantry };
}
