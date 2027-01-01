/** What a device asks of a person's restrictions, and the API's answers. */
import type { DeepPartial } from '@apollo/client/utilities';
import type { Unmasked } from '@apollo/client/masking';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { DIETARY_RESTRICTION_TABLE } from '#entities/account/accountRows.generated';
import type {
  AddRestrictionInput,
  BulkUpdateRestrictionsInput,
  ErrorCode,
  RemoveRestrictionInput,
  RestrictionChangeInput,
} from '#graphql/generated/schemaTypes';
import {
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryRestrictionDocument,
  type BulkUpdateDietaryRestrictionsMutation,
} from '#operations/user/user.generated';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { isRecord } from '#utils/isRecord';
import { restrictionRow, type RestrictionSeed } from './account';
import type { EdgeServer } from './edgeServer';
import type { Seed } from './seed';

/** Restriction `id` as another device took it off: the feed drops its row. */
export const takenOff = (id: string): Seed => ({
  land() {
    heldReplicaWrites()?.applyServer({
      removed: [{ table: DIETARY_RESTRICTION_TABLE.name, id }],
    });
  },
});

/** Restriction `id` as an app update leaves it: a column it added is not filled. */
export const leftByAnUpdate = (id: string): Seed => ({
  land() {
    heldReplica()?.transaction(tx => {
      tx.patch(DIETARY_RESTRICTION_TABLE.name, id, { createdAt: null });
    });
  },
});

/** A change as a batch lists it, under the one choice it states. */
type ListedChange = Record<string, unknown>;

/** The choice each write sent alone is, in a batch. */
const ALONE: ReadonlyMap<string, string> = new Map([
  [operationNameOf(AddDietaryRestrictionDocument), 'newRestriction'],
  [operationNameOf(UpdateDietaryRestrictionDocument), 'severityChange'],
  [operationNameOf(RemoveDietaryRestrictionDocument), 'removal'],
]);

const BATCH = operationNameOf(BulkUpdateDietaryRestrictionsDocument);

const changesIn = (input: unknown): ListedChange[] =>
  isRecord(input) && Array.isArray(input.restrictionChanges)
    ? input.restrictionChanges.filter(isRecord)
    : [];

/** The changes of each request, oldest first; one sent alone reads as listed. */
export const restrictionSaves = (server: EdgeServer): ListedChange[][] =>
  server.received.flatMap(({ operation, variables: { input } }) => {
    if (operation === BATCH) return [changesIn(input)];
    const choice = ALONE.get(operation);
    return choice ? [[{ [choice]: input }]] : [];
  });

/** A new restriction as the API would hold it. */
const restrictionOf = ({
  id,
  restrictionKind: { itemId, ...kind },
  severity,
}: AddRestrictionInput): RestrictionSeed => ({
  ...kind,
  id: id ?? 'minted-by-the-api',
  item: itemId ? { id: itemId, name: itemId } : undefined,
  severity,
});

/** The restriction the change at `index` adds; none for another change. */
const added = ({ newRestriction }: RestrictionChangeInput, index: number) =>
  newRestriction ? restrictionRow(restrictionOf(newRestriction), index) : null;

/**
 * The API's answer to several new restrictions and removals at once: each
 * stands as sent, but those `refusalOf` refuses.
 */
export const restrictionsAnswered = (
  { restrictionChanges }: BulkUpdateRestrictionsInput,
  refusalOf: (change: RestrictionChangeInput) => ErrorCode | null = () => null,
): DeepPartial<Unmasked<BulkUpdateDietaryRestrictionsMutation>> => ({
  bulkUpdateRestrictions: {
    __typename: 'BulkUpdateRestrictionsPayload',
    results: restrictionChanges.map((change, index) => {
      const code = refusalOf(change);
      return {
        index,
        didSucceed: !code,
        failure: code && { code, disposition: 'FAIL', issues: [] },
        dietaryRestriction: code ? null : added(change, index),
      };
    }),
  },
});

/** What a change came to: the restriction it left, or why it was refused. */
type Taken =
  | { row: RestrictionSeed | null; code?: undefined }
  | { code: 'NOT_FOUND' | 'VERSION_CONFLICT' };

