import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { generateEntityId } from '#utils/generateEntityId';
import { useTranslation } from '#i18n';
import type { CreateStoreInput } from '#graphql/generated/schemaTypes';
import { useUser } from '#store/useAppStore';
import { storeOwnerOf } from '#entities/store/heldStores';
import type { StoreFields } from '#entities/store/storeRows.generated';
import { heldReplica } from '#replica/heldReplica';
import type { CreateStoreInputs } from '#features/catalog/offline/localWrites';
import { createStoreWrite } from '#features/catalog/offline/localWrites';

/** A store to add; the hook mints its id. */
export type NewStore = Omit<CreateStoreInput, 'id'>;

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
  const { t } = useTranslation();
  const user = useUser();
  const create = useLocalWrite(createStoreWrite, {
    fallback: t('errors.generic'),
  });

  /** A name alone is a label, owned as the API owns it; a located store is shared. */
  const labelOf = (id: string, store: NewStore): StoreFields | undefined => {
    if (store.address || store.storeNumber) return undefined;
    const owner = storeOwnerOf(
      heldReplica(),
      store.homeId ?? null,
      user?.id ?? null,
    );
    return owner
      ? {
          id,
          name: store.name,
          address: null,
          storeNumber: null,
          chain: null,
          ...owner,
        }
      : undefined;
  };

  const createStore = async (store: NewStore): Promise<CreatedStore | null> => {
    const id = generateEntityId();
    const inputs: CreateStoreInputs = { label: labelOf(id, store) };
    const settled = await create.send({ input: { ...store, id } }, inputs);
    if (settled.status === 'failed') return null;
    // Answered: the store on file, merged or new; queued: the minted id.
    const answered = appliedPayload(settled.data)?.store;
    return answered
      ? { id: answered.id, name: answered.name }
      : { id, name: store.name };
  };

  return { createStore };
}
