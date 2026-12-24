/**
 * What each catalog write changes in the replica's rows. The server's answer
 * writes its own rows; `commit` adds what it cannot state.
 */
import type { RowFields } from '#apollo/pendingWrites/conflictRead';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import { deleteRow, settleGoneRow } from '#apollo/pendingWrites/rowRemovals';
import type { ConflictRead } from '#apollo/pendingWrites/types';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { isRecord } from '#utils/isRecord';
import {
  capacityRow,
  type LocalStorageLocation,
} from '#entities/storageLocation/storageLocations';
import type { StoreChoice } from '#domain/stores';
import type { NewStore } from '#entities/store/domain/store';
import {
  storeOwnerOf,
  usualStoreIdOf,
  usualStoresOf,
  type HeldStore,
  type StoreOwner,
} from '#entities/store/heldStores';
import {
  STORE_TABLE,
  USUAL_STORE_TABLE,
  usualStoreRows,
  type StoreFields,
  type UsualStoreFields,
} from '#entities/store/storeRows.generated';
import { eq } from 'drizzle-orm';
import { todayKey } from '#utils/dateUtils';
import {
  BatchStatus,
  EntryImageSource,
  ImageKind,
  ItemImageStatus,
  UsualStoreSource,
} from '#graphql/generated/schemaTypes';
import { DeleteHomeItemPhotoDocument } from '#features/catalog/hooks/useEntryPhoto.generated';
import { activePackagesOf } from '#entities/pantryItem/packageRows';
import {
  datesOnceMoved,
  showMovedDates,
} from '#entities/pantryItem/storageMoves';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  pantryItemRows,
  pantryRows,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import {
  SHOPPING_LIST_ITEM_TABLE,
  shoppingListItemRows,
  shoppingListRows,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { StorageLocationForConflictDocument } from './storageLocationConflict.generated';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import {
  STORAGE_LOCATION_DEFAULTS,
  STORAGE_LOCATION_TABLE,
  storageLocationRows,
  type StorageLocationFields,
  type StorageLocationRow,
} from '#entities/home/homeRows.generated';
import { heldStorageLocation } from '#entities/storageLocation/localStorageLocation';
import { takingDefault } from '#replica/oneDefault';
import { columnFieldsOf } from '#replica/rowTables';
import type { RowFieldEdits } from '#replica/entityFieldsMutator';
import type { RowKey, RowMutator, RowRead } from '#replica/rowWrites';
import {
  CreateStorageLocationDocument,
  DeleteStorageLocationDocument,
  MarkStorageLocationAsDefaultDocument,
  UpdateStorageLocationDocument,
} from '#features/catalog/graphql/storageLocation.generated';
import { CreateStoreDocument } from '#features/catalog/hooks/useCreateStore.generated';
import {
  AddUsualStoreDocument,
  RemoveUsualStoreDocument,
  UpdateUsualStoreDocument,
} from '#features/catalog/hooks/useUsualStoreWrites.generated';
import { updateSuggestionDismissalWrite } from '#entities/dismissedSuggestion/dismissalWrites';

export type CreateLocationInputs = {
  location: LocalStorageLocation;
  homeId: string;
};

export type LocationFieldsInputs = {
  id: string;
  /** What the row shows meanwhile, in its own field names. */
  fields: RowFieldEdits<StorageLocationRow>;
  /** The row as the person saw it, for an edit that settles its conflicts. */
  baseline?: RowFields;
  /** The stacks kept there as the write was made, which show its name. */
  stackIds?: string[];
  /** Their packages in use, whose dates a new type can move. */
  packageIds?: string[];
  /** The day it was made, which food out of a freezer is dated from. */
  today?: string;
};

/** The stacks kept in location `id`. */
const stacksIn = (read: RowRead, id: string) =>
  read.select(pantryItemRows, eq(pantryItemRows.storageLocationId, id));

const locationConflict: ConflictRead<LocationFieldsInputs> = {
  typename: 'StorageLocation',
  query: StorageLocationForConflictDocument,
  changed: ({ fields }) => fields,
};

export type CreateStoreInputs = {
  /** A label's row, made by name alone; a located store is no one's and no row. */
  label?: StoreFields;
};

/**
 * A store's create under `id`: a name alone, a label, is its owner's row,
 * owned as the API owns it; a located store is shared, and no one's row.
 */
export const creatingStore = (
  id: string,
  store: NewStore,
  userId: string | null,
): CreateStoreInputs => {
  if (store.address || store.storeNumber) return {};
  const owner = storeOwnerOf(heldReplica(), store.homeId ?? null, userId);
  return owner
    ? {
        label: {
          id,
          name: store.name,
          address: null,
          storeNumber: null,
          chain: null,
          ...owner,
        },
      }
    : {};
};

/**
 * A typed store: a label shows at once under its minted id. Its answer lands
 * it, or names the store on file it merged into, and the minted row goes.
 */
const createStoreRows: RowMutator<CreateStoreInputs> = {
  apply: (edit, { inputs: { label } }) => {
    if (label && !edit.read(STORE_TABLE, label.id)) {
      edit.put(STORE_TABLE, label);
    }
  },
};

export type UsualStoreInputs = {
  /** Whose list it is, as the API reads the write's `homeId`. */
  owner: StoreOwner;
  /** The usual store's id, which its owner and target make. */
  id: string;
};

/** A usual-store write's subject: `owner`'s usual store of `choice`. */
export const usualStoreInputs = (
  owner: StoreOwner,
  choice: StoreChoice,
): UsualStoreInputs => ({ owner, id: usualStoreIdOf(owner, choice) });

export type AddUsualStoreInputs = UsualStoreInputs & {
  /** The row it adds, where the owner holds none for its target. */
  row: UsualStoreFields;
};

export type PinUsualStoreInputs = UsualStoreInputs & { pinned: boolean };

/**
 * A picked store's add: its row shows at once, naming its store as picked,
 * until the answer states it.
 */
export const addingUsualStore = (
  inputs: UsualStoreInputs,
  choice: StoreChoice,
): AddUsualStoreInputs => {
  const store: HeldStore | null = choice.store
    ? {
        __typename: 'Store',
        ...choice.store,
        address: null,
        storeNumber: null,
        chain: null,
      }
    : null;
  return {
    ...inputs,
    row: {
      id: inputs.id,
      ...inputs.owner,
      addedVia: UsualStoreSource.Picked,
      isPinned: false,
      lastUsedAt: new Date().toISOString(),
      store,
      chain: choice.chain
        ? { __typename: 'StoreChain', ...choice.chain }
        : null,
    },
  };
};

/** An owner's list holds at most this many; a full answer may leave some out. */
const MAX_USUAL_STORES = 20;

/**
 * The ids an answer's list names; null where it states none, or where it is
 * another owner's list, as one the server read for a household the device
 * did not know the person had.
 */
const answeredIds = (
  data: unknown,
  owner: StoreOwner,
): ReadonlySet<string> | null => {
  const payload: unknown = appliedPayload(data);
  const list = isRecord(payload) ? payload.usualStores : undefined;
  if (!Array.isArray(list)) return null;
  const ids = list.flatMap((entry: unknown) =>
    isRecord(entry) && typeof entry.id === 'string' ? [entry.id] : [],
  );
  const prefix = owner.ownerHomeId
    ? `${owner.ownerHomeId}:`
    : `user:${owner.ownerUserId ?? ''}:`;
  return ids.every(id => id.startsWith(prefix)) ? new Set(ids) : null;
};

/**
 * Each write answers the owner's list, so they reach it in order, and a list
 * short of the cap is the whole of it: the owner's rows it leaves out are gone.
 */
const ownersList = {
  orderedBy: ({ inputs: { owner } }: { inputs: UsualStoreInputs }) =>
    `usualStores:${owner.ownerHomeId ?? owner.ownerUserId ?? ''}`,
  leftOut: (
    read: RowRead,
    { inputs: { owner } }: { inputs: UsualStoreInputs },
    data: unknown,
  ): RowKey[] => {
    const kept = answeredIds(data, owner);
    if (!kept || kept.size >= MAX_USUAL_STORES) return [];
    return read
      .select(usualStoreRows, usualStoresOf(owner))
      .flatMap(({ id }) =>
        kept.has(id) ? [] : [{ table: USUAL_STORE_TABLE.name, id }],
      );
  },
};

const addUsualStoreRows: RowMutator<AddUsualStoreInputs> = {
  leftOut: ownersList.leftOut,
  apply: (edit, { inputs: { row } }) => {
    if (!edit.read(USUAL_STORE_TABLE, row.id)) {
      edit.put(USUAL_STORE_TABLE, row);
    }
  },
};

const pinUsualStoreRows: RowMutator<PinUsualStoreInputs> = {
  leftOut: ownersList.leftOut,
  apply: (edit, { inputs: { id, pinned } }) => {
    edit.patch(USUAL_STORE_TABLE, id, { isPinned: pinned });
  },
};

const removeUsualStoreRows: RowMutator<UsualStoreInputs> = {
  leftOut: ownersList.leftOut,
  apply: (edit, { inputs: { id } }) => {
    edit.remove(USUAL_STORE_TABLE, id);
  },
};

export const createStoreWrite = defineRowWrite(CreateStoreDocument, {
  rows: createStoreRows,
});
export const addUsualStoreWrite = defineRowWrite(AddUsualStoreDocument, {
  orderedBy: ownersList.orderedBy,
  rows: addUsualStoreRows,
});
export const updateUsualStoreWrite = defineRowWrite(UpdateUsualStoreDocument, {
  orderedBy: ownersList.orderedBy,
  rows: pinUsualStoreRows,
});
export const removeUsualStoreWrite = defineRowWrite(RemoveUsualStoreDocument, {
  orderedBy: ownersList.orderedBy,
  rows: removeUsualStoreRows,
});

/** The store writes, for the kernel's list. */
export const STORE_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createStoreWrite,
  addUsualStoreWrite,
  updateUsualStoreWrite,
  removeUsualStoreWrite,
];

