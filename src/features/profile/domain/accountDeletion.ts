/** What keeps an account from being deleted; the server may add a kind this build predates. */
export type DeletionBlockerType = 'HOME_OWNERSHIP' | 'OTHER' | 'SHOPPING_LIST';

/** Something the person owns that others still use, named as the server names it. */
export interface DeletionBlocker {
  readonly type: DeletionBlockerType;
  readonly resourceId: string;
  readonly resourceName: string;
  /** The count the reason states, when its kind carries one. */
  readonly memberCount: number | null;
  readonly collaboratorCount: number | null;
}
