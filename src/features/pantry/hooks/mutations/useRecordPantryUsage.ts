import { useTranslation } from '#i18n';
import { errorService } from '#services/errorService';
import { alertService } from '#services/alertService';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { SettleStatus } from '#apollo/utils/settleMutation';
import { rereadRankedUnits } from '#features/pantry/offline/rankedUnits';
import { useInTrackingUnit } from '#entities/pantryItem/pantryItemData';
import { usageAmountInputOf } from '#features/pantry/offline/stackInputs';
import type {
  UsagePurpose,
  WasteReason,
} from '#entities/pantryItem/domain/usage';
import {
  TopLevelErrorCode,
  type CreatePantryItemUsageInput,
} from '#graphql/generated/schemaTypes';
import { usesWithoutAccount } from '#store/accessors';
import { unnamedUnit } from '#apollo/utils/unnamedUnit';
import { todayKey } from '#utils/dateUtils';
import type { DrawStockInputs } from '#features/pantry/offline/localWrites';
import { createPantryItemUsageWrite } from '#features/pantry/offline/localWrites';

/** The uses whose unit the server remembers: not waste, a transfer or a gift. */
const REMEMBERS_ITS_UNIT: ReadonlySet<UsagePurpose> = new Set<UsagePurpose>([
  'COOKING',
  'SNACK',
  'MEAL_PREP',
  'GENERAL',
]);

export interface PantryUsage {
  pantryItemId: string;
  quantity: number;
  /** Everything the batch holds: the server takes what it holds, as held. */
  all?: boolean;
  usageUnitId: string | undefined;
  usage: {
    purpose: UsagePurpose;
    notes?: string | null;
    wasteReason?: WasteReason | null;
    isComposted?: boolean | null;
    isRecycled?: boolean | null;
  };
  /** Taken from this batch alone, never the stack's usual draw order. */
  batchId?: string;
  fallback: string;
}

/** A use or a waste of a stack, local-first: one usage write either way. */
export function useRecordPantryUsage() {
  const { t } = useTranslation();
  const inTrackingUnit = useInTrackingUnit();
  // Replays as the canonical mutation, deduped by its write's id.
  // The sheet holds an amount to the stock it reads, so the server refuses one
  // only when the stock moved meanwhile.
  const createUsage = useLocalWrite(createPantryItemUsageWrite, {
    fallback: t('errors.recordUsageFailedRetry'),
    copy: {
      INSUFFICIENT_QUANTITY: {
        title: t('deduction.stockMovedTitle'),
        body: t('deduction.stockMoved'),
      },
    },
  });

  const recordUsage = async ({
    pantryItemId,
    quantity,
    all = false,
    usageUnitId,
    usage,
    batchId,
    fallback,
  }: PantryUsage): Promise<SettleStatus> => {
    // Null moves the stock when the server answers. Whichever batch it comes
    // from, the stack holds that much less.
    const used = inTrackingUnit(pantryItemId, quantity, usageUnitId);
    const inputs: DrawStockInputs = {
      delta: used === null ? null : -used,
      stated: usageUnitId ? { amount: quantity, unitId: usageUnitId } : null,
      usedUnitId: REMEMBERS_ITS_UNIT.has(usage.purpose) ? usageUnitId : null,
      batchId: batchId ?? null,
      now: new Date().toISOString(),
    };
    const amount = usageAmountInputOf(pantryItemId, {
      quantity,
      unitId: usageUnitId,
      whole: all && !!batchId,
    });
    const unconvertible = used === null && usesWithoutAccount();
    if (!amount || unconvertible) {
      const settled = await unnamedUnit({
        fallback: unconvertible ? t('errors.unitNotConvertible') : fallback,
        document: createPantryItemUsageWrite.document,
      });
      return settled.status;
    }
    const input: CreatePantryItemUsageInput = {
      pantryItemId,
      usageAmount: amount,
      ...usage,
      ...(batchId ? { targetBatchId: batchId } : {}),
      today: todayKey(),
    };
    try {
      const settled = await createUsage.send({ input }, inputs, {
        settle: {
          fallback,
          on: {
            [TopLevelErrorCode.UnitInvalid]: () =>
              rereadRankedUnits(pantryItemId),
          },
        },
      });
      return settled.status;
    } catch (error) {
      errorService.reportError(error, { operation: 'Record pantry usage' });
      alertService.alert(t('labels.error'), fallback);
      return 'failed';
    }
  };

  return { recordUsage };
}