// What the storage location writes change in the replica's rows, while it is
// open. A location is its home's row.

/** A location a create makes, whole, taken as it is made. */
type CompletedLocation = { locationRow?: StorageLocationFields };

/**
 * A new location, complete until the server answers: what the create knows,
 * else the table's default, in its home.
 */
function completeLocation({
  location,
  homeId,
}: Partial<CreateLocationInputs>): CompletedLocation {
  if (!location || !homeId) return {};
  const { fields, records } = STORAGE_LOCATION_DEFAULTS;
  return {
    locationRow: {
      ...fields,
      id: location.id,
      homeId,
      name: location.name,
      type: location.type,
      color: location.color ?? null,
      storageState: location.storageState ?? null,
      description: location.description ?? null,
      isClimateControlled: location.isClimateControlled ?? false,
      capacity: capacityRow(location.capacity),
      sortOrder: location.sortOrder ?? 0,
      isDefault: location.isDefault ?? false,
      parentLocation: location.parentLocationId
        ? { ...records.parentLocation, id: location.parentLocationId }
        : null,
    },
  };
}

const createLocationRows: RowMutator<CreateLocationInputs & CompletedLocation> =
  {
    captures: ['locationRow'],
    capture: (_read, _variables, { given }) => completeLocation(given),
    apply: (edit, { inputs: { locationRow } }) => {
      if (locationRow && !edit.read(STORAGE_LOCATION_TABLE, locationRow.id)) {
        edit.put(STORAGE_LOCATION_TABLE, locationRow);
      }
    },
  };

