import type { CreateLocationInputs } from '#features/catalog/offline/localWrites';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { NewStorageLocation } from '#entities/storageLocation/domain/storageLocation';
import { newLocationOf } from '#features/catalog/offline/storageLocationData';
import { alertService } from '#services/alertService';
import { useTranslation } from '#i18n';
import { createStorageLocationWrite } from '#features/catalog/offline/localWrites';

/**
 * Creates a storage location local-first under a client-minted id, held as its
 * home's row until the server answers, so a queued create replays under the
 * same primary key.
 */
export function useCreateStorageLocation(homeId: string | undefined) {
  const { t } = useTranslation('catalog');

  const create = useLocalWrite(createStorageLocationWrite, {
    fallback: t('errors.createStorageLocationFailed'),
  });

  const createLocation = async (input: NewStorageLocation) => {
    if (!homeId) {
      alertService.alert(t('labels.error'), t('errors.parentContextRequired'));
      return false;
    }

    const location = newLocationOf(input);
    const inputs: CreateLocationInputs = { location, homeId };
    const settled = await create.send(
      { input: { ...location, homeId } },
      inputs,
    );
    return settled.status !== 'failed';
  };

  return { createLocation, creating: create.sending };
}
