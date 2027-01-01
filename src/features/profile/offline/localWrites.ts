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
import {
  keepElements,
  keptIds,
  rowsAmong,
} from '#apollo/offlineQueue/failedElements';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  appliedPayload,
  extractMutationPayload,
  refusedElementsOf,
} from '#apollo/utils/mutationPayload';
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
import {
  DISLIKED_FOOD_TABLE,
  type DislikedFoodFields,
} from '#entities/dislikedFood/dislikedFoodRows.generated';
import { HOME_MEMBERSHIP_TABLE } from '#entities/home/homeRows.generated';
import { isMilderSeverity } from '#domain/dietary';
import type { DietaryProfileChanges } from '#entities/account/domain/account';
import type {
  ReplayFollowUp,
  ReplayReconciler,
} from '#apollo/offlineQueue/types';
import type {
  BulkUpdateRestrictionsInput,
  RemoveRestrictionInput,
  RestrictionChangeInput,
  RestrictionSeverity,
  UpdateDietaryProfileInput,
} from '#graphql/generated/schemaTypes';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import type { LocalInputs, PendingWrite } from '#replica/pendingWrite';
import type { RowEdit, RowKey, RowMutator } from '#replica/rowWrites';
import { columnFieldsOf, type RowTable } from '#replica/rowTables';
import { generateId } from '#utils/generateId';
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
import { retryAtHeldSeverity } from '#features/profile/offline/replayPreparers';
import {
  addAnswered,
  answeredAdd,
  atSeverity,
  raisesLeft,
  type AnsweredAdd,
} from '#features/profile/offline/restrictionRaises';
import { UpdateDietarySharingDocument } from '#features/profile/hooks/useDietarySharing.generated';
import {
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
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

const idIn = (fields: unknown): string | undefined =>
  isRecord(fields) && typeof fields.id === 'string' ? fields.id : undefined;

/** What is restricted, for the list of changes not saved. */
type NamedRestriction = { fields?: { itemName?: string } };

/** The row a new restriction takes the place of, by its id. */
const replacedBy = (restriction: unknown): string | undefined => {
  const replaced = isRecord(restriction) ? restriction.replaces : undefined;
  return isRecord(replaced) && typeof replaced.id === 'string'
    ? replaced.id
    : undefined;
};

/** A new restriction on the device: its row, and without the one it replaces. */
function addRestriction(
  edit: RowEdit,
  restriction: unknown,
  row: DietaryRestrictionFields | undefined,
): void {
  if (row && !edit.read(DIETARY_RESTRICTION_TABLE, row.id)) {
    edit.put(DIETARY_RESTRICTION_TABLE, row);
  }
  const replaced = replacedBy(restriction);
  if (replaced) edit.remove(DIETARY_RESTRICTION_TABLE, replaced);
}

/** The list of a batch's changes, each an `@oneOf`. */
const CHANGES_KEY =
  'restrictionChanges' satisfies keyof BulkUpdateRestrictionsInput;

/** The change an entry states, as the device's rows take it. */
type ListedChange = { readonly [K in keyof RestrictionChangeInput]?: unknown };

const changesIn = ({ input }: OperationVariables): ListedChange[] => {
  const changes: unknown = isRecord(input) ? input[CHANGES_KEY] : undefined;
  return Array.isArray(changes) ? changes.filter(isRecord) : [];
};

export type BulkUpdateRestrictionsInputs = {
  /** The new restrictions' rows, but those of foods the device has never read. */
  added: DietaryRestrictionFields[];
  /** What each change is about, for the list of changes not saved. */
  rows: { id: string; itemName?: string }[];
};

/** Every new restriction a write asked for, with what stands for it. */
type AddsAnswered = (
  variables: OperationVariables,
  data: unknown,
) => AnsweredAdd[];

const oneAnswered: AddsAnswered = ({ input }, data) => addAnswered(input, data);

const listedAnswered: AddsAnswered = (variables, data) => {
  const payload: unknown = extractMutationPayload(data);
  if (!isRecord(payload) || !Array.isArray(payload.results)) return [];
  const { results } = payload;
  return changesIn(variables).flatMap(({ newRestriction }, at) => {
    const result: unknown = results[at];
    return isRecord(result)
      ? answeredAdd(newRestriction, result.dietaryRestriction)
      : [];
  });
};

/**
 * What the person made of their own new restriction since, stated of the one
 * that stands for it, which they never saw: taking that off or making it milder
 * states a severity it isn't at, so the server refuses it as changed elsewhere.
 */
const keepingUnseen =
  ({ asked, stands }: AnsweredAdd) =>
  (input: Record<string, unknown>): Record<string, unknown> => {
    const refused: RemoveRestrictionInput = {
      id: asked.id,
      expectedSeverity: stands.severity === 'GOAL' ? 'ALLERGY' : 'GOAL',
    };
    const milder = (change: unknown) => {
      const made = atSeverity(change);
      return made?.id === asked.id &&
        isMilderSeverity(made.severity, stands.severity)
        ? { ...refused, severity: made.severity }
        : null;
    };
    const listed = changesIn({ input });
    if (listed.length === 0) return milder(input) ?? input;
    return {
      ...input,
      [CHANGES_KEY]: listed.map(change => {
        if (idIn(change.removal) === asked.id) return { removal: refused };
        const severityChange = milder(change.severityChange);
        return severityChange ? { severityChange } : change;
      }),
    };
  };

/** The changes queued to a new restriction go to the one that stands for it. */
const adoptHeld =
  (answered: AddsAnswered): ReplayReconciler =>
  (_cache, variables, data, adopt) => {
    for (const { asked, stands } of answered(variables, data)) {
      if (asked.id === stands.id) continue;
      adopt?.({
        mintedId: asked.id,
        survivingId: stands.id,
        version: undefined,
        restate: keepingUnseen({ asked, stands }),
      });
    }
  };

/** The choice each write of one change is, in a batch. */
const CHOICE_ALONE: ReadonlyMap<string, keyof RestrictionChangeInput> = new Map(
  [
    [operationNameOf(AddDietaryRestrictionDocument), 'newRestriction'],
    [operationNameOf(UpdateDietaryRestrictionDocument), 'severityChange'],
    [operationNameOf(RemoveDietaryRestrictionDocument), 'removal'],
  ],
);

/** What a write changes, one change sent alone as a batch lists it. */
const changesOf = ({
  operationName,
  variables,
}: PendingWrite): ListedChange[] => {
  const alone = CHOICE_ALONE.get(operationName);
  const { input }: { input?: unknown } = variables;
  return alone ? [{ [alone]: input }] : changesIn(variables);
};

/** What a write called its new restriction `id`: a batch names each it makes. */
function nameGiven(
  inputs: LocalInputs | undefined,
  id: string,
): string | undefined {
  const rows: unknown = inputs?.rows;
  const named: unknown = Array.isArray(rows)
    ? rows.find((row: unknown) => idIn(row) === id)
    : inputs?.fields;
  return isRecord(named) && typeof named.itemName === 'string'
    ? named.itemName
    : undefined;
}

/**
 * Whether the person still asks for a new restriction: since, they may have
 * taken it off or made it milder than the one that stands. Read off the writes
 * `waiting`, as its row may be unreadable: after an update, or with no replica.
 */
const isStillAsked =
  (waiting: readonly PendingWrite[]) =>
  ({ asked, stands }: AnsweredAdd): boolean => {
    let now: RestrictionSeverity | null = asked.severity;
    for (const change of waiting.flatMap(changesOf)) {
      const made = atSeverity(change.severityChange);
      if (made?.id === asked.id) now = made.severity;
      const takenOff = [
        idIn(change.removal),
        replacedBy(change.newRestriction),
      ];
      if (takenOff.includes(asked.id)) now = null;
    }
    return now !== null && !isMilderSeverity(now, stands.severity);
  };

/** A restriction held already takes the stricter severity a write asked for. */
const raiseHeld =
  (answered: AddsAnswered): ReplayFollowUp =>
  ({ variables, pendingWrite }, data, waiting) => {
    const raises = raisesLeft(
      answered(variables, data).filter(isStillAsked(waiting)),
    );
    if (raises.length === 0) return null;
    const inputs: BulkUpdateRestrictionsInputs = {
      added: [],
      rows: raises.map(({ input, asked }) => ({
        id: input.id,
        itemName: nameGiven(pendingWrite?.inputs, asked.id),
      })),
    };
    return {
      mutation: BulkUpdateDietaryRestrictionsDocument,
      variables: {
        input: {
          [CHANGES_KEY]: raises.map(({ input }) => ({ severityChange: input })),
        },
      },
      pendingWrite: { id: generateId(), inputs },
    };
  };

export type AddRestrictionInputs = NamedRestriction & {
  /** None for a food the device has never read: only the answer names it. */
  row?: DietaryRestrictionFields;
};

const addRestrictionRows: RowMutator<AddRestrictionInputs> = {
  apply: (edit, { variables, inputs: { row } }) => {
    addRestriction(edit, variables.input, row);
  },
};

export const addDietaryRestrictionWrite = defineRowWrite(
  AddDietaryRestrictionDocument,
  {
    subject: { mints: true },
    rows: addRestrictionRows,
    prepare: retryAtHeldSeverity,
    mergeReporter: adoptHeld(oneAnswered),
    followUp: raiseHeld(oneAnswered),
  },
);

/** A restriction's severity as an update's input states it. */
function changeSeverity(edit: RowEdit, input: unknown): void {
  if (!isRecord(input) || typeof input.id !== 'string') return;
  edit.patch(
    DIETARY_RESTRICTION_TABLE,
    input.id,
    columnFieldsOf(DIETARY_RESTRICTION_TABLE, input),
  );
}

const updateRestrictionRows: RowMutator<NamedRestriction> = {
  apply: (edit, { variables }) => changeSeverity(edit, variables.input),
};

export const updateDietaryRestrictionWrite = defineRowWrite(
  UpdateDietaryRestrictionDocument,
  { rows: updateRestrictionRows, prepare: retryAtHeldSeverity },
);

export type RemoveRestrictionInputs = NamedRestriction & {
  /** The food's id, where it moves to the foods the person doesn't like. */
  movedFoodId?: string;
};

/** A food moved stays avoided until it is known as disliked, so it is never on neither list. */
export const removeDietaryRestrictionWrite = defineRowWrite(
  RemoveDietaryRestrictionDocument,
  {
    // It states the severity the changes before it left.
    subject: { deletes: 'afterChanges' },
    orderedBy: ({
      inputs: { movedFoodId },
    }: PendingWrite<RemoveRestrictionInputs>) => movedFoodId,
    restsOn: [UpdateFoodDislikeDocument],
    rows: deleteRow(DIETARY_RESTRICTION_TABLE),
    prepare: retryAtHeldSeverity,
  },
);

const bulkUpdateRestrictionRows: RowMutator<BulkUpdateRestrictionsInputs> = {
  apply: (edit, { variables, inputs: { added } }) => {
    for (const { newRestriction, severityChange, removal } of changesIn(
      variables,
    )) {
      if (newRestriction) {
        const id = idIn(newRestriction);
        addRestriction(
          edit,
          newRestriction,
          added.find(row => row.id === id),
        );
      } else if (severityChange) {
        changeSeverity(edit, severityChange);
      } else {
        const id = idIn(removal);
        if (id) edit.remove(DIETARY_RESTRICTION_TABLE, id);
      }
    }
  },
  // A refused removal or replacement leaves its row with the server.
  keeps: ({ variables }, data) => {
    const changes = changesIn(variables);
    return refusedElementsOf(extractMutationPayload(data)).flatMap(({ at }) => {
      const { newRestriction, removal } = changes[at] ?? {};
      const id = idIn(removal) ?? replacedBy(newRestriction);
      return id ? [{ table: DIETARY_RESTRICTION_TABLE.name, id }] : [];
    });
  },
};

export const bulkUpdateDietaryRestrictionsWrite = defineRowWrite(
  BulkUpdateDietaryRestrictionsDocument,
  {
    subject: {
      key: CHANGES_KEY,
      mints: 'newRestriction' satisfies keyof RestrictionChangeInput,
    },
    rows: bulkUpdateRestrictionRows,
    prepare: retryAtHeldSeverity,
    mergeReporter: adoptHeld(listedAnswered),
    followUp: raiseHeld(listedAnswered),
    refusedRows: keepElements(CHANGES_KEY, (inputs, { kept }) => {
      const ids = keptIds(
        kept.flatMap(change => (isRecord(change) ? Object.values(change) : [])),
        'id',
      );
      return {
        ...inputs,
        added: rowsAmong(inputs.added, ids),
        rows: rowsAmong(inputs.rows, ids),
      };
    }),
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
  bulkUpdateDietaryRestrictionsWrite,
  updateFoodDislikeWrite,
  updateDietarySharingWrite,
  createBrandListWrite,
  updateBrandListWrite,
  deleteBrandListWrite,
  addBrandToListWrite,
  removeBrandFromListWrite,
];
