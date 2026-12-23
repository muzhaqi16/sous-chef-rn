import { useMutation } from '@apollo/client/react';
import { settleMutation } from '#apollo/utils/settleMutation';
import { isTransportFailure } from '#services/errorService';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { useTranslation } from '#i18n';
import type { CreatedStore } from './useCreateStore';
import { CreateStoreFromPlaceDocument } from './useCreateStoreFromPlace.generated';

/**
 * A place made a store; refused, when the place has left the search or the
 * search is down; or unanswered, when no answer arrived and nothing was made.
 */
export type PlaceStore =
  | { status: 'made'; store: CreatedStore }
  | { status: 'refused' }
  | { status: 'unanswered' };

/**
 * Makes a store of a place a search listed. Online only: the server reads the
 * place from the search, so there is nothing to show or queue before it answers.
 */
export function useCreateStoreFromPlace() {
  const { t } = useTranslation('catalog');
  const [create] = useMutation(CreateStoreFromPlaceDocument);

  /**
   * A receipt's chain and store number make it answer that chain's store of
   * the number, completed with the place, rather than a second store.
   */
  const createStoreFromPlace = async (
    placeId: string,
    branch?: { chainId: string; storeNumber: string | null },
  ): Promise<PlaceStore> => {
    const input = branch
      ? {
          placeId,
          chainId: branch.chainId,
          ...(branch.storeNumber ? { storeNumber: branch.storeNumber } : {}),
        }
      : { placeId };
    const settled = await settleMutation(
      () => create({ variables: { input } }),
      {
        document: CreateStoreFromPlaceDocument,
        fallback: t('errors.generic'),
        present: 'none',
      },
    );
    // A refusal in the payload settles with no `error`: only a thrown or
    // resolved one can be a missing answer.
    const { error } = settled;
    if (error !== undefined && isTransportFailure(error)) {
      return { status: 'unanswered' };
    }
    const answered =
      settled.status === 'applied' ? appliedPayload(settled.data)?.store : null;
    return answered
      ? { status: 'made', store: { id: answered.id, name: answered.name } }
      : { status: 'refused' };
  };

  return { createStoreFromPlace };
}
