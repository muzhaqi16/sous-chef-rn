import {
  leftOut,
  sendOf,
  uploadOf,
  type DeviceUploads,
} from '#apollo/deviceUpload/deviceUploads';
import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import {
  STORE_TABLE,
  USUAL_STORE_TABLE,
} from '#entities/store/storeRows.generated';
import { CreateStorageLocationDocument } from '#features/catalog/graphql/storageLocation.generated';
import { CreateStoreDocument } from '#features/catalog/hooks/useCreateStore.generated';
import { AddUsualStoreDocument } from '#features/catalog/hooks/useUsualStoreWrites.generated';

/** Storage locations, stores and usual stores, as the person made them. */
export const CATALOG_DEVICE_UPLOADS = {
  storage_location: uploadOf(STORAGE_LOCATION_TABLE, {
    after: ['home'],
    sends: location => [
      sendOf(CreateStorageLocationDocument, {
        input: {
          id: location.id,
          homeId: location.homeId,
          name: location.name,
          type: location.type,
          color: location.color,
          description: location.description,
          isClimateControlled: location.isClimateControlled,
          isDefault: location.isDefault,
          sortOrder: location.sortOrder,
          storageState: location.storageState,
          parentLocationId: location.parentLocation?.id ?? null,
          capacity: location.capacity && {
            value: location.capacity.value,
            unitText: location.capacity.unitText,
          },
        },
      }),
    ],
    needs: location => [
      { table: 'home', id: location.homeId },
      ...(location.parentLocation
        ? [{ table: 'storage_location', id: location.parentLocation.id }]
        : []),
    ],
    label: location => location.name,
  }),
  store: uploadOf(STORE_TABLE, {
    after: ['home'],
    sends: store => [
      sendOf(CreateStoreDocument, {
        input: {
          id: store.id,
          name: store.name,
          address: store.address,
          storeNumber: store.storeNumber,
          chainId: store.chain?.id ?? null,
          homeId: store.ownerHomeId,
        },
      }),
    ],
    needs: store =>
      store.ownerHomeId ? [{ table: 'home', id: store.ownerHomeId }] : [],
    label: store => store.name,
  }),
  usual_store: uploadOf(USUAL_STORE_TABLE, {
    after: ['home', 'store'],
    sends: usual => {
      const target = usual.store
        ? { storeId: usual.store.id }
        : usual.chain && { chainId: usual.chain.id };
      return target
        ? [
            sendOf(AddUsualStoreDocument, {
              input: { homeId: usual.ownerHomeId, target },
            }),
          ]
        : [];
    },
    needs: usual => [
      ...(usual.ownerHomeId ? [{ table: 'home', id: usual.ownerHomeId }] : []),
      ...(usual.store ? [{ table: 'store', id: usual.store.id }] : []),
    ],
    label: usual => usual.store?.name ?? '',
  }),
  dismissed_suggestion: leftOut(
    'Hides a suggestion the server made, and none is made without an account',
  ),
} satisfies DeviceUploads;
