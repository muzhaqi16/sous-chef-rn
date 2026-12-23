import { usePantryRead } from '#features/pantry/hooks/usePantryRead';
import type { RemovePantryInputs } from '#features/pantry/offline/localWrites';
import {
  useCreatePantry,
  type PantryWriteOutcome,
} from '#features/pantry/hooks/useCreatePantry';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { alertService } from '#services/alertService';
import { useTranslation } from '#i18n';
import { deletePantryWrite } from '#features/pantry/offline/localWrites';
import {
  useMarkPantryAsDefault,
  useSavePantry,
} from '#features/pantry/offline/pantryData';
import type { PantryDetails } from '#entities/pantryItem/domain/pantry';

interface UsePantrySettingsArgs {
  pantryId: string | undefined;
  homeId: string | null | undefined;
}

/** The pantry a settings screen reads, and every write it can make to it. */
export function usePantrySettings({ pantryId, homeId }: UsePantrySettingsArgs) {
  const { t } = useTranslation('pantry');
  // The create is `useCreatePantry`'s — one pantry create, wherever it is made.
  const { createPantry: createPantryWrite } = useCreatePantry();
  const hasValidPantryId = !!pantryId?.trim();

  const { data: pantry, loading: loadingPantry } = usePantryRead(
    hasValidPantryId ? pantryId : null,
  );
  const { savePantry } = useSavePantry();

  // Absolute flag on an existing row, so a replay lands the same state.
  const { setDefault } = useMarkPantryAsDefault();

  const removePantry = useLocalWrite(deletePantryWrite, {
    fallback: t('errors.deletePantryFailed'),
    removal: true,
  });

  /** The one pantry create, with its refusal shown to the user. */
  const createPantry = async (
    fields: Parameters<typeof createPantryWrite>[0],
  ) => {
    const outcome = await createPantryWrite(fields);
    if (outcome.failure) {
      alertService.alert(outcome.failure.title, outcome.failure.body);
    }
    return outcome;
  };

  /**
   * Safe to queue: a delete converges server-side, and an id the server never
   * held leaves the row gone, which is what was asked for.
   */
  const deletePantry = async (id: string): Promise<PantryWriteOutcome> => {
    const inputs: RemovePantryInputs = { homeId };
    const settled = await removePantry.send({ input: { id } }, inputs);
    return settled.status === 'failed'
      ? { status: 'rejected', failure: settled.failure }
      : { status: 'ok' };
  };

  const details: PantryDetails | null = pantry
    ? {
        id: pantry.id,
        homeId: pantry.homeId,
        name: pantry.name,
        isDefault: pantry.isDefault,
        description: pantry.description,
      }
    : null;

  return {
    pantry: details,
    pantryItemCount: pantry?.stats.totalItems ?? 0,
    loadingPantry,
    setDefault,
    createPantry,
    savePantry,
    deletePantry,
  };
}
