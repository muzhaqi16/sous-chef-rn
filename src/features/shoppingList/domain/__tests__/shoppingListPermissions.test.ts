import {
  CollaboratorRole,
  MembershipRole,
  CollaboratorStatus,
} from '#graphql/generated/schemaTypes';
import {
  canDeleteShoppingList,
  getInvitableCollaboratorRoles,
  getShoppingListPermissions,
  getShoppingListPermissionsWithOwner,
  mayPutAway,
  type CollaboratorInviter,
} from '#features/shoppingList/domain/shoppingListPermissions';

const FULL = {
  canAddItems: true,
  canRemoveItems: true,
  canEditItems: true,
  canMarkPurchased: true,
  canEditList: true,
};

const NONE = {
  canAddItems: false,
  canRemoveItems: false,
  canEditItems: false,
  canMarkPurchased: false,
  canEditList: false,
};

const GUEST_PERMS = {
  canAddItems: false,
  canRemoveItems: false,
  canEditItems: false,
  canMarkPurchased: true,
  canEditList: false,
};

const makeCollaborator = (
  userId: string,
  overrides: Record<string, unknown> = {},
) => ({
  edges: [
    {
      node: {
        collaboratorId: userId,
        collaborator: { id: userId },
        status: CollaboratorStatus.Active,
        role: CollaboratorRole.Editor,
        canEdit: true,
        canAddItems: true,
        canRemoveItems: true,
        canEditItems: true,
        canMarkPurchased: true,
        ...overrides,
      },
    },
  ],
});

describe('shoppingListPermissions', () => {
  // The id comparison behind ownership is private now; exercise it where it
  // actually decides something, which is the only place a caller can reach it.
  describe('ownership short-circuits every other permission', () => {
    it('grants full permissions to the owner', () => {
      const permissions = getShoppingListPermissionsWithOwner(
        { ownership: { userId: 'u1' } },
        'u1',
      );
      expect(permissions.canAddItems).toBe(true);
      expect(permissions.canRemoveItems).toBe(true);
      expect(permissions.canEditItems).toBe(true);
      expect(permissions.canMarkPurchased).toBe(true);
    });

    it('does not grant them to a different user', () => {
      const permissions = getShoppingListPermissionsWithOwner(
        { ownership: { userId: 'u1' } },
        'u2',
      );
      expect(permissions.canRemoveItems).toBe(false);
    });

    it('does not grant them when the viewer is anonymous', () => {
      const permissions = getShoppingListPermissionsWithOwner(
        { ownership: { userId: 'u1' } },
        undefined,
      );
      expect(permissions.canRemoveItems).toBe(false);
    });
  });

  describe('getShoppingListPermissions — home-linked lists', () => {
    it('returns no permissions when no membership provided', () => {
      const list = { homeId: 'h1' };
      expect(getShoppingListPermissions(list, 'u1')).toEqual(NONE);
    });

    it('returns guest permissions for GUEST role', () => {
      const list = { homeId: 'h1' };
      const membership = { role: MembershipRole.Guest };
      expect(getShoppingListPermissions(list, 'u1', membership)).toEqual(
        GUEST_PERMS,
      );
    });

    it.each([
      MembershipRole.Owner,
      MembershipRole.Admin,
      MembershipRole.Member,
    ])('grants a %s everything on the list', role => {
      const list = { homeId: 'h1' };
      expect(getShoppingListPermissions(list, 'u1', { role })).toEqual(FULL);
    });
  });

  describe('getShoppingListPermissions — personal lists', () => {
    it('returns collaborator permissions for matching active collaborator', () => {
      const list = {
        homeId: null,
        collaboratorsConnection: makeCollaborator('u1'),
      };
      expect(getShoppingListPermissions(list, 'u1')).toEqual(FULL);
    });

    it('returns restricted collaborator permissions', () => {
      const list = {
        homeId: null,
        collaboratorsConnection: makeCollaborator('u1', {
          canAddItems: false,
          canRemoveItems: false,
          canEditItems: false,
          canMarkPurchased: true,
        }),
      };
      const perms = getShoppingListPermissions(list, 'u1');
      expect(perms.canAddItems).toBe(false);
      expect(perms.canMarkPurchased).toBe(true);
    });

    it('lets an OWNER collaborator edit the list whatever canEdit says', () => {
      const list = {
        homeId: null,
        collaboratorsConnection: makeCollaborator('u1', {
          role: CollaboratorRole.Owner,
          canEdit: false,
        }),
      };
      expect(getShoppingListPermissions(list, 'u1').canEditList).toBe(true);
    });

    it.each([
      CollaboratorRole.Admin,
      CollaboratorRole.Editor,
      CollaboratorRole.Contributor,
      CollaboratorRole.Shopper,
      CollaboratorRole.Viewer,
    ])('lets a %s edit the list only through canEdit', role => {
      const permissionsWith = (canEdit: boolean) =>
        getShoppingListPermissions(
          {
            homeId: null,
            collaboratorsConnection: makeCollaborator('u1', {
              role,
              canEdit,
            }),
          },
          'u1',
        );
      expect(permissionsWith(true).canEditList).toBe(true);
      expect(permissionsWith(false).canEditList).toBe(false);
    });

    it('does not let item edits stand for list edits', () => {
      const list = {
        homeId: null,
        collaboratorsConnection: makeCollaborator('u1', {
          role: CollaboratorRole.Viewer,
          canEdit: false,
          canEditItems: true,
        }),
      };
      const perms = getShoppingListPermissions(list, 'u1');
      expect(perms.canEditItems).toBe(true);
      expect(perms.canEditList).toBe(false);
    });

    it('returns no permissions when no collaborator found', () => {
      const list = {
        homeId: null,
        collaboratorsConnection: makeCollaborator('other'),
      };
      expect(getShoppingListPermissions(list, 'u1')).toEqual(NONE);
    });

    it('returns no permissions when collaborator is not ACTIVE', () => {
      const list = {
        homeId: null,
        collaboratorsConnection: makeCollaborator('u1', {
          status: CollaboratorStatus.Pending,
        }),
      };
      expect(getShoppingListPermissions(list, 'u1')).toEqual(NONE);
    });

    it('returns no permissions when userId is undefined', () => {
      const list = {
        homeId: null,
        collaboratorsConnection: makeCollaborator('u1'),
      };
      expect(getShoppingListPermissions(list)).toEqual(NONE);
    });

    it('handles null edges', () => {
      const list = { homeId: null, collaboratorsConnection: { edges: null } };
      expect(getShoppingListPermissions(list, 'u1')).toEqual(NONE);
    });

    it('handles null node in edges', () => {
      const list = {
        homeId: null,
        collaboratorsConnection: { edges: [null, { node: null }] },
      };
      expect(getShoppingListPermissions(list, 'u1')).toEqual(NONE);
    });

    it('matches by collaborator.id fallback', () => {
      const list = {
        homeId: null,
        collaboratorsConnection: {
          edges: [
            {
              node: {
                collaboratorId: null,
                collaborator: { id: 'u1' },
                status: CollaboratorStatus.Active,
                role: CollaboratorRole.Editor,
                canEdit: true,
                canAddItems: true,
                canRemoveItems: true,
                canEditItems: true,
                canMarkPurchased: true,
              },
            },
          ],
        },
      };
      expect(getShoppingListPermissions(list, 'u1')).toEqual(FULL);
    });
  });

  describe('getShoppingListPermissionsWithOwner', () => {
    it('returns full permissions when user is the owner', () => {
      const list = { homeId: null, ownership: { userId: 'u1' } };
      expect(getShoppingListPermissionsWithOwner(list, 'u1')).toEqual(FULL);
    });

    it('falls back to base permissions when not the owner', () => {
      const list = {
        homeId: null,
        ownership: { userId: 'other' },
        collaboratorsConnection: makeCollaborator('u1', {
          canAddItems: false,
          canRemoveItems: false,
          canEditItems: false,
          canMarkPurchased: true,
        }),
      };
      const perms = getShoppingListPermissionsWithOwner(list, 'u1');
      expect(perms.canAddItems).toBe(false);
      expect(perms.canMarkPurchased).toBe(true);
    });

    it('returns no permissions when no ownership and no collaborator', () => {
      const list = { homeId: null, ownership: null };
      expect(getShoppingListPermissionsWithOwner(list, 'u1')).toEqual(NONE);
    });
  });
});

