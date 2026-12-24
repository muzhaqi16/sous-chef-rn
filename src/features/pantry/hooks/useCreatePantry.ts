import type { NewPantry } from '#entities/pantryItem/domain/pantry';
import type { CreatePantryInputs } from '#features/pantry/offline/localWrites';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { SettledFailure } from '#apollo/utils/settleMutation';
import { generateEntityId } from '#utils/generateEntityId';
import { useTranslation } from '#i18n';
import { todayKey } from '#utils/dateUtils';
import { createPantryWrite } from '#features/pantry/offline/localWrites';

/** A write's verdict. A refusal carries the localized copy the caller shows. */
export interface PantryWriteOutcome {
  status: 'ok' | 'rejected';
  failure?: SettledFailure;
}

/** A create also hands back the id it minted — the row's id, queued or not. */
export interface CreatePantryOutcome extends PantryWriteOutcome {
  id: string;
}

/**
 * The one pantry create. Local-first: the pantry shows complete under a
 * client-minted id, so a home created offline has a pantry every later write
 * can name as its parent. Public because onboarding and the
 * settings screen both create one before any pantry screen mounts. Presents
 * nothing: each caller decides whether a refusal is worth a message.
 */
export function useCreatePantry() {
  const { t } = useTranslation('pantry');
  const createPantry = useLocalWrite(createPantryWrite, {
    fallback: t('errors.createPantryFailed'),
    present: 'none',
  });

  const create = async ({
    tags,
    ...fields
  }: NewPantry): Promise<CreatePantryOutcome> => {
    const id = generateEntityId();
    const input = { ...fields, ...(tags ? { tags: [...tags] } : {}), id };
    const inputs: CreatePantryInputs = { pantry: input, today: todayKey() };

    const settled = await createPantry.send({ input }, inputs);
    if (settled.status === 'failed') {
      return { status: 'rejected', failure: settled.failure, id };
    }
    return { status: 'ok', id };
  };

  return { createPantry: create, creating: createPantry.sending };
}

/** The mutate function `useCreatePantry` returns, for callers that pass it on. */
export type CreatePantryFn = ReturnType<typeof useCreatePantry>['createPantry'];
