/**
 * What each catalog write changes on the device, as a pending layer. The
 * server's answer writes its own rows; `commit` adds what it cannot state.
 */
import type { ApolloCache, OperationVariables } from '@apollo/client';
import {
  rowBaseline,
  type RowFields,
} from '#apollo/pendingWrites/conflictRead';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import type { ConflictRead, LocalWrite } from '#apollo/pendingWrites/types';
import { writeEntityFields } from '#apollo/utils/localFirstFields';
import { isHeld } from '#apollo/utils/writeLocalEntity';
import { UsualStoreSource } from '#graphql/generated/schemaTypes';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { isRecord } from '#utils/isRecord';
import { storeChoiceKey, type StoreChoice } from '#domain/stores';
import {
  writeLocalStore,
  type LocalStore,
} from '#features/catalog/cache/localStore';
import {
  listStorageLocation,
  unlistStorageLocation,
  writeLocalStorageLocation,
  type LocalStorageLocation,
} from '#entities/storageLocation/storageLocations';
import {
  isUsualStoreList,
  keepUsualStores,
  localUsualStore,
  replaceUsualStore,
  writeUsualStores,
} from '#entities/store/usualStores';
import {
  hideSuggestion,
  putSuggestionsBack,
  type HeldSuggestion,
  type SuggestionParent,
} from '#features/catalog/cache/suggestions';
import {
  StorageLocationConflict_StorageLocationFragmentDoc,
  StorageLocationForConflictDocument,
} from './storageLocationConflict.generated';
import { bindLocalWrite } from '#apollo/pendingWrites/bindLocalWrite';
import type { ReferenceReader } from '#apollo/pendingWrites/localEffects';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  STORAGE_LOCATION_TABLE,
  type StorageLocationFields,
} from '#entities/home/homeRows.generated';
import { StorageLocations_RowFragmentDoc } from '#entities/storageLocation/storageLocations.generated';
import {
  NEUTRAL_LOCAL_STORAGE_LOCATION,
  NEUTRAL_LOCAL_STORAGE_LOCATION_BY_TYPE,
} from '#entities/storageLocation/storageLocationRowNeutral.generated';
import { columnFieldsOf } from '#replica/rowTables';
import type { RowMutator, RowMutatorTable } from '#replica/rowWrites';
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
import { UpdateSuggestionDismissalDocument } from '#operations/item/item.generated';

const locationRef = (id: string) => ({ __typename: 'StorageLocation', id });

export type CreateLocationInputs = {
  location: LocalStorageLocation;
  homeId: string;
};

export const createLocation: LocalWrite<CreateLocationInputs> = {
  apply(cache, { inputs: { location, homeId } }) {
    if (!isHeld(cache, locationRef(location.id))) {
      writeLocalStorageLocation(cache, location);
    }
    listStorageLocation(cache, location.id, homeId);
  },
  commit(cache, { inputs: { location, homeId } }, data) {
    const payload: unknown = appliedPayload(data);
    const created = isRecord(payload) ? payload.storageLocation : undefined;
    const answered = isRecord(created) ? created.homeId : undefined;
    listStorageLocation(
      cache,
      location.id,
      typeof answered === 'string' ? answered : homeId,
    );
  },
};

export type LocationFieldsInputs = {
  id: string;
  /** What the row shows meanwhile, in its own field names. */
  fields: Readonly<Record<string, unknown>>;
  /** The default the server moves off, which its answer does not state. */
  displacedId?: string;
  /** The row as the person saw it, for an edit that settles its conflicts. */
  baseline?: RowFields;
};

function clearDefault(cache: ApolloCache, displacedId: string | undefined) {
  if (displacedId) {
    writeEntityFields(cache, locationRef(displacedId), { isDefault: false });
  }
}

export const locationFields: LocalWrite<LocationFieldsInputs> = {
  apply(cache, { inputs: { id, fields, displacedId } }) {
    if (isHeld(cache, locationRef(id))) {
      writeEntityFields(cache, locationRef(id), fields);
    }
    clearDefault(cache, displacedId);
  },
  commit(cache, { inputs: { displacedId } }) {
    clearDefault(cache, displacedId);
  },
};

const locationConflict: ConflictRead<LocationFieldsInputs> = {
  typename: 'StorageLocation',
  query: StorageLocationForConflictDocument,
  fragment: StorageLocationConflict_StorageLocationFragmentDoc,
  changed: ({ fields }) => fields,
};

/** An edit sends the version it read, so a stale one settles from the row. */
export const updateLocation: LocalWrite<LocationFieldsInputs> = {
  ...locationFields,
  conflict: locationConflict,
  capture: (cache, variables) => ({
    baseline: rowBaseline(cache, locationConflict, variables),
  }),
};

export type RemoveLocationInputs = { homeId?: string };

export const removeLocation: LocalWrite<RemoveLocationInputs> = {
  apply(cache, { variables, inputs: { homeId } }) {
    const id = inputIdOf(variables);
    if (id) unlistStorageLocation(cache, id, homeId, { evictItem: false });
  },
  commit(cache, { variables, inputs: { homeId } }) {
    const id = inputIdOf(variables);
    if (id) unlistStorageLocation(cache, id, homeId, { evictItem: true });
  },
};