/** The other locations of `homeId` that hold its default. */
const otherDefaults = (read: RowRead, homeId: string, id: string) =>
  read
    .select(storageLocationRows, eq(storageLocationRows.homeId, homeId))
    .filter(location => location.isDefault && location.id !== id);

/** Whether a stack's copy of its location shows it as it is. */
const showsAsIs = (
  copy: PantryItemFields['storageLocation'],
  location: PantryItemFields['storageLocation'],
): boolean => copy?.name === location?.name && copy?.type === location?.type;

const editedLocationRows: RowMutator<LocationFieldsInputs> = {
  captures: ['stackIds'],
  capture: (read, variables) => {
    const id = inputIdOf(variables);
    const row = id ? read.read(STORAGE_LOCATION_TABLE, id) : null;
    if (!row) return {};
    const stackIds = stacksIn(read, row.id).map(stack => stack.id);
    return {
      // What the person saw: a stale edit is compared with it (`conflictOutcome`).
      baseline: { ...row },
      stackIds,
      packageIds: stackIds.flatMap(stackId =>
        activePackagesOf(read, stackId).map(batch => batch.id),
      ),
      today: todayKey(),
    };
  },
  apply: (edit, { inputs: { id, fields, today } }) => {
    edit.patch(
      STORAGE_LOCATION_TABLE,
      id,
      columnFieldsOf(STORAGE_LOCATION_TABLE, fields),
    );
    const storageLocation = heldStorageLocation(edit, id);
    for (const stack of stacksIn(edit, id)) {
      if (showsAsIs(stack.storageLocation, storageLocation)) continue;
      edit.patch(PANTRY_ITEM_TABLE, stack.id, { storageLocation });
      const moved = datesOnceMoved(
        stack,
        { ...stack, storageLocation },
        activePackagesOf(edit, stack.id),
        today,
      );
      if (moved) showMovedDates(edit, stack.id, moved);
    }
  },
  // Its answer states the location, not the stacks that show its name, nor the
  // dates they take as it becomes a freezer or stops being one.
  commit: (read, { inputs: { id, stackIds = [], packageIds = [], today } }) => {
    const storageLocation = heldStorageLocation(read, id);
    const packages = packageIds.flatMap(
      packageId => read.read(PANTRY_ITEM_BATCH_TABLE, packageId) ?? [],
    );
    return stackIds.flatMap(stackId => {
      const stack = read.read(PANTRY_ITEM_TABLE, stackId);
      const copy = stack?.storageLocation;
      if (!stack || copy?.id !== id || showsAsIs(copy, storageLocation)) {
        return [];
      }
      const moved = datesOnceMoved(
        stack,
        { ...stack, storageLocation },
        packages.filter(
          batch =>
            batch.pantryItemId === stackId &&
            batch.status === BatchStatus.Active,
        ),
        today,
      );
      return [
        {
          table: PANTRY_ITEM_TABLE.name,
          row: { id: stackId, storageLocation, ...moved?.stack },
        },
        ...(moved?.packages ?? []).map(({ id: packageId, dates }) => ({
          table: PANTRY_ITEM_BATCH_TABLE.name,
          row: { id: packageId, ...dates },
        })),
      ];
    });
  },
};

