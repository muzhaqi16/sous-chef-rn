import { useApolloClient } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import { errorService } from '#services/errorService';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { Settled } from '#apollo/utils/settleMutation';
import { storeChoiceTarget, type StoreChoice } from '#domain/stores';
import { UsualStoreSource } from '#graphql/generated/schemaTypes';
import {
  heldStore,
  usualStoreIdOf,
  useStoreOwner,
  type HeldStore,
} from '#entities/store/heldStores';
import type { UsualStoreFields } from '#entities/store/storeRows.generated';
import { useUser } from '#store/useAppStore';
import type {
  AddUsualStoreInputs,
  PinUsualStoreInputs,
  UsualStoreInputs,
} from '#features/catalog/offline/localWrites';
import {
  addUsualStoreWrite,
  removeUsualStoreWrite,
  updateUsualStoreWrite,
} from '#features/catalog/offline/localWrites';

/**
 * A household's usual-store writes (`homeId` null: the caller's only
 * household, else their own), each shown at once on its owner's rows and sent
 * for that owner, local-first, in the order they were made. Each answers the owner's list,
 * which settles the rows. Each resolves false only when the write failed,
 * which settle has reported.
 */
export function useUsualStoreWrites(homeId: string | null) {
  const { t } = useTranslation();
  const client = useApolloClient();
  const user = useUser();
  const owner = useStoreOwner(homeId, user?.id ?? null);

  // A household keeps at most 20 it added or pinned.
  const overTheLimit = {
    VALIDATION_FAILED: {
      title: t('usualStores.limitTitle'),
      body: t('usualStores.limitBody'),
    },
  };
  const fallback = t('usualStores.saveFailed');
  const addStore = useLocalWrite(addUsualStoreWrite, {
    fallback,
    copy: overTheLimit,
  });
  const updateStore = useLocalWrite(updateUsualStoreWrite, {
    fallback,
    copy: overTheLimit,
  });
  const removeStore = useLocalWrite(removeUsualStoreWrite, {
    fallback,
    removal: true,
  });

  const kept = async (sending: Promise<Settled<unknown>>) => {
    const settled = await sending;
    // "Could you save?" compares the list at these stores. It is another
    // feature's query, so it is named rather than imported.
    if (settled.status === 'applied') {
      void client
        .refetchQueries({ include: ['ListSavings'] })
        .catch((error: unknown) => {
          errorService.reportError(error, {
            operation: 'Refresh list savings',
          });
        });
    }
    return settled.status !== 'failed';
  };

  const inputsOf = (choice: StoreChoice): UsualStoreInputs | null =>
    owner ? { owner, id: usualStoreIdOf(owner, choice) } : null;

  /** A picked store's row, its store as the device holds it, until the answer states it. */
  const pickedRow = (
    { owner: held, id }: UsualStoreInputs,
    choice: StoreChoice,
  ): UsualStoreFields => {
    const store: HeldStore | null = choice.store
      ? heldStore(choice.store.id) ?? {
          __typename: 'Store',
          ...choice.store,
          address: null,
          storeNumber: null,
          chain: null,
        }
      : null;
    return {
      id,
      ...held,
      addedVia: UsualStoreSource.Picked,
      pinned: false,
      lastUsedAt: new Date().toISOString(),
      store,
      chain: choice.chain
        ? { __typename: 'StoreChain', ...choice.chain }
        : store?.chain ?? null,
    };
  };

  return {
    add: (choice: StoreChoice) => {
      const inputs = inputsOf(choice);
      if (!inputs) return Promise.resolve(false);
      const adding: AddUsualStoreInputs = {
        ...inputs,
        row: pickedRow(inputs, choice),
      };
      return kept(
        addStore.send(
          {
            input: {
              homeId: inputs.owner.ownerHomeId,
              target: storeChoiceTarget(choice),
            },
          },
          adding,
        ),
      );
    },
    setPinned: (choice: StoreChoice, pinned: boolean) => {
      const inputs = inputsOf(choice);
      if (!inputs) return Promise.resolve(false);
      const pinning: PinUsualStoreInputs = { ...inputs, pinned };
      return kept(
        updateStore.send(
          {
            input: {
              homeId: inputs.owner.ownerHomeId,
              target: storeChoiceTarget(choice),
              pinned,
            },
          },
          pinning,
        ),
      );
    },
    remove: (choice: StoreChoice) => {
      const inputs = inputsOf(choice);
      if (!inputs) return Promise.resolve(false);
      return kept(
        removeStore.send(
          {
            input: {
              homeId: inputs.owner.ownerHomeId,
              target: storeChoiceTarget(choice),
            },
          },
          inputs,
        ),
      );
    },
  };
}
