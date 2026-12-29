import { toastService } from '#services/toastService';
import { useDataState } from '#hooks/app/useDataState';
import type { StorageLocationChanges } from '#entities/storageLocation/domain/storageLocation';
import { useStorageLocationsRead } from './useStorageLocationsRead';
import type { LocationFieldsInputs } from '#features/catalog/offline/localWrites';
import {
  locationFieldEdits,
  useMarkStorageLocationAsDefault,
  useUpdateStorageLocation,
} from '#features/catalog/offline/storageLocationData';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useCreateStorageLocation } from '#features/catalog/hooks/useCreateStorageLocation';
import { useTranslation } from '#i18n';
import { deleteStorageLocationWrite } from '#features/catalog/offline/localWrites';
import type { EntityKey } from '#apollo/utils/entityKey';
import { nestLocations } from '#features/catalog/domain/nestedLocations';

/**
 * Hook for managing storage locations in a home
 * Follows the same pattern as useShoppingListManagement and usePantryManagement
 */
export function useStorageLocationManagement(homeId: string | undefined) {
  const { t } = useTranslation('catalog');
  const { locations: held, loading, refetch } = useStorageLocationsRead(homeId);

  // The home's one list is what the pantry tabs read too, so they sync at once.
  const { createLocation, creating } = useCreateStorageLocation(homeId);

  // Every write here replays safely: update and set-default write absolute
  // fields on an existing `id`, and a delete converges server-side (`converged:
  // true` once gone, `NotFoundError` only for a row that never existed).

  // Each write below settles its own failure and toasts it — no `onError`.
  const update = useUpdateStorageLocation({
    fallback: t('errors.codes.genericRetry'),
    present: 'toast',
    // Else the stale version stays held and every retry conflicts again.
    onVersionConflict: () => {
      refetch().catch(() => {
        // The screen's own refresh asks again.
      });
    },
  });

  // A delete converges: a row already gone is the outcome asked for.
  const remove = useLocalWrite(deleteStorageLocationWrite, {
    fallback: t('errors.codes.genericRetry'),
    removal: true,
    present: 'toast',
  });

  // SetDefault returns the updated location; Apollo auto-normalizes by id.
  const { markDefault } = useMarkStorageLocationAsDefault({
    fallback: t('errors.codes.genericRetry'),
    present: 'toast',
  });

  const updateLocation = async (
    id: string,
    changes: StorageLocationChanges,
  ) => {
    // The row names its parent as the nested `parentLocation`, which the tree
    // builder and delete guard read, so the flat id alone moves nothing.
    const { parentLocationId, ...directFields } = changes;
    const nextParent =
      parentLocationId === undefined
        ? undefined
        : locations.find(location => location.id === parentLocationId) ?? null;

    // Identity only: the child names its parent, whose own row holds its
    // label, so a rename of the parent reaches every child.
    const fields = {
      ...locationFieldEdits(directFields),
      ...(nextParent !== undefined && {
        parentLocation: nextParent
          ? ({
              __typename: 'StorageLocation',
              id: nextParent.id,
            } satisfies EntityKey)
          : null,
      }),
    };

    const inputs: LocationFieldsInputs = { id, fields };
    const settled = await update.updateLocation(id, changes, inputs);
    // Covers BOTH outcomes that keep the edit: the server confirmed it, or the
    // queue took it. The only consumer reads truthiness.
    return !settled.failure;
  };

  const deleteLocation = async (id: string) => {
    const settled = await remove.send({ input: { id } });
    if (settled.failure) return false;

    toastService.success(t('success.storageLocationDeleted'));
    return true;
  };

  const setDefaultLocation = async (id: string) => {
    const settled = await markDefault(id, { id, fields: { isDefault: true } });
    return !settled.failure;
  };

  const locations = held ?? [];

  // Keyed on ids, so same-name locations under different parents stay distinct.
  const nested = nestLocations(locations);
  // A failed or offline read is never "no locations": the screen would offer
  // to add one the household may already have.
  const state = useDataState({
    loading,
    hasResult: held !== undefined,
    isEmpty: locations.length === 0,
    skipped: !homeId,
  });

  return {
    // Data
    locations,
    nested,
    state,
    creating,
    updating: update.updating,

    // Actions
    createLocation,
    updateLocation,
    deleteLocation,
    setDefaultLocation,
    refetch,
  };
}
