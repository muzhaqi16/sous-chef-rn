/**
 * The pantry's latest writes: each takes ids and values, and states as its
 * lock the version of the stack the device holds as it sends.
 */
import { useApolloClient, useMutation } from '@apollo/client/react';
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
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  type PantryItemBatchRow,
} from '#entities/pantryItem/pantryRows.generated';
import { localUnit } from '#entities/unit/localUnit';
import { ChangePantryItemItemDocument } from '#features/pantry/hooks/mutations/useMovePantryItem.generated';
import type {
  PackageSizeCorrectionInput,
  Recount,
} from '#features/pantry/types';
import { useTranslation } from '#i18n';
import { heldRow } from '#replica/useRow';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { presentFailure } from '#utils/errors/presentFailure';
import { generateEntityId } from '#utils/generateEntityId';
import {
  adjustPantryItemQuantityWrite,
  correctPantryItemPackageSizeWrite,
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

/**
 * A recount: what the stack holds, set absolutely. `idempotencyKey` keeps a
 * queued replay from writing its ledger row twice.
 */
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
          idempotencyKey: generateEntityId(),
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
 * fraction remains, so the remaining weight scales, and `idempotencyKey` keeps
 * a replay from writing the history twice. A count is what the stack is used
 * by: a new one defines it, and the one it has corrects the batch's.
 */
export function useCorrectPackageSize() {
  const { t } = useTranslation();
  const client = useApolloClient();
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
              portionUnit: localUnit(client.cache, unitId, ''),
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
            idempotencyKey: generateEntityId(),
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

/** Moves a stack onto another catalog item, keeping all of its stock. */
export function useMovePantryItem() {
  const { t } = useTranslation();
  const [changeItem, { loading }] = useMutation(ChangePantryItemItemDocument);
  const settle: SettleOptions = {
    document: ChangePantryItemItemDocument,
    title: t('relinkItem.failedTitle'),
    fallback: t('relinkItem.failedBody'),
  };

  const moveToItem = async (
    id: string,
    itemId: string,
    onConflictRefresh: () => void,
  ): Promise<MoveOutcome> => {
    const version = heldRow(PANTRY_ITEM_TABLE, id)?.version;
    if (version === undefined) {
      await unread(settle);
      return { status: 'failed' };
    }
    const settled = await settleMutation(
      () => changeItem({ variables: { input: { id, itemId, version } } }),
      { ...settle, present: 'none' },
    );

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

  return { moveToItem, moving: loading };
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
