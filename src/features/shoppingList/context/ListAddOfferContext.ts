import type { ComponentType, ReactNode } from 'react';
import { createValueContext } from '#hooks/utils/createValueContext';
import type { ToastOptions } from '#platform/presenters';

/** A catalog item just put on a list. */
interface ListedFood {
  readonly listId: string;
  readonly itemId: string;
  readonly name: string;
}

/** What the toast that confirms an add says and offers besides, if anything. */
export type ListAddOffer = (
  food: ListedFood,
) => Pick<ToastOptions, 'action' | 'detail'> | undefined;

/** Renders its children with the offer: the pantry's, a later feature. */
export type ListAddOfferSource = ComponentType<{
  children: (offer: ListAddOffer) => ReactNode;
}>;

/** For the add sheet; none in store mode, where the food is being bought. */
export const ListAddOfferContext = createValueContext<ListAddOffer>(
  'ListAddOfferContext',
);
