/** One suggestion, by the catalog item it suggests. */
interface Suggested {
  readonly itemId: string;
}

/** What the device knows the server would now leave out of a sheet's suggestions. */
export interface LeftOut {
  /** Held by the target list or pantry, or dismissed on its surface. */
  readonly notSuggested: ReadonlySet<string>;
  /** Added or restocked from the sheet, until the server's answer states it. */
  readonly actedOn: ReadonlySet<string>;
}

/**
 * A catalog section (Add Again, Frequently added, Popular) as the server's last
 * answer gave it, without what the device has changed since: as the server
 * does, it leaves out what the target holds and what was dismissed.
 */
export const visibleInCatalog = <TSuggested extends Suggested>(
  section: readonly TSuggested[],
  { notSuggested, actedOn }: LeftOut,
): TSuggested[] =>
  section.filter(
    ({ itemId }) => !notSuggested.has(itemId) && !actedOn.has(itemId),
  );

/**
 * An alert section (Low stock, Expiring soon): its items are held by
 * definition and can't be dismissed, so only what the sheet acted on leaves.
 */
export const visibleInAlert = <TSuggested extends Suggested>(
  section: readonly TSuggested[],
  { actedOn }: LeftOut,
): TSuggested[] => section.filter(({ itemId }) => !actedOn.has(itemId));
