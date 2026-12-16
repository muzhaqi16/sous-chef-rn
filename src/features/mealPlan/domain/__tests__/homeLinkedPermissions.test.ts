import { MembershipRole } from '#graphql/generated/schemaTypes';
import {
  mapRoleToPermissionLevel,
  getPermissionLevel,
  canEdit,
  canDelete,
  canView,
  type PermissionLevel,
} from '#features/mealPlan/domain/homeLinkedPermissions';

describe('homeLinkedPermissions', () => {
  describe('mapRoleToPermissionLevel', () => {
    it.each<[MembershipRole, PermissionLevel]>([
      [MembershipRole.Owner, 'owner'],
      [MembershipRole.Admin, 'admin'],
      [MembershipRole.Member, 'editor'],
      [MembershipRole.Guest, 'viewer'],
    ])('maps %s → %s', (role, expected) => {
      expect(mapRoleToPermissionLevel(role)).toBe(expected);
    });
  });

  describe('getPermissionLevel', () => {
    it('returns owner for personal resources (no homeId)', () => {
      expect(getPermissionLevel({}, false, null)).toBe('owner');
      expect(getPermissionLevel({ homeId: null }, false, null)).toBe('owner');
    });

    it('returns owner when user is the creator of a home resource', () => {
      expect(getPermissionLevel({ homeId: 'h1' }, true, null)).toBe('owner');
    });

    it.each<[MembershipRole, PermissionLevel]>([
      [MembershipRole.Owner, 'owner'],
      [MembershipRole.Admin, 'admin'],
      [MembershipRole.Member, 'editor'],
      [MembershipRole.Guest, 'viewer'],
    ])('gives a %s of the home %s', (role, expected) => {
      expect(getPermissionLevel({ homeId: 'h1' }, false, role)).toBe(expected);
    });

    it('returns none when no membership exists', () => {
      expect(getPermissionLevel({ homeId: 'h1' }, false, null)).toBe('none');
      expect(getPermissionLevel({ homeId: 'h1' }, false, undefined)).toBe(
        'none',
      );
    });
  });

  describe('canEdit', () => {
    it.each<[PermissionLevel, boolean]>([
      ['owner', true],
      ['admin', true],
      ['editor', true],
      ['viewer', false],
      ['none', false],
    ])('%s → %s', (level, expected) => {
      expect(canEdit(level)).toBe(expected);
    });
  });

  describe('canDelete', () => {
    it.each<[PermissionLevel, boolean]>([
      ['owner', true],
      ['admin', true],
      ['editor', false],
      ['viewer', false],
      ['none', false],
    ])('%s → %s', (level, expected) => {
      expect(canDelete(level)).toBe(expected);
    });
  });

  describe('canView', () => {
    it.each<[PermissionLevel, boolean]>([
      ['owner', true],
      ['admin', true],
      ['editor', true],
      ['viewer', true],
      ['none', false],
    ])('%s → %s', (level, expected) => {
      expect(canView(level)).toBe(expected);
    });
  });
});
