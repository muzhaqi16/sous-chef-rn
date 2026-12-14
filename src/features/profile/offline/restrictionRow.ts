import type { ApolloCache } from '@apollo/client';
import type { DietaryRestrictionFields } from '#entities/account/accountRows.generated';
import type { RestrictionKindInput } from '#graphql/generated/schemaTypes';
import type {
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';
import { UseDietaryProfile_HeldItemFragmentDoc } from '#features/profile/hooks/useDietaryProfile.generated';

/**
 * The restriction's row as it shows before its answer; none for a food the
 * cache has never read, whose name only the answer can give.
 */
export function newRestrictionRow(
  cache: ApolloCache,
  id: string,
  kind: RestrictionKind,
  severity: RestrictionSeverity,
  notes: string | undefined,
): DietaryRestrictionFields | undefined {
  const itemId = kind.item;
  const cacheId = itemId
    ? cache.identify({ __typename: 'Item', id: itemId })
    : undefined;
  const item = cacheId
    ? cache.readFragment({
        id: cacheId,
        fragment: UseDietaryProfile_HeldItemFragmentDoc,
        fragmentName: 'useDietaryProfile_heldItem',
      })
    : null;
  if (itemId && !item) return undefined;
  return {
    id,
    createdAt: new Date().toISOString(),
    diet: kind.diet ?? null,
    healthGoal: kind.healthGoal ?? null,
    intolerance: kind.intolerance ?? null,
    religiousDiet: kind.religiousDiet ?? null,
    item,
    severity,
    notes: notes ?? null,
  };
}

/** What a restriction is about, as `addDietaryRestriction` takes it. */
export function restrictionKindInputOf(
  kind: RestrictionKind,
): RestrictionKindInput {
  return kind.item === undefined ? kind : { itemId: kind.item };
}
