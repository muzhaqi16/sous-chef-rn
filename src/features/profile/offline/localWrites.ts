/**
 * What each profile write changes on the device's rows. The server's answer
 * lands its own rows; Apollo keeps only the suggestions a restriction screens.
 */
import { eq } from 'drizzle-orm';
import type { ApolloCache } from '@apollo/client';
import { dropScreenedAnswers } from '#features/profile/cache/screenedAnswers';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import {
  deleteRow,
  deleteWithChildren,
} from '#apollo/pendingWrites/rowRemovals';
import {
  accountPartMutator,
  accountRowOrder,
} from '#entities/user/accountWrites';
import {
  BRAND_LIST_ENTRY_TABLE,
  BRAND_LIST_TABLE,
  DIETARY_RESTRICTION_TABLE,
  brandListEntryRows,
  type BrandListEntryFields,
  type BrandListFields,
  type DietaryRestrictionFields,
} from '#entities/user/accountRows.generated';
import { HOME_MEMBERSHIP_TABLE } from '#entities/home/homeRows.generated';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import type { RowMutator } from '#replica/rowWrites';
import type { RowTable } from '#replica/rowTables';
import { isRecord } from '#utils/isRecord';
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

const dropScreened = (cache: ApolloCache): void => dropScreenedAnswers(cache);

/** A new row, put whole unless the device already holds it. */
const putsRow = <TRow, TFields extends { id: string }>(
  table: RowTable<TRow, TFields>,
): RowMutator<{ row?: TFields }> => ({
  apply: (edit, { inputs: { row } }) => {
    if (row && !edit.read(table, row.id)) edit.put(table, row);
  },
});

/** A food the device has never read has no name, so that row waits for its answer. */
export type AddRestrictionInputs = { row?: DietaryRestrictionFields };

export const updateDietaryProfileWrite = defineRowWrite(
  UpdateDietaryProfileDocument,
  {
    ...accountRowOrder,
    rows: accountPartMutator('dietaryProfile', { answerStatesRow: true }),
    // A religious diet screens what is suggested.
    apollo: {
      online: {
        commit: (cache, { variables }) => {
          const input: unknown = variables.input;
          if (isRecord(input) && input.religiousDiet !== undefined) {
            dropScreened(cache);
          }
        },
      },
    },
  },
);
export const addDietaryRestrictionWrite = defineRowWrite(
  AddDietaryRestrictionDocument,
  {
    subject: { mints: true },
    rows: putsRow(DIETARY_RESTRICTION_TABLE),
    apollo: { online: { commit: dropScreened } },
  },
);
export const removeDietaryRestrictionWrite = defineRowWrite(
  RemoveDietaryRestrictionDocument,
  {
    rows: deleteRow(DIETARY_RESTRICTION_TABLE),
    apollo: { online: { commit: dropScreened } },
  },
);

/** A home's sharing switch is the viewer's own membership row. */
export const updateDietarySharingWrite = defineRowWrite(
  UpdateDietarySharingDocument,
  { rows: entityFieldsMutator([HOME_MEMBERSHIP_TABLE]) },
);

export type CreateBrandListInputs = { row: BrandListFields };

export const createBrandListWrite = defineRowWrite(CreateBrandListDocument, {
  rows: putsRow(BRAND_LIST_TABLE),
});
export const updateBrandListWrite = defineRowWrite(UpdateBrandListDocument, {
  keyed: true,
  rows: entityFieldsMutator([BRAND_LIST_TABLE]),
});
export const deleteBrandListWrite = defineRowWrite(DeleteBrandListDocument, {
  rows: deleteWithChildren(
    BRAND_LIST_TABLE,
    BRAND_LIST_ENTRY_TABLE,
    (read, id) =>
      read
        .select(brandListEntryRows, eq(brandListEntryRows.brandListId, id))
        .map(entry => entry.id),
  ),
});

export type AddBrandInputs = { row: BrandListEntryFields };

export const addBrandToListWrite = defineRowWrite(AddBrandToListDocument, {
  subject: { mints: true },
  rows: putsRow(BRAND_LIST_ENTRY_TABLE),
});
export const removeBrandFromListWrite = defineRowWrite(
  RemoveBrandFromListDocument,
  { rows: deleteRow(BRAND_LIST_ENTRY_TABLE) },
);

/** The profile writes, for the kernel's list. */
export const PROFILE_ROW_WRITES: readonly RegisteredRowWrite[] = [
  updateDietaryProfileWrite,
  addDietaryRestrictionWrite,
  removeDietaryRestrictionWrite,
  updateDietarySharingWrite,
  createBrandListWrite,
  updateBrandListWrite,
  deleteBrandListWrite,
  addBrandToListWrite,
  removeBrandFromListWrite,
];
