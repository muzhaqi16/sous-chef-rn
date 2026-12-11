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

/** The account a share is with, as far as the list's people may read it. */
export interface CollaboratorPerson {
  readonly id: string;
  readonly email: string | null;
  /** Shared with the list's people even when the profile is private. */
  readonly displayName: string | null;
  readonly profile: {
    readonly id: string;
    readonly displayName: string | null;
    readonly avatar: string | null;
  } | null;
}

/** Someone a list is shared with, and what they may do on it. */
export interface ListCollaborator {
  readonly id: string;
  /** The address invited; the account may not exist yet. */
  readonly email: string | null;
  readonly role: CollaboratorRole;
  readonly status: CollaboratorStatus;
  readonly collaboratorId: string | null;
  readonly canEdit: boolean;
  readonly canAddItems: boolean;
  readonly canRemoveItems: boolean;
  readonly canEditItems: boolean;
  readonly canMarkPurchased: boolean;
  readonly canInviteOthers: boolean;
  readonly invitedAt: string;
  readonly collaborator: CollaboratorPerson | null;
}

/** An owner of a list: the account that made it, or one it was handed to. */
export interface ListOwnership {
  readonly id: string;
  readonly userId: string;
  readonly user: CollaboratorPerson;
}
