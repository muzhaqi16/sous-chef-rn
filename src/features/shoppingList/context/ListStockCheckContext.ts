import type { ComponentType, ReactElement, ReactNode } from 'react';
import { createValueContext } from '#hooks/utils/createValueContext';

interface ListStockCheckProps {
  listId: string | null;
  /** The list's lines still to buy. */
  toBuyIds: readonly string[];
  /** Nothing covers the list, so an offer on it is seen. */
  inView: boolean;
  children: (card: ReactElement | null) => ReactNode;
}

/**
 * Renders its children with the card that offers to check food the list may
 * not need, or null: the plan's, a later feature.
 */
export type ListStockCheckSource = ComponentType<ListStockCheckProps>;

export const ListStockCheckContext = createValueContext<
  (props: ListStockCheckProps) => ReactElement
>('ListStockCheckContext');
