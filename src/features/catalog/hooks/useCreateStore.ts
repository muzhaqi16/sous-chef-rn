import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { generateEntityId } from '#utils/generateEntityId';
import { useTranslation } from '#i18n';
import type { NewStore } from '#entities/store/domain/store';
import { useUser } from '#store/useAppStore';
import {
  createStoreWrite,
  creatingStore,
} from '#features/catalog/offline/localWrites';

/** The store a create names: the one on file when it merged, else the new one. */
export interface CreatedStore {
  id: string;
  name: string;
}

/**
 * Adds a store local-first: its id is minted, and a name alone, a label, shows
 * as its owner's row until the server answers, so a pick names it at once and
 * a queued create replays under it. A shop on file merges; the minted id still
 * works wherever a store id goes.
 */
export function useCreateStore() {
  const { t } = useTranslation('catalog');
  const user = useUser();
  const create = useLocalWrite(createStoreWrite, {
    fallback: t('errors.generic'),
  });

  const createStore = async (store: NewStore): Promise<CreatedStore | null> => {
    const id = generateEntityId();
    const settled = await create.send(
      { input: { ...store, id } },
      creatingStore(id, store, user?.id ?? null),
    );
    if (settled.status === 'failed') return null;
    // Answered: the store on file, merged or new; queued: the minted id.
    const answered = appliedPayload(settled.data)?.store;
    return answered
      ? { id: answered.id, name: answered.name }
      : { id, name: store.name };
  };

  return { createStore };
}