const updateLocationRows = takingDefault(
  STORAGE_LOCATION_TABLE,
  (read, { id, fields }) => {
    const location =
      id && fields?.isDefault === true
        ? read.read(STORAGE_LOCATION_TABLE, id)
        : null;
    return location ? otherDefaults(read, location.homeId, location.id) : [];
  },
  editedLocationRows,
);

/** An edit sends the version it read, so a stale one settles from the row. */
export const updateStorageLocationWrite = defineRowWrite(
  UpdateStorageLocationDocument,
  { conflict: locationConflict, rows: updateLocationRows },
);
export const createStorageLocationWrite = defineRowWrite(
  CreateStorageLocationDocument,
  {
    rows: takingDefault(
      STORAGE_LOCATION_TABLE,
      (read, { location, homeId }) =>
        location?.isDefault && homeId
          ? otherDefaults(read, homeId, location.id)
          : [],
      createLocationRows,
    ),
  },
);
/** A set, so a stale one is sent again at the newer version. */
export const markStorageLocationAsDefaultWrite = defineRowWrite(
  MarkStorageLocationAsDefaultDocument,
  { conflict: locationConflict, rows: updateLocationRows },
);
export const deleteStorageLocationWrite = defineRowWrite(
  DeleteStorageLocationDocument,
  {
    rows: deleteRow(STORAGE_LOCATION_TABLE),
    gone: settleGoneRow(STORAGE_LOCATION_TABLE),
  },
);

