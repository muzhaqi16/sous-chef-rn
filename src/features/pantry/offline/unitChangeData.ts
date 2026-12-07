/**
 * Moves a stack onto another tracking unit: preview what the change would do,
 * then make it at the version the preview read, as the person confirmed its
 * figures. Online only — there is nothing to queue.
 */
import { useApolloClient, useMutation } from '@apollo/client/react';
import { settleMutation } from '#apollo/utils/settleMutation';
import type {
  ChangeOutcome,
  PreviewOutcome,
  PreviewUnit,
  UnitChangePreview,
  UnitChangeRequest,
} from '#features/pantry/domain/unitChange';
import {
  ChangePantryItemUnitDocument,
  PreviewPantryItemUnitChangeDocument,
  type PreviewPantryItemUnitChangeQuery,
} from '#features/pantry/hooks/usePantryUnitChange.generated';
import {
  ErrorCode,
  type ChangePantryItemUnitInput,
} from '#graphql/generated/schemaTypes';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useTranslation } from '#i18n';
import { errorService } from '#services/errorService';
import { isVersionConflictCode } from '#utils/errors/versionConflict';

type PreviewAnswer =
  PreviewPantryItemUnitChangeQuery['previewPantryItemUnitChange'];

const toPreviewUnit = ({
  id,
  symbol,
  displayAsFraction,
  localizedSymbolForms: { one, other },
}: PreviewAnswer['toUnit']): PreviewUnit => ({
  id,
  symbol,
  displayAsFraction,
  localizedSymbolForms: { one, other },
});

const toUnitChangePreview = (answer: PreviewAnswer): UnitChangePreview => ({
  method: answer.method,
  exact: answer.exact,
  quantityIgnored: answer.quantityIgnored,
  fromUnit: toPreviewUnit(answer.fromUnit),
  toUnit: toPreviewUnit(answer.toUnit),
  quantityBefore: answer.quantityBefore,
  quantityAfter: answer.quantityAfter,
  batches: answer.batches.map(({ quantityBefore, quantityAfter }) => ({
    quantityBefore,
    quantityAfter,
  })),
  minQuantityAfter: answer.minQuantityAfter,
  dropsNetWeight: answer.dropsNetWeight,
  dropsPortions: answer.dropsPortions,
  dropsThresholds: answer.dropsThresholds,
  conflictingPantryItemId: answer.conflictingPantryItemId,
  displayAmountAfter: answer.displayAmountAfter && {
    quantity: answer.displayAmountAfter.quantity,
    localizedSymbol: answer.displayAmountAfter.localizedSymbol,
    fraction: answer.displayAmountAfter.fraction,
  },
  refusal: answer.refusal && {
    code: answer.refusal.code,
    field: answer.refusal.field,
    needsResolution:
      answer.refusal.code === ErrorCode.UnitChangeNeedsResolution,
  },
});

export function usePantryUnitChange() {
  const { t } = useTranslation();
  const client = useApolloClient();
  const isApiUnavailable = useIsApiUnavailable();
  const [changeMutation] = useMutation(ChangePantryItemUnitDocument);

  const change = async (
    input: ChangePantryItemUnitInput,
  ): Promise<ChangeOutcome> => {
    const settled = await settleMutation(
      () => changeMutation({ variables: { input } }),
      {
        document: ChangePantryItemUnitDocument,
        fallback: t('unitChange.failed'),
        present: 'none',
      },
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

  /** What moving stack `id` as `request` says would do, and how to make it. */
  const preview = async (
    id: string,
    request: UnitChangeRequest,
  ): Promise<PreviewOutcome> => {
    if (isApiUnavailable) return { status: 'offline' };
    // Under `errorPolicy: 'all'` a failed read resolves with its error.
    const result = await client
      .query({
        query: PreviewPantryItemUnitChangeDocument,
        variables: { input: { id, ...request } },
        fetchPolicy: 'no-cache',
      })
      .catch((error: unknown) => ({ data: undefined, error }));
    if (result.error) {
      errorService.reportError(result.error, {
        operation: 'Preview unit change',
      });
      return { status: 'failed' };
    }
    const answer = result.data?.previewPantryItemUnitChange;
    if (!answer) return { status: 'failed' };
    return {
      status: 'ready',
      preview: toUnitChangePreview(answer),
      change: confirmed =>
        change({ id, ...confirmed, version: answer.version }),
    };
  };

  return { preview };
}
