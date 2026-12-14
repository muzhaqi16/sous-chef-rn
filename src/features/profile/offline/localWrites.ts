/**
 * What each profile write changes on the device's rows. The server's answer
 * lands its own rows, and the suggestions a restriction screens follow the
 * server's copy (`useScreenedAnswersFollowServer`).
 */
import { eq } from 'drizzle-orm';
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
} from '#entities/account/accountWrites';
import {
  BRAND_LIST_ENTRY_TABLE,
  BRAND_LIST_TABLE,
  DIETARY_RESTRICTION_TABLE,
  brandListEntryRows,
  type BrandListEntryFields,
  type BrandListFields,
  type DietaryRestrictionFields,
} from '#entities/account/accountRows.generated';
import { HOME_MEMBERSHIP_TABLE } from '#entities/home/homeRows.generated';
import type { DietaryProfileChanges } from '#entities/account/domain/account';
import type { UpdateDietaryProfileInput } from '#graphql/generated/schemaTypes';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import type { RowMutator } from '#replica/rowWrites';
import type { RowTable } from '#replica/rowTables';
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

/** A profile change as the API names it: each macro target in grams. */
export const dietaryProfileInputOf = ({
  proteinTarget,
  carbsTarget,
  fatTarget,
  ...rest
}: DietaryProfileChanges): UpdateDietaryProfileInput => ({
  ...rest,
  ...(proteinTarget !== undefined && { proteinTargetGrams: proteinTarget }),
  ...(carbsTarget !== undefined && { carbsTargetGrams: carbsTarget }),
  ...(fatTarget !== undefined && { fatTargetGrams: fatTarget }),
});

export const updateDietaryProfileWrite = defineRowWrite(
  UpdateDietaryProfileDocument,
  {
    ...accountRowOrder,
    rows: accountPartMutator('dietaryProfile'),
  },
);
export const addDietaryRestrictionWrite = defineRowWrite(
  AddDietaryRestrictionDocument,
  {
    subject: { mints: true },
    rows: putsRow(DIETARY_RESTRICTION_TABLE),
  },
);
export const removeDietaryRestrictionWrite = defineRowWrite(
  RemoveDietaryRestrictionDocument,
  {
    rows: deleteRow(DIETARY_RESTRICTION_TABLE),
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
