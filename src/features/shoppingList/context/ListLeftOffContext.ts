import type { ComponentType, ReactElement } from 'react';
import { createValueContext } from '#hooks/utils/createValueContext';

interface ListLeftOffProps {
  listId: string;
  /** The list's lines still to buy. */
  toBuyIds: readonly string[];
  /** Why this person cannot add to the list, which a tap on an add says. */
  addDisabledReason?: string;
}

/** The food left off a list made from a plan: the plan's, a later feature. */
export type ListLeftOffSource = ComponentType<ListLeftOffProps>;

/** Draws it as the last row of what is to buy. */
export const ListLeftOffContext =
  createValueContext<(props: ListLeftOffProps) => ReactElement>(
    'ListLeftOffContext',
  );
