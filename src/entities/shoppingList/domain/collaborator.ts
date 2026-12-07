/** What someone a list is shared with may do there, as the server names it. */
export type CollaboratorRole =
  | 'ADMIN'
  | 'CONTRIBUTOR'
  | 'EDITOR'
  | 'OWNER'
  | 'SHOPPER'
  | 'VIEWER';

export const COLLABORATOR_ROLES: readonly CollaboratorRole[] = [
  'ADMIN',
  'CONTRIBUTOR',
  'EDITOR',
  'OWNER',
  'SHOPPER',
  'VIEWER',
];

/** Where a share stands: invited, taken up, or ended. */
export type CollaboratorStatus = 'ACTIVE' | 'PENDING' | 'REMOVED';