const isSameThing = (one: RestrictionSeed, other: RestrictionSeed): boolean =>
  (!!one.item && one.item.id === other.item?.id) ||
  (['diet', 'intolerance', 'healthGoal', 'religiousDiet'] as const).some(
    kind => !!one[kind] && one[kind] === other[kind],
  );

/**
 * `server` holding `seeds` and taking changes to them as the API does: one of a
 * thing it holds already stands as it is held, and a change made from another
 * severity than it holds is refused. Returns what it holds, by id.
 */
export function holdingRestrictions(
  server: EdgeServer,
  seeds: readonly RestrictionSeed[],
): Map<string, RestrictionSeed> {
  const held = new Map(seeds.map(seed => [seed.id, seed]));
  const isStale = ({ id, expectedSeverity }: RemoveRestrictionInput) => {
    const row = held.get(id);
    return !!row && !!expectedSeverity && row.severity !== expectedSeverity;
  };
  const take = (change: RestrictionChangeInput): Taken => {
    const { newRestriction, severityChange, removal } = change;
    if (newRestriction) {
      const { replaces } = newRestriction;
      if (replaces && isStale(replaces)) return { code: 'VERSION_CONFLICT' };
      if (replaces) held.delete(replaces.id);
      const asked = restrictionOf(newRestriction);
      const same = [...held.values()].find(row => isSameThing(row, asked));
      if (!same) held.set(asked.id, asked);
      return { row: same ?? asked };
    }
    if (severityChange) {
      const row = held.get(severityChange.id);
      if (!row) return { code: 'NOT_FOUND' };
      const { severity } = severityChange;
      if (row.severity !== severity && isStale(severityChange)) {
        return { code: 'VERSION_CONFLICT' };
      }
      held.set(row.id, { ...row, severity });
      return { row: { ...row, severity } };
    }
    if (removal && isStale(removal)) return { code: 'VERSION_CONFLICT' };
    if (removal) held.delete(removal.id);
    return { row: null };
  };
  const refusedAs = (code: 'NOT_FOUND' | 'VERSION_CONFLICT') =>
    code === 'NOT_FOUND'
      ? ({ __typename: 'NotFoundError', code } as const)
      : ({ __typename: 'ConflictError', code } as const);
  server
    .answersFrom(AddDietaryRestrictionDocument, ({ input }) => {
      const taken = take({ newRestriction: input });
      return {
        addRestriction: taken.code
          ? refusedAs(taken.code)
          : {
              __typename: 'AddRestrictionPayload',
              dietaryRestriction: taken.row && restrictionRow(taken.row),
            },
      };
    })
    .answersFrom(UpdateDietaryRestrictionDocument, ({ input }) => {
      const taken = take({ severityChange: input });
      return {
        updateRestriction: taken.code
          ? refusedAs(taken.code)
          : {
              __typename: 'UpdateRestrictionPayload',
              dietaryRestriction: taken.row && restrictionRow(taken.row),
            },
      };
    })
    .answersFrom(RemoveDietaryRestrictionDocument, ({ input }) => {
      const taken = take({ removal: input });
      return {
        removeRestriction: taken.code
          ? refusedAs(taken.code)
          : {
              __typename: 'RemoveRestrictionPayload',
              dietaryRestriction: { id: input.id },
            },
      };
    })
    .answersFrom(BulkUpdateDietaryRestrictionsDocument, ({ input }) => {
      const outcomes: Taken[] = input.restrictionChanges.map(take);
      return {
        bulkUpdateRestrictions: {
          __typename: 'BulkUpdateRestrictionsPayload',
          results: outcomes.map((taken, index) => ({
            index,
            didSucceed: !taken.code,
            failure: taken.code
              ? {
                  code: taken.code,
                  disposition: taken.code === 'NOT_FOUND' ? 'FAIL' : 'RESOLVE',
                  issues: [],
                }
              : null,
            dietaryRestriction:
              !taken.code && taken.row
                ? restrictionRow(held.get(taken.row.id) ?? taken.row, index)
                : null,
          })),
        },
      };
    });
  return held;
}