/** The storage location writes, for the kernel's list. */
export const LOCATION_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createStorageLocationWrite,
  updateStorageLocationWrite,
  markStorageLocationAsDefaultWrite,
  deleteStorageLocationWrite,
];

type EntryImage = PantryItemFields['image'];

/**
 * What an entry shows once its household's photo is cleared, as far as the
 * device can tell: the item's primary approved photo at thumbnail size, or
 * none. The answer states the server's.
 */
const catalogImageOf = (item: {
  readonly photos: readonly {
    readonly id: string;
    readonly isPrimary: boolean;
    readonly status: ItemImageStatus;
    readonly url: string;
    readonly variants: readonly {
      readonly kind: ImageKind | null;
      readonly url: string;
    }[];
  }[];
}): EntryImage => {
  const approved = item.photos.filter(
    photo => photo.status === ItemImageStatus.Approved,
  );
  const photo = approved.find(({ isPrimary }) => isPrimary) ?? approved[0];
  if (!photo) return null;
  const thumbnail = photo.variants.find(
    ({ kind }) => kind === ImageKind.Thumbnail,
  );
  return {
    __typename: 'EntryImage',
    source: EntryImageSource.Catalog,
    url: thumbnail?.url ?? photo.url,
    catalogImageId: photo.id,
  };
};

// The household's stacks and lines of the item that show its photo.
const clearHomeItemPhotoRows: RowMutator = {
  apply: (edit, { variables }) => {
    const input: unknown = variables.input;
    if (!isRecord(input)) return;
    const { homeId, itemId } = input;
    if (typeof homeId !== 'string' || typeof itemId !== 'string') return;
    const household = EntryImageSource.Household;
    for (const pantry of edit.select(
      pantryRows,
      eq(pantryRows.homeId, homeId),
    )) {
      for (const stack of edit.select(
        pantryItemRows,
        eq(pantryItemRows.pantryId, pantry.id),
      )) {
        if (stack.itemId === itemId && stack.image?.source === household) {
          edit.patch(PANTRY_ITEM_TABLE, stack.id, {
            image: catalogImageOf(stack.item),
          });
        }
      }
    }
    for (const list of edit.select(
      shoppingListRows,
      eq(shoppingListRows.homeId, homeId),
    )) {
      for (const line of edit.select(
        shoppingListItemRows,
        eq(shoppingListItemRows.listId, list.id),
      )) {
        if (line.item?.id === itemId && line.image?.source === household) {
          edit.patch(SHOPPING_LIST_ITEM_TABLE, line.id, {
            image: catalogImageOf(line.item),
          });
        }
      }
    }
  },
};

export const deleteHomeItemPhotoWrite = defineRowWrite(
  DeleteHomeItemPhotoDocument,
  { rows: clearHomeItemPhotoRows },
);

/** The household photo's removal, for the kernel's list. */
export const ENTRY_PHOTO_ROW_WRITES: readonly RegisteredRowWrite[] = [
  deleteHomeItemPhotoWrite,
];

/** The suggestion dismissal, for the kernel's list. */
export const DISMISSAL_ROW_WRITES: readonly RegisteredRowWrite[] = [
  updateSuggestionDismissalWrite,
];
