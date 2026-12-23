import { useApolloClient } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import { errorService } from '#services/errorService';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { refetchByName } from '#apollo/utils/refetchByName';
import type { Settled } from '#apollo/utils/settleMutation';
import { storeChoiceTarget, type StoreChoice } from '#domain/stores';
import { useStoreOwner } from '#entities/store/storeData';
import type {
  PinUsualStoreInputs,
  UsualStoreInputs,
} from '#features/catalog/offline/localWrites';
import {
  addingUsualStore,
  addUsualStoreWrite,
  removeUsualStoreWrite,
  updateUsualStoreWrite,
  usualStoreInputs,
} from '#features/catalog/offline/localWrites';

/**
 * A household's usual-store writes (`homeId` null: the caller's only
 * household, else their own), each shown at once on its owner's rows and sent
 * for that owner, local-first, in the order they were made. Each answers the owner's list,
 * which settles the rows. Each resolves false only when the write failed,
 * which settle has reported.
 */
export function useUsualStoreWrites(homeId: string | null) {
  const { t } = useTranslation('catalog');
  const client = useApolloClient();
  const owner = useStoreOwner(homeId);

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
      void refetchByName(client, ['ListSavings']).catch((error: unknown) => {
        errorService.reportError(error, {
          operation: 'Refresh list savings',
        });
      });
    }
    return settled.status !== 'failed';
  };

  const inputsOf = (choice: StoreChoice): UsualStoreInputs | null =>
    owner ? usualStoreInputs(owner, choice) : null;

  return {
    add: (choice: StoreChoice) => {
      const inputs = inputsOf(choice);
      if (!inputs) return Promise.resolve(false);
      return kept(
        addStore.send(
          {
            input: {
              homeId: inputs.owner.ownerHomeId,
              target: storeChoiceTarget(choice),
            },
          },
          addingUsualStore(inputs, choice),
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
              isPinned: pinned,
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
