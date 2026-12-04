import type { useFragment } from '@apollo/client/react';
import {
  definitionOf,
  picked,
  useHeldRowFragment,
  type RowFragmentOptions,
} from '#replica/useRowFragment';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { useListLine } from './useListLine';

/** A list line read by its own fragment; see `useHeldRowFragment`. */
export const useLineFragment = <TData>(
  options: RowFragmentOptions<TData>,
): useFragment.Result<TData> =>
  useHeldRowFragment(SHOPPING_LIST_ITEM_TABLE, options);

/** A list read by its own fragment; see `useHeldRowFragment`. */
export const useListFragment = <TData>(
  options: RowFragmentOptions<TData>,
): useFragment.Result<TData> =>
  useHeldRowFragment(SHOPPING_LIST_TABLE, options);

/**
 * What the line's row holds of a fragment wider than it (a detail screen's),
 * as a partial read: the rest is left out, never read as null. Null with no
 * such line held.
 */
export function useLinePartial<TData>({
  fragment,
  fragmentName,
  id,
}: RowFragmentOptions<TData>):
  | Extract<useFragment.Result<TData>, { complete: false }>['data']
  | null {
  const line = useListLine(id);
  const definition = definitionOf(fragment, fragmentName);
  if (!line || !definition) return null;
  // Picked by the fragment's own selection, so it is the fragment's shape.
  return picked(
    definition.selectionSet,
    { ...line, __typename: 'ShoppingListItem' },
    'omit',
  ) as Extract<useFragment.Result<TData>, { complete: false }>['data'];
}
