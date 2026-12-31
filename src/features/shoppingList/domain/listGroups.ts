import type { ListSummary } from '#entities/shoppingList/domain/shoppingList';

/** Lists shown together: a home's, or the person's own where `homeId` is null. */
export interface ListGroup<TList> {
  readonly homeId: string | null;
  readonly homeName: string | null;
  readonly lists: readonly TList[];
}

/** The person's own lists first, then each home's, in the order they come. */
export function groupListsByHome<
  TList extends Pick<ListSummary, 'homeId' | 'home'>,
>(lists: readonly TList[]): ListGroup<TList>[] {
  const byHome = new Map<string | null, TList[]>([[null, []]]);
  for (const list of lists) {
    const { homeId } = list;
    const group = byHome.get(homeId);
    if (group) group.push(list);
    else byHome.set(homeId, [list]);
  }
  return [...byHome].flatMap(([homeId, grouped]) =>
    grouped.length > 0
      ? [{ homeId, homeName: grouped[0]?.home?.name ?? null, lists: grouped }]
      : [],
  );
}