describe('mayPutAway', () => {
  // It takes the line off the list AND stocks a pantry.
  it.each([
    [FULL, true],
    [{ ...FULL, canRemoveItems: false }, false],
    [{ ...FULL, canEditItems: false }, false],
    [NONE, false],
  ])('needs both editing and removing: %j', (rights, may) => {
    expect(mayPutAway(rights)).toBe(may);
  });
});

describe('getInvitableCollaboratorRoles', () => {
  const ROLES = [
    CollaboratorRole.Viewer,
    CollaboratorRole.Shopper,
    CollaboratorRole.Contributor,
    CollaboratorRole.Editor,
    CollaboratorRole.Admin,
  ];
  const inviter = (
    role: CollaboratorRole,
    flags: Partial<CollaboratorInviter> = {},
  ): CollaboratorInviter => ({
    role,
    canEdit: true,
    canAddItems: true,
    canRemoveItems: true,
    canEditItems: true,
    canMarkPurchased: true,
    canInviteOthers: true,
    ...flags,
  });

  it('offers nothing without canInviteOthers', () => {
    expect(
      getInvitableCollaboratorRoles(
        inviter(CollaboratorRole.Admin, { canInviteOthers: false }),
        ROLES,
      ),
    ).toEqual([]);
  });

  it('offers at most the inviter’s own role', () => {
    expect(
      getInvitableCollaboratorRoles(inviter(CollaboratorRole.Editor), ROLES),
    ).toEqual([
      CollaboratorRole.Viewer,
      CollaboratorRole.Shopper,
      CollaboratorRole.Contributor,
      CollaboratorRole.Editor,
    ]);
  });

  // An invite of a role carries that role's flags, each of which the inviter
  // must hold.
  it('leaves out a role carrying a flag the inviter lacks', () => {
    expect(
      getInvitableCollaboratorRoles(
        inviter(CollaboratorRole.Admin, { canRemoveItems: false }),
        ROLES,
      ),
    ).toEqual([
      CollaboratorRole.Viewer,
      CollaboratorRole.Shopper,
      CollaboratorRole.Contributor,
    ]);
  });

  it('ranks SHOPPER with VIEWER', () => {
    expect(
      getInvitableCollaboratorRoles(inviter(CollaboratorRole.Viewer), ROLES),
    ).toEqual([CollaboratorRole.Viewer, CollaboratorRole.Shopper]);
  });
});

describe('canDeleteShoppingList', () => {
  it('lets the list’s owner delete it', () => {
    expect(canDeleteShoppingList(true, null)).toBe(true);
  });

  // The API's DELETE on a home's list floors at ADMIN.
  it.each([
    [MembershipRole.Owner, true],
    [MembershipRole.Admin, true],
    [MembershipRole.Member, false],
    [MembershipRole.Guest, false],
  ])('lets a home %s who does not own it delete it: %s', (role, allowed) => {
    expect(canDeleteShoppingList(false, role)).toBe(allowed);
  });
});
