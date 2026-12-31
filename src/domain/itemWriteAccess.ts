interface ItemWriteAccess {
  canEdit?: boolean | null;
  canSuggest?: boolean | null;
}

/**
 * Only the viewer's own private item is written directly: a PUBLIC item
 * (`canSuggest`) is only suggested to, even when `canEdit` says admin, since
 * catalog administration belongs to the admin app.
 */
export const writesItemDirectly = (item: ItemWriteAccess): boolean =>
  item.canEdit === true && item.canSuggest !== true;

/** Neither edited nor suggested to: a private item the viewer doesn't own. */
export const isReadOnlyItem = (item: ItemWriteAccess): boolean =>
  !item.canEdit && !item.canSuggest;
