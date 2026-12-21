import { useEffect, useState } from 'react';
import { useMembersOf } from '#entities/home/homeData';
import { isWorthSharing } from '#features/shoppingList/domain/shareOffer';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import {
  noteShareOffered,
  useWasShareOffered,
  wasShareOffered,
} from '#features/shoppingList/store/shareOfferStore';
import { isShoppingListOwner } from '#features/shoppingList/utils/ownershipHelpers';
import { trackShareOffer } from '#services/telemetry/growthEvents';
import { useIsApiUnavailable, useUserId } from '#store/useAppStore';

interface ListShareOfferInput {
  listId: string | undefined;
  /** Its lines still to buy. */
  toBuy: number;
  /** Nothing covers the list, so an offer that opens now is seen. */
  inView: boolean;
}

export interface ListShareOffer {
  open: boolean;
  /** The person is on their way to share the list. */
  take: () => void;
  dismiss: () => void;
}

/**
 * The offer to share a list nobody else can see, made once per list and
 * account. It counts as made when it opens, and stays until it is taken or
 * dismissed, or the list is switched or stops being worth sharing.
 */
export function useListShareOffer({
  listId,
  toBuy,
  inView,
}: ListShareOfferInput): ListShareOffer {
  const viewerId = useUserId();
  const apiUnavailable = useIsApiUnavailable();
  const { shoppingList, collaborators, ownerships } =
    useShoppingListDetails(listId);
  const homeId = shoppingList?.homeId ?? null;
  const homeMembers = useMembersOf(homeId);
  const offeredBefore = useWasShareOffered(listId);
  const [openFor, setOpenFor] = useState<string | null>(null);

  const worthOffering =
    !!viewerId &&
    !!shoppingList &&
    !apiUnavailable &&
    isWorthSharing({
      viewerId,
      isOwner: isShoppingListOwner({ ownerships }, viewerId),
      collaborators,
      homeMembers: homeId ? homeMembers : null,
      toBuy,
    });
  const mayOpen = inView && !offeredBefore;
  const next =
    listId && worthOffering && (openFor === listId || mayOpen) ? listId : null;
  // Adjusting state during render, not an effect.
  if (next !== openFor) setOpenFor(next);

  useEffect(() => {
    if (!openFor || wasShareOffered(openFor)) return;
    noteShareOffered(openFor);
    trackShareOffer('shown');
  }, [openFor]);

  return {
    open: next !== null,
    take: () => {
      trackShareOffer('taken');
      setOpenFor(null);
    },
    dismiss: () => setOpenFor(null),
  };
}
