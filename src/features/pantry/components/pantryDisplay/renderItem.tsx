import React from 'react';
import type { ListRenderItemInfo } from '@shopify/flash-list';
import { PresenceRow } from '#components/atoms/PresenceRow';
import { PantryItemCard } from '../PantryItemCard';
import type { PantryListItemNode } from '#features/pantry/hooks/usePantryQuery';

/** A stack as the pantry list holds it; each cell reads its own row by id. */
export type PantryListNode = PantryListItemNode;

/**
 * Module scope so its identity never changes: `ViewHolder` in flash-list 2.3.2
 * memo-compares `renderItem` by reference, so an inline renderer re-renders
 * every mounted cell when anything it closes over changes. Each leaf owns its
 * cache subscription via useFragment.
 */
export const renderItem = ({ item }: ListRenderItemInfo<PantryListNode>) => (
  <PresenceRow rowKey={item.id}>
    <PantryItemCard pantryItemId={item.id} />
  </PresenceRow>
);

export const pantryListKeyExtractor = (item: PantryListNode) => item.id;
