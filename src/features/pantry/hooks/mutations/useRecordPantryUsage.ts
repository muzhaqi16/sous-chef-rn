import { useTranslation } from '#i18n';
import type { Amount } from '#domain/measure';
import { errorService } from '#services/errorService';
import { alertService } from '#services/alertService';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { SettleStatus } from '#apollo/utils/settleMutation';
import { rereadRankedUnits } from '#features/pantry/offline/rankedUnits';
import {
  useStockMessage,
  type StockChange,
} from '#features/catalog/hooks/useStockMessage';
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
import { refusedAsUnconvertible, unnamedUnit } from '#apollo/utils/unnamedUnit';
import { todayKey } from '#utils/dateUtils';
import { generateEntityId } from '#utils/generateEntityId';
import type { DrawStockInputs } from '#features/pantry/offline/localWrites';
import { createPantryItemUsageWrite } from '#features/pantry/offline/localWrites';

/** The uses whose unit the server remembers: not waste, a transfer or a gift. */
const REMEMBERS_ITS_UNIT: ReadonlySet<UsagePurpose> = new Set<UsagePurpose>([
  'COOKING',
  'SNACK',
  'MEAL_PREP',
  'GENERAL',
]);

/** What a use is said to have done, where that is more exact than used. */
const DID_BY_PURPOSE: Partial<Record<UsagePurpose, StockChange['did']>> = {
  COOKING: 'cooked',
  WASTE: 'threwOut',
};

export interface PantryUsage {
  pantryItemId: string;
  quantity: number;
  /** Everything the batch holds: the server takes what it holds, as held. */
  all?: boolean;
  usageUnitId: string | undefined;
  /**
   * What `quantity` takes of the stack, as the person confirmed it, where only
   * an estimate says: exactly this is drawn.
   */
  estimate?: Amount | null;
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
  const { t } = useTranslation('pantry');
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

  const { tellChange } = useStockMessage();

  const recordUsage = async ({
    pantryItemId,
    quantity,
    all = false,
    usageUnitId,
    estimate = null,
    usage,
    batchId,
    fallback,
  }: PantryUsage): Promise<SettleStatus> => {
    // Null moves the stock when the server answers. Whichever batch it comes
    // from, the stack holds that much less.
    const drawn = estimate ?? { quantity, unitId: usageUnitId };
    const used = inTrackingUnit(pantryItemId, drawn.quantity, drawn.unitId);
    const inputs: DrawStockInputs = {
      delta: used === null ? null : -used,
      stated: drawn.unitId
        ? { amount: drawn.quantity, unitId: drawn.unitId }
        : null,
      usedUnitId: REMEMBERS_ITS_UNIT.has(usage.purpose) ? usageUnitId : null,
      batchId: batchId ?? null,
      now: new Date().toISOString(),
    };
    const amount = usageAmountInputOf(pantryItemId, {
      quantity,
      unitId: usageUnitId,
      whole: all && !!batchId,
    });
    const { document } = createPantryItemUsageWrite;
    const refused = refusedAsUnconvertible(used !== null, { document });
    if (refused) return (await refused).status;
    if (!amount) return (await unnamedUnit({ fallback, document })).status;
    const input: CreatePantryItemUsageInput = {
      pantryItemId,
      usageAmount: amount,
      // Everything a batch holds is no estimate, and is refused with one.
      ...(estimate && amount.measured
        ? {
            estimatedQuantity: {
              value: estimate.quantity,
              unit: { id: estimate.unitId },
            },
          }
        : {}),
      ...usage,
      // Only a batch named here has its sealed ones set apart under our id.
      ...(batchId
        ? { targetBatchId: batchId, sealedBatchId: generateEntityId() }
        : {}),
      today: todayKey(),
    };
    const told: StockChange = {
      did: DID_BY_PURPOSE[usage.purpose] ?? 'used',
      stated: usageUnitId ? { quantity, unitId: usageUnitId } : null,
    };
    try {
      const settled = await tellChange(pantryItemId, told, () =>
        createUsage.send({ input }, inputs, {
          settle: {
            fallback,
            on: {
              [TopLevelErrorCode.UnitInvalid]: () =>
                rereadRankedUnits(pantryItemId),
            },
          },
        }),
      );
      return settled.status;
    } catch (error) {
      errorService.reportError(error, { operation: 'Record pantry usage' });
      alertService.alert(t('labels.error'), fallback);
      return 'failed';
    }
  };

  return { recordUsage };
}