export type CreateStoreInputs = { store: LocalStore };

export const createStore: LocalWrite<CreateStoreInputs> = {
  apply(cache, { inputs: { store } }) {
    if (!isHeld(cache, { __typename: 'Store', id: store.id })) {
      writeLocalStore(cache, store);
    }
  },
};

export type UsualStoreInputs = {
  homeId: string | null;
  choice: StoreChoice;
  now: string;
};

/** Each write answers the household's whole list, so they reach it in order. */
const usualStoresOf = {
  orderedBy: ({ inputs: { homeId } }: { inputs: UsualStoreInputs }) =>
    `usualStores:${homeId ?? 'own'}`,
};

function writeAnsweredList(
  cache: ApolloCache,
  homeId: string | null,
  data: unknown,
): void {
  const payload: unknown = appliedPayload(data);
  const answered = isRecord(payload) ? payload.usualStores : undefined;
  if (isUsualStoreList(answered)) writeUsualStores(cache, homeId, answered);
}

export const addUsualStore: LocalWrite<UsualStoreInputs> = {
  ...usualStoresOf,
  apply(cache, { inputs: { homeId, choice, now } }) {
    replaceUsualStore(
      cache,
      homeId,
      storeChoiceKey(choice),
      held =>
        held ?? localUsualStore(cache, choice, UsualStoreSource.Picked, now),
    );
  },
  commit(cache, { inputs: { homeId } }, data) {
    writeAnsweredList(cache, homeId, data);
  },
};

export type PinUsualStoreInputs = UsualStoreInputs & { pinned: boolean };

export const pinUsualStore: LocalWrite<PinUsualStoreInputs> = {
  ...usualStoresOf,
  apply(cache, { inputs: { homeId, choice, pinned } }) {
    replaceUsualStore(cache, homeId, storeChoiceKey(choice), held =>
      held ? { ...held, pinned } : null,
    );
  },
  commit(cache, { inputs: { homeId } }, data) {
    writeAnsweredList(cache, homeId, data);
  },
};

export const removeUsualStore: LocalWrite<UsualStoreInputs> = {
  ...usualStoresOf,
  apply(cache, { inputs: { homeId, choice } }) {
    replaceUsualStore(cache, homeId, storeChoiceKey(choice), () => null);
  },
  // A removal's answer names the list by its keys only, which leaves a store a
  // check-in listed under a minted id: it goes by its own key.
  commit(cache, { inputs: { homeId, choice } }, data) {
    const payload: unknown = appliedPayload(data);
    const kept = isRecord(payload) ? payload.usualStores : undefined;
    if (!Array.isArray(kept)) return;
    replaceUsualStore(cache, homeId, storeChoiceKey(choice), () => null);
    keepUsualStores(
      cache,
      homeId,
      kept.flatMap((entry: unknown) =>
        isRecord(entry) && typeof entry.id === 'string' ? [entry.id] : [],
      ),
    );
  },
};

export type SuggestionDismissalInputs = {
  parent: SuggestionParent;
  /** The entries a dismissal takes, which an Undo puts back. */
  held: HeldSuggestion[];
};

const itemIdOf = ({ input }: OperationVariables): string | undefined => {
  const value: unknown = input;
  return isRecord(value) && typeof value.itemId === 'string'
    ? value.itemId
    : undefined;
};

const dismissedOf = ({ input }: OperationVariables): boolean | undefined => {
  const value: unknown = input;
  return isRecord(value) && typeof value.dismissed === 'boolean'
    ? value.dismissed
    : undefined;
};

/** An Undo and the dismissal it takes back change one suggestion, which no row names. */
const suggestionOf = {
  orderedBy: ({ variables }: { variables: OperationVariables }) => {
    const itemId = itemIdOf(variables);
    return itemId ? `suggestion:${itemId}` : undefined;
  },
};

/** A dismissal takes the item's entries; an Undo puts back the ones it took. */
const showDismissal: LocalWrite<SuggestionDismissalInputs>['apply'] = (
  cache,
  { variables, inputs: { parent, held } },
) => {
  const itemId = itemIdOf(variables);
  const dismissed = dismissedOf(variables);
  if (!itemId || dismissed === undefined) return;
  if (dismissed) hideSuggestion(cache, parent, itemId);
  else putSuggestionsBack(cache, parent, itemId, held);
};

export const updateSuggestionDismissal: LocalWrite<SuggestionDismissalInputs> =
  {
    ...suggestionOf,
    apply: showDismissal,
    // The answer states no list.
    commit: showDismissal,
  };

