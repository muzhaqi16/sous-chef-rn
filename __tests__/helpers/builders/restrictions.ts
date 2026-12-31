/** What a device asks of a person's restrictions, and the API's answers. */
import type { DeepPartial } from '@apollo/client/utilities';
import type { Unmasked } from '@apollo/client/masking';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type {
  BulkUpdateRestrictionsInput,
  ErrorCode,
  RestrictionChangeInput,
} from '#graphql/generated/schemaTypes';
import {
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryRestrictionDocument,
  type BulkUpdateDietaryRestrictionsMutation,
} from '#operations/user/user.generated';
import { isRecord } from '#utils/isRecord';
import { restrictionRow } from './account';
import type { EdgeServer } from './edgeServer';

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

/** The restriction the change at `index` adds; none for another change. */
function added({ newRestriction }: RestrictionChangeInput, index: number) {
  if (!newRestriction) return null;
  const { id, restrictionKind, severity } = newRestriction;
  const { itemId, ...kind } = restrictionKind;
  return restrictionRow(
    {
      ...kind,
      id: id ?? 'minted-by-the-api',
      item: itemId ? { id: itemId, name: itemId } : undefined,
      severity,
    },
    index,
  );
}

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
