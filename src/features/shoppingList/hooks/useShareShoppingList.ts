import { useListShareWrite } from '#features/shoppingList/offline/listShareWrite';

/** Open a list to its share code, or close it again; the feed brings the list's new sharing. */
export function useShareShoppingList() {
  return { setListPublic: useListShareWrite() };
}
