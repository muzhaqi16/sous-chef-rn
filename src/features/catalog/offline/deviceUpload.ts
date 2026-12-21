import {
  leftOut,
  NOTHING_SENT,
  rowNamed,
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
import {
  AddUsualStoreDocument,
  UpdateUsualStoreDocument,
} from '#features/catalog/hooks/useUsualStoreWrites.generated';

/** Storage locations, stores and usual stores, as the person made them. */
export const CATALOG_DEVICE_UPLOADS = {
  storage_location: uploadOf(STORAGE_LOCATION_TABLE, {
    kindKey: 'storage_location',
    leavesOut: {},
    after: ['home'],
    sends: location => ({
      create: sendOf(CreateStorageLocationDocument, {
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
      details: [],
    }),
    needs: location => [
      { table: 'home', id: location.homeId },
      ...rowNamed('storage_location', location.parentLocation?.id),
    ],
    label: location => location.name,
  }),
  store: uploadOf(STORE_TABLE, {
    kindKey: 'store',
    leavesOut: {
      ownerUserId: 'A store the phone made is a home’s',
    },
    after: ['home'],
    sends: store => ({
      create: sendOf(CreateStoreDocument, {
        input: {
          id: store.id,
          name: store.name,
          address: store.address,
          storeNumber: store.storeNumber,
          chainId: store.chain?.id ?? null,
          homeId: store.ownerHomeId,
        },
      }),
      details: [],
    }),
    needs: store => rowNamed('home', store.ownerHomeId),
    label: store => store.name,
  }),
  usual_store: uploadOf(USUAL_STORE_TABLE, {
    kindKey: 'usual_store',
    leavesOut: {
      id: 'The server names it',
      addedVia: 'The server notes how it was added',
      lastUsedAt: 'The server notes each use',
      ownerUserId: 'Its home states whose it is',
    },
    after: ['home', 'store'],
    sends: usual => {
      const target = usual.store
        ? { storeId: usual.store.id }
        : usual.chain && { chainId: usual.chain.id };
      if (!target) return NOTHING_SENT;
      return {
        create: sendOf(AddUsualStoreDocument, {
          input: { homeId: usual.ownerHomeId, target },
        }),
        details: usual.isPinned
          ? [
              sendOf(UpdateUsualStoreDocument, {
                input: { homeId: usual.ownerHomeId, target, isPinned: true },
              }),
            ]
          : [],
      };
    },
    needs: usual => [
      ...rowNamed('home', usual.ownerHomeId),
      ...rowNamed('store', usual.store?.id),
    ],
    label: usual => usual.store?.name ?? '',
  }),
  dismissed_suggestion: leftOut(
    'Hides a suggestion the server made, and none is made without an account',
  ),
} satisfies DeviceUploads;
