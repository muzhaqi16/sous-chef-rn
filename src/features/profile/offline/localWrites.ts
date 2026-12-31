/**
 * What each profile write changes on the device's rows. The server's answer
 * lands its own rows, and the suggestions a restriction screens follow the
 * server's copy (`useScreenedAnswersFollowServer`).
 */
import type { OperationVariables } from '@apollo/client';
import { eq } from 'drizzle-orm';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import {
  deleteRow,
  deleteWithChildren,
} from '#apollo/pendingWrites/rowRemovals';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import { appliedPayload } from '#apollo/utils/mutationPayload';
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
} from '#entities/account/accountRows.generated';
import {
  DISLIKED_FOOD_TABLE,
  type DislikedFoodFields,
} from '#entities/dislikedFood/dislikedFoodRows.generated';
import { HOME_MEMBERSHIP_TABLE } from '#entities/home/homeRows.generated';
import type { DietaryProfileChanges } from '#entities/account/domain/account';
import type { UpdateDietaryProfileInput } from '#graphql/generated/schemaTypes';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import type { PendingWrite } from '#replica/pendingWrite';
import type { RowKey, RowMutator } from '#replica/rowWrites';
import { columnFieldsOf, type RowTable } from '#replica/rowTables';
import { isRecord } from '#utils/isRecord';
import {
  AddBrandToListDocument,
  CreateBrandListDocument,
  DeleteBrandListDocument,
  RemoveBrandFromListDocument,
  UpdateBrandListDocument,
} from '#features/profile/hooks/useBrandLists.generated';
import { UpdateFoodDislikeDocument } from '#features/profile/hooks/useFoodDislikes.generated';
import { dislikeIdOf } from '#features/profile/offline/dislikedFoodRow';
import { UpdateDietarySharingDocument } from '#features/profile/hooks/useDietarySharing.generated';
import {
  AddDietaryRestrictionDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
  UpdateDietaryRestrictionDocument,
} from '#operations/user/user.generated';

/** A new row, put whole unless the device already holds it. */
const putsRow = <TRow, TFields extends { id: string }>(
  table: RowTable<TRow, TFields>,
): RowMutator<{ row?: TFields }> => ({
  apply: (edit, { inputs: { row } }) => {
    if (row && !edit.read(table, row.id)) edit.put(table, row);
  },
});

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

/** A food the device has never read has no name, so its row waits for the answer. */
export const addDietaryRestrictionWrite = defineRowWrite(
  AddDietaryRestrictionDocument,
  { subject: { mints: true }, rows: putsRow(DIETARY_RESTRICTION_TABLE) },
);

export type UpdateRestrictionInputs = {
  /** What is restricted, for the list of changes not saved. */
  fields?: { itemName: string };
};

const updateRestrictionRows: RowMutator<UpdateRestrictionInputs> = {
  apply: (edit, { variables }) => {
    const id = inputIdOf(variables);
    const input: unknown = variables.input;
    if (!id || !isRecord(input)) return;
    edit.patch(
      DIETARY_RESTRICTION_TABLE,
      id,
      columnFieldsOf(DIETARY_RESTRICTION_TABLE, input),
    );
  },
};

export const updateDietaryRestrictionWrite = defineRowWrite(
  UpdateDietaryRestrictionDocument,
  { rows: updateRestrictionRows },
);

export type RemoveRestrictionInputs = {
  /** The food's id, where it moves to the foods the person doesn't like. */
  movedFoodId?: string;
};

/** A food moved stays avoided until it is known as disliked, so it is never on neither list. */
export const removeDietaryRestrictionWrite = defineRowWrite(
  RemoveDietaryRestrictionDocument,
  {
    orderedBy: ({
      inputs: { movedFoodId },
    }: PendingWrite<RemoveRestrictionInputs>) => movedFoodId,
    restsOn: [UpdateFoodDislikeDocument],
    rows: deleteRow(DIETARY_RESTRICTION_TABLE),
  },
);

export type FoodDislikeInputs = {
  userId: string;
  /** None for a food taken off, or one the device cannot name: the feed brings it. */
  row?: DislikedFoodFields;
  /** The food's name, for the list of changes not saved. */
  fields: { itemName: string };
};

/** The food a dislike's input or its answer names, and whether it is disliked. */
const dislikeIn = (value: unknown) =>
  isRecord(value) &&
  typeof value.itemId === 'string' &&
  typeof value.isDisliked === 'boolean'
    ? { itemId: value.itemId, isDisliked: value.isDisliked }
    : null;

const askedDislike = ({ input }: OperationVariables) => dislikeIn(input);

const answeredDislike = (data: unknown) => dislikeIn(appliedPayload(data));

const dislikeKey = (userId: string, itemId: string): RowKey => ({
  table: DISLIKED_FOOD_TABLE.name,
  id: dislikeIdOf(userId, itemId),
});

/**
 * The answer decides what is held: it names the food the catalog joined the
 * one sent into, and a change sent twice answers the list as it stands, which
 * another device may have changed since.
 */
const foodDislikeRows: RowMutator<FoodDislikeInputs> = {
  apply: (edit, { variables, inputs: { userId, row } }) => {
    const asked = askedDislike(variables);
    if (!asked) return;
    if (!asked.isDisliked) {
      edit.remove(DISLIKED_FOOD_TABLE, dislikeIdOf(userId, asked.itemId));
    } else if (row && !edit.read(DISLIKED_FOOD_TABLE, row.id)) {
      edit.put(DISLIKED_FOOD_TABLE, row);
    }
  },
  commit: (server, { inputs: { userId, row } }, data) => {
    const answer = answeredDislike(data);
    if (!row || !answer?.isDisliked) return [];
    const { itemId } = answer;
    const id = dislikeIdOf(userId, itemId);
    if (server.read(DISLIKED_FOOD_TABLE, id)) return [];
    const food = { ...row.food, id: itemId };
    return [
      { table: DISLIKED_FOOD_TABLE.name, row: { ...row, id, itemId, food } },
    ];
  },
  leftOut: (_read, { inputs: { userId } }, data) => {
    const answer = answeredDislike(data);
    return answer && !answer.isDisliked
      ? [dislikeKey(userId, answer.itemId)]
      : [];
  },
  keeps: ({ inputs: { userId } }, data) => {
    const answer = answeredDislike(data);
    return answer?.isDisliked ? [dislikeKey(userId, answer.itemId)] : [];
  },
};

/** Known to the queue by its food, so taking it off never passes adding it. */
export const updateFoodDislikeWrite = defineRowWrite(
  UpdateFoodDislikeDocument,
  { subject: { key: 'itemId' }, rows: foodDislikeRows },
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
  updateDietaryRestrictionWrite,
  removeDietaryRestrictionWrite,
  updateFoodDislikeWrite,
  updateDietarySharingWrite,
  createBrandListWrite,
  updateBrandListWrite,
  deleteBrandListWrite,
  addBrandToListWrite,
  removeBrandFromListWrite,
];
