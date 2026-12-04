/**
 * What each profile write changes on the device, as a pending layer. The
 * server's answer writes its own rows; `commit` adds what it cannot state.
 */
import { entityFields } from '#apollo/pendingWrites/entityFields';
import type { EntityFieldsInputs } from '#replica/entityFieldsMutator';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import type { LocalWrite } from '#apollo/pendingWrites/types';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { isRecord } from '#utils/isRecord';
import {
  changeBrandEntries,
  dropBrandList,
  listBrandList,
  writeLocalBrandList,
  type LocalBrandEntry,
} from '#features/profile/cache/brandLists';
import {
  dropRestriction,
  hideRestriction,
  listRestriction,
  showLocalRestriction,
  type LocalRestriction,
} from '#features/profile/cache/restrictions';
import { dropScreenedAnswers } from '#features/profile/cache/screenedAnswers';
import { bindLocalWrite } from '#apollo/pendingWrites/bindLocalWrite';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import { HOME_MEMBERSHIP_TABLE } from '#entities/home/homeRows.generated';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import {
  AddBrandToListDocument,
  CreateBrandListDocument,
  DeleteBrandListDocument,
  RemoveBrandFromListDocument,
  UpdateBrandListDocument,
} from '#features/profile/hooks/useBrandLists.generated';
import { UpdateDietarySharingDocument } from '#features/profile/hooks/useDietarySharing.generated';
import {
  AddDietaryRestrictionDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';

export type AddRestrictionInputs = { row: LocalRestriction; now: string };

export const addRestriction: LocalWrite<AddRestrictionInputs> = {
  apply(cache, { inputs: { row, now } }) {
    showLocalRestriction(cache, row, now);
  },
  // The answer states the row, not the profile that lists it.
  commit(cache, _write, data) {
    const payload: unknown = appliedPayload(data);
    const id = isRecord(payload)
      ? inputIdOf({ input: payload.dietaryRestriction })
      : undefined;
    if (id) listRestriction(cache, id);
    dropScreenedAnswers(cache);
  },
};

export type RemoveRestrictionInputs = { profileId?: string };

export const removeRestriction: LocalWrite<RemoveRestrictionInputs> = {
  apply(cache, { variables, inputs: { profileId } }) {
    const id = inputIdOf(variables);
    if (id && profileId) hideRestriction(cache, profileId, id);
  },
  // The answer names the row, not the profile it left.
  commit(cache, { variables, inputs: { profileId } }) {
    const id = inputIdOf(variables);
    if (id && profileId) dropRestriction(cache, profileId, id);
    dropScreenedAnswers(cache);
  },
};

/** A profile write: one that set the religious diet outdates what was screened. */
export const dietaryProfileFields: LocalWrite<EntityFieldsInputs> = {
  ...entityFields,
  commit(cache, { variables }) {
    const input: unknown = variables.input;
    if (isRecord(input) && input.religiousDiet !== undefined) {
      dropScreenedAnswers(cache);
    }
  },
};

export type CreateBrandListInputs = { name: string };

export const createBrandList: LocalWrite<CreateBrandListInputs> = {
  apply(cache, { variables, inputs: { name } }) {
    const id = inputIdOf(variables);
    if (id) writeLocalBrandList(cache, id, name);
  },
  commit(cache, { variables }) {
    const id = inputIdOf(variables);
    if (id) listBrandList(cache, id);
  },
};

const leaveBrandLists: LocalWrite['apply'] = (cache, { variables }) => {
  const id = inputIdOf(variables);
  if (id) dropBrandList(cache, id);
};

export const removeBrandList: LocalWrite = {
  apply: leaveBrandLists,
  // The answer names the row, not the lists it left.
  commit: leaveBrandLists,
};

export type AddBrandInputs = { listId: string; entry: LocalBrandEntry };

export const addBrand: LocalWrite<AddBrandInputs> = {
  // The answer states the list, which settles the entry the server kept.
  apply(cache, { inputs: { listId, entry } }) {
    changeBrandEntries(cache, listId, entries =>
      entries.some(held => held.id === entry.id)
        ? entries
        : [...entries, entry],
    );
  },
};

export type RemoveBrandInputs = { listId: string };

const leaveBrandList: LocalWrite<RemoveBrandInputs>['apply'] = (
  cache,
  { variables, inputs: { listId } },
) => {
  const id = inputIdOf(variables);
  if (!id) return;
  changeBrandEntries(cache, listId, entries =>
    entries.filter(entry => entry.id !== id),
  );
};

export const removeBrand: LocalWrite<RemoveBrandInputs> = {
  apply: leaveBrandList,
  // The answer names the entry, not the list it left.
  commit: leaveBrandList,
};

// Each document this feature sends as a local write, bound to its write.
export const updateDietaryProfileWrite = bindLocalWrite(
  UpdateDietaryProfileDocument,
  dietaryProfileFields,
);
export const addDietaryRestrictionWrite = bindLocalWrite(
  AddDietaryRestrictionDocument,
  { ...addRestriction, subject: { mints: true } },
);
export const removeDietaryRestrictionWrite = bindLocalWrite(
  RemoveDietaryRestrictionDocument,
  removeRestriction,
);
/** A home's sharing switch is the viewer's own membership row. */
export const updateDietarySharingWrite = defineRowWrite(
  UpdateDietarySharingDocument,
  { rows: entityFieldsMutator([HOME_MEMBERSHIP_TABLE]) },
);

/** The profile writes the replica holds, for the kernel's list. */
export const PROFILE_ROW_WRITES: readonly RegisteredRowWrite[] = [
  updateDietarySharingWrite,
];
export const createBrandListWrite = bindLocalWrite(
  CreateBrandListDocument,
  createBrandList,
);
export const updateBrandListWrite = bindLocalWrite(UpdateBrandListDocument, {
  ...entityFields,
  keyed: true,
});
export const deleteBrandListWrite = bindLocalWrite(
  DeleteBrandListDocument,
  removeBrandList,
);
export const addBrandToListWrite = bindLocalWrite(AddBrandToListDocument, {
  ...addBrand,
  subject: { mints: true },
});
export const removeBrandFromListWrite = bindLocalWrite(
  RemoveBrandFromListDocument,
  removeBrand,
);