// Each document this feature sends as a local write, bound to its write.
export const createStorageLocationWrite = bindLocalWrite(
  CreateStorageLocationDocument,
  createLocation,
);
export const updateStorageLocationWrite = bindLocalWrite(
  UpdateStorageLocationDocument,
  updateLocation,
);
export const markStorageLocationAsDefaultWrite = bindLocalWrite(
  MarkStorageLocationAsDefaultDocument,
  locationFields,
);
export const deleteStorageLocationWrite = bindLocalWrite(
  DeleteStorageLocationDocument,
  removeLocation,
);
export const createStoreWrite = bindLocalWrite(
  CreateStoreDocument,
  createStore,
);
export const addUsualStoreWrite = bindLocalWrite(
  AddUsualStoreDocument,
  addUsualStore,
);
export const updateUsualStoreWrite = bindLocalWrite(
  UpdateUsualStoreDocument,
  pinUsualStore,
);
export const removeUsualStoreWrite = bindLocalWrite(
  RemoveUsualStoreDocument,
  removeUsualStore,
);
export const updateSuggestionDismissalWrite = bindLocalWrite(
  UpdateSuggestionDismissalDocument,
  updateSuggestionDismissal,
);

// What the storage location writes change in the replica's rows, while it is
// open. A location is its home's row.

/** A location a create makes, whole, taken as it is made. */
type CompletedLocation = { locationRow?: StorageLocationFields };

/**
 * A new location, complete until the server answers: what the create knows,
 * else what the online tier holds, else the schema's neutral, in its home.
 */
function completeLocation(
  reference: ReferenceReader,
  { location, homeId }: Partial<CreateLocationInputs>,
): CompletedLocation {
  if (!location || !homeId) return {};
  return {
    locationRow: reference.complete({
      fragment: StorageLocations_RowFragmentDoc,
      fragmentName: 'storageLocations_row',
      neutral: NEUTRAL_LOCAL_STORAGE_LOCATION,
      neutralByType: NEUTRAL_LOCAL_STORAGE_LOCATION_BY_TYPE,
      known: {
        __typename: 'StorageLocation',
        id: location.id,
        homeId,
        name: location.name,
        type: location.type,
        color: location.color ?? null,
        temperature: location.temperature ?? null,
        description: location.description ?? null,
        isClimateControlled: location.isClimateControlled ?? false,
        capacity: location.capacity ?? null,
        capacityUnit: location.capacityUnit ?? null,
        sortOrder: location.sortOrder ?? 0,
        isDefault: location.isDefault ?? false,
        currentItemCount: 0,
        parentLocation: location.parentLocationId
          ? { __typename: 'StorageLocation', id: location.parentLocationId }
          : null,
      },
    }),
  };
}

const createLocationRows: RowMutator<CreateLocationInputs & CompletedLocation> =
  {
    captures: ['locationRow'],
    capture: (_read, _variables, { given, reference }) =>
      completeLocation(reference, given),
    apply: (edit, { inputs: { locationRow } }) => {
      if (locationRow && !edit.read(STORAGE_LOCATION_TABLE, locationRow.id)) {
        edit.put(STORAGE_LOCATION_TABLE, locationRow);
      }
    },
  };

/** The default a location displaced, which the server moves off unstated. */
const displaced = (displacedId: string | undefined) =>
  displacedId
    ? [
        {
          table: STORAGE_LOCATION_TABLE.name,
          row: { id: displacedId, isDefault: false },
        },
      ]
    : [];

const locationFieldsRows: RowMutator<LocationFieldsInputs> = {
  apply: (edit, { inputs: { id, fields, displacedId } }) => {
    edit.patch(
      STORAGE_LOCATION_TABLE,
      id,
      columnFieldsOf(STORAGE_LOCATION_TABLE, fields),
    );
    if (displacedId) {
      edit.patch(STORAGE_LOCATION_TABLE, displacedId, { isDefault: false });
    }
  },
  commit: (_read, { inputs: { displacedId } }) => displaced(displacedId),
};

const updateLocationRows: RowMutator<LocationFieldsInputs> = {
  ...locationFieldsRows,
  // What the person saw: a stale edit is compared with it (`conflictOutcome`).
  capture: (read, variables) => {
    const id = inputIdOf(variables);
    const row = id ? read.read(STORAGE_LOCATION_TABLE, id) : null;
    return row ? { baseline: { ...row } } : {};
  },
};

const removeLocationRows: RowMutator<RemoveLocationInputs> = {
  apply: (edit, { variables }) => {
    const id = inputIdOf(variables);
    if (id) edit.remove(STORAGE_LOCATION_TABLE, id);
  },
  removes: ({ variables }) => {
    const id = inputIdOf(variables);
    return id ? [{ table: STORAGE_LOCATION_TABLE.name, id }] : [];
  },
};

/** What each local-first storage location write changes in the replica's rows. */
export const LOCATION_ROW_MUTATORS: RowMutatorTable = {
  [operationNameOf(CreateStorageLocationDocument)]: createLocationRows,
  [operationNameOf(UpdateStorageLocationDocument)]: updateLocationRows,
  [operationNameOf(MarkStorageLocationAsDefaultDocument)]: locationFieldsRows,
  [operationNameOf(DeleteStorageLocationDocument)]: removeLocationRows,
};
