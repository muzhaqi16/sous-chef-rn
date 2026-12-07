import type { Pantry } from '#entities/pantryItem/domain/pantry';

/** A household whose people share its pantries, lists and plans. */
export interface Home {
  readonly id: string;
  readonly name: string;
}

/** What a home is for: a household, one person's own, a holiday place. */
export type HomeType =
  | 'BOAT'
  | 'HOUSEHOLD'
  | 'OFFICE'
  | 'OTHER'
  | 'PERSONAL'
  | 'VACATION';

/** What a new home starts with; its create mints the id. */
export interface NewHome {
  readonly name: string;
  readonly description?: string;
  readonly type?: HomeType;
  readonly isPublic?: boolean;
  /** Opens its join code at once, which needs a verified email. */
  readonly allowJoinCode?: boolean;
  readonly tags?: readonly string[];
}

/** What a home's settings change: its name, and whether its join code admits anyone. */
export type HomeChanges = {
  readonly name?: string;
  readonly allowJoinCode?: boolean;
};

/** A member's standing in a home, from its owner down to a guest. */
export type MembershipRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'GUEST';

/** Every role, owner first. */
export const MEMBERSHIP_ROLES: readonly MembershipRole[] = [
  'OWNER',
  'ADMIN',
  'MEMBER',
  'GUEST',
];

/** Whether a membership is in force, or how it ended. */
export type MembershipStatus = 'ACTIVE' | 'LEFT' | 'REMOVED' | 'SUSPENDED';

/** What a membership grants in the home beyond its role. */
export type MemberPermission =
  | 'canViewPantry'
  | 'canAddItems'
  | 'canRemoveItems'
  | 'canEditPantry'
  | 'canInviteOthers'
  | 'canManageHome';

/** A person's membership of a home: their role, what it grants, who they are. */
export interface HomeMember
  extends Readonly<Record<MemberPermission, boolean>> {
  /** The membership's id; `userId` is the person's. */
  readonly id: string;
  readonly homeId: string;
  readonly userId: string;
  readonly role: MembershipRole;
  /** The name the home shows for them; null when none is set anywhere. */
  readonly displayName: string | null;
  /** Whether the home sees their dietary restrictions. */
  readonly sharesDietaryNeeds: boolean;
  readonly user: {
    readonly id: string;
    /** Readable by anyone sharing a home with them. */
    readonly displayName: string | null;
    readonly profile: { readonly displayName: string | null } | null;
  };
}

/** What a manager changes on a member: their role, and what it grants. */
export type MembershipChanges = Partial<
  Pick<HomeMember, 'role' | MemberPermission>
>;

/** One of the person's homes, as their list of homes shows it. */
export interface HomeListing extends Home {
  /** The account's default home. */
  readonly isDefault: boolean;
  /** The viewer's own membership. */
  readonly myMembership: HomeMember | null;
  /** Its pantries the device holds, by name. */
  readonly pantries: readonly Pantry[];
  /** Every pantry the person reaches is held, so one missing is gone. */
  readonly pantriesComplete: boolean;
  readonly memberCount: number;
}
