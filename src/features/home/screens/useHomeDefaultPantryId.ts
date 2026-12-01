import { skipToken, useQuery } from '@apollo/client/react';
import { defaultPantryOf } from '#domain/homePantries';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { heldReplica } from '#replica/localReplica';
import { useRowHome } from '../offline/useRowHome';
import { GetHomeDocument } from './useHomeDetailManagement.generated';

/**
 * A home's default pantry (its default, else its first): from the pantries
 * the replica holds while it is open, else from the home's read.
 */
export function useHomeDefaultPantryId(homeId: string | null): string | null {
  const onRows = heldReplica() !== null;
  const { data, error } = useQuery(
    GetHomeDocument,
    !onRows && homeId ? { variables: { homeId } } : skipToken,
  );
  useApolloErrorLogger(GetHomeDocument, error);
  const { pantries } = useRowHome(onRows ? homeId : null);
  if (!onRows) return defaultPantryOf(data?.home)?.id ?? null;
  return (pantries.find(pantry => pantry.isDefault) ?? pantries[0])?.id ?? null;
}
