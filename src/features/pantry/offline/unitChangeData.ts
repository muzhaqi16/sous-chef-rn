/**
 * Moves a stack onto another tracking unit: preview what the change would do,
 * online, since only the server finds the route; then make it at the version
 * the preview read, shown on the rows in the figures the person confirmed and
 * sent when the server is reachable.
 */
import { useApolloClient } from '@apollo/client/react';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { openSeen, see } from '#apollo/pendingWrites/seen';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import type { Seen } from '#domain/seen';
import type {
  ChangeOutcome,
  PreviewOutcome,
  UnitChangePreview,
  UnitChangeRequest,
} from '#features/pantry/domain/unitChange';
import {
  ChangePantryItemUnitDocument,
  PantryItemUnitChangePreviewDocument,
  type PantryItemUnitChangePreviewQuery,
} from '#features/pantry/hooks/usePantryUnitChange.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { useIsApiUnavailable } from '#store/useAppStore';
import { useTranslation } from '#i18n';
import { errorService } from '#services/errorService';
import { isVersionConflictCode } from '#apollo/utils/versionConflict';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import {
  changePantryItemUnitWrite,
  type UnitChangeInputs,
} from './localWrites';

type PreviewAnswer =
  PantryItemUnitChangePreviewQuery['pantryItemUnitChangePreview'];

/**
 * A request as the API takes it: the amount in the new tracking unit, and one
 * package's size in the unit it was stated in.
 */
const inputOf = ({
  unitId,
  resolution,
  quantity,
  packageSize,
}: UnitChangeRequest) => {
  const trackingUnit = { id: unitId };
  return {
    trackingUnit,
    ...(resolution && { resolution }),
    ...(quantity !== undefined && {
      quantity: { value: quantity, unit: trackingUnit },
    }),
    ...(packageSize && {
      packageSize: {
        value: packageSize.netWeight,
        unit: { id: packageSize.netWeightUnitId },
      },
    }),
  };
};

/** The preview as the app reads it; null where the device holds neither unit. */
const toUnitChangePreview = (
  answer: PreviewAnswer,
  units: UnitIndex,
): UnitChangePreview | null => {
  const fromUnit = units.get(answer.fromUnit.id);
  const toUnit = units.get(answer.toUnit.id);
  return fromUnit && toUnit
    ? previewOf(answer, { fromUnit, toUnit }, units)
    : null;
};

/** What the stack will read as, its figure under the app's name; null where its unit is not held. */
const shownAfter = (
  { value, unitId, fraction }: NonNullable<PreviewAnswer['displayAmountAfter']>,
  units: UnitIndex,
): UnitChangePreview['displayAmountAfter'] => {
  const unit = units.get(unitId);
  return unit ? { quantity: value, unit, fraction } : null;
};

const previewOf = (
  answer: PreviewAnswer,
  { fromUnit, toUnit }: Pick<UnitChangePreview, 'fromUnit' | 'toUnit'>,
  units: UnitIndex,
): UnitChangePreview => ({
  method: answer.method,
  isExact: answer.isExact,
  willIgnoreQuantity: answer.willIgnoreQuantity,
  fromUnit,
  toUnit,
  quantityBefore: answer.quantityBefore.value,
  quantityAfter: answer.quantityAfter?.value ?? null,
  heldQuantityAfter: answer.heldQuantityAfter?.value ?? null,
  batches: answer.batches.map(({ batchId, quantityBefore, quantityAfter }) => ({
    batchId,
    quantityBefore: quantityBefore.value,
    quantityAfter: quantityAfter.value,
  })),
  minQuantityAfter: answer.minQuantityAfter?.value ?? null,
  restockQuantityAfter: answer.restockQuantityAfter?.value ?? null,
  willDropNetWeight: answer.willDropNetWeight,
  willDropPortions: answer.willDropPortions,
  willDropThresholds: answer.willDropThresholds,
  conflictingPantryItemId: answer.conflictingPantryItemId,
  displayAmountAfter:
    answer.displayAmountAfter && shownAfter(answer.displayAmountAfter, units),
  refusal: answer.refusal && {
    code: answer.refusal.code,
    field: answer.refusal.fieldName,
    needsResolution:
      answer.refusal.code === ErrorCode.UnitChangeNeedsResolution,
  },
});

/** What the stack shows until answered, as `preview` figured the change. */
const shownAsPreviewed = (preview: UnitChangePreview): UnitChangeInputs => ({
  toUnit: { id: preview.toUnit.id },
  quantity: preview.quantityAfter,
  heldQuantity: preview.heldQuantityAfter,
  minQuantity: preview.minQuantityAfter,
  restockQuantity: preview.restockQuantityAfter,
  shown: preview.displayAmountAfter && {
    quantity: preview.displayAmountAfter.quantity,
    unitId: preview.displayAmountAfter.unit.id,
    fraction: preview.displayAmountAfter.fraction,
  },
  batches: preview.batches.flatMap(({ batchId, quantityAfter }) =>
    batchId ? [{ batchId, quantity: quantityAfter }] : [],
  ),
  willDropNetWeight: preview.willDropNetWeight,
  willDropPortions: preview.willDropPortions,
});

export function usePantryUnitChange() {
  const { t } = useTranslation();
  const client = useApolloClient();
  const isApiUnavailable = useIsApiUnavailable();
  const units = useUnitIndex();
  const settle: WriteSettle = {
    fallback: t('unitChange.failed'),
    present: 'none',
  };
  const unitChange = useLocalWrite(changePantryItemUnitWrite, settle);

  /** Makes the change confirmed from `preview` of stack `id`, at the version it read. */
  const change = async (
    id: string,
    request: UnitChangeRequest,
    seen: Seen,
    preview: UnitChangePreview,
  ): Promise<ChangeOutcome> => {
    const lock = openSeen(seen, id);
    const settled = lock
      ? await unitChange.send(
          { input: { id, ...inputOf(request), version: lock.version } },
          shownAsPreviewed(preview),
          { seen: lock },
        )
      : await settleMutation(
          () => Promise.reject(new UnreadVersionError('PantryItem')),
          { document: ChangePantryItemUnitDocument, ...settle },
        );
    if (settled.status !== 'failed') return { status: 'changed' };
    const failure = settled.failure;
    if (isVersionConflictCode(failure?.code)) {
      return { status: 'conflict' };
    }
    return {
      status: 'failed',
      field: failure?.field ?? null,
      message: failure?.body ?? t('unitChange.failed'),
    };
  };

  /** What moving stack `id` as `request` would do, and the stack as it read. */
  const preview = async (
    id: string,
    request: UnitChangeRequest,
  ): Promise<PreviewOutcome> => {
    if (isApiUnavailable) return { status: 'offline' };
    // Under `errorPolicy: 'all'` a failed read resolves with its error.
    const result = await client
      .query({
        query: PantryItemUnitChangePreviewDocument,
        variables: { input: { id, ...inputOf(request) } },
        fetchPolicy: 'no-cache',
      })
      .catch((error: unknown) => ({ data: undefined, error }));
    if (result.error) {
      errorService.reportError(result.error, {
        operation: 'Preview unit change',
      });
      return { status: 'failed' };
    }
    const answer = result.data?.pantryItemUnitChangePreview;
    const shown = answer && toUnitChangePreview(answer, units);
    if (!answer || !shown) return { status: 'failed' };
    return {
      status: 'ready',
      preview: shown,
      seen: see({ id, version: answer.version }),
    };
  };

  return { preview, change };
}
