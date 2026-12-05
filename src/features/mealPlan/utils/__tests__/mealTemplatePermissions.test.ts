import { MembershipRole } from '#graphql/generated/schemaTypes';
import { getMealTemplatePermissions } from '../mealTemplatePermissions';

const homeTemplate = (creatorId = 'creator') => ({
  homeId: 'home-1',
  user: { id: creatorId },
});

describe('getMealTemplatePermissions', () => {
  it('gives the owner of a personal template every action', () => {
    expect(
      getMealTemplatePermissions(
        { homeId: null, user: { id: 'u1' } },
        'u1',
        null,
      ),
    ).toEqual({ canEdit: true, canDelete: true, canDuplicate: true });
  });

  it('gives a home template creator every action whatever their role', () => {
    expect(
      getMealTemplatePermissions(
        homeTemplate('u1'),
        'u1',
        MembershipRole.Guest,
      ),
    ).toEqual({ canEdit: true, canDelete: true, canDuplicate: true });
  });

  // Delete floors at ADMIN, as for a meal plan: EDIT is not enough.
  it('lets a home MEMBER edit but not delete', () => {
    expect(
      getMealTemplatePermissions(homeTemplate(), 'u1', MembershipRole.Member),
    ).toEqual({ canEdit: true, canDelete: false, canDuplicate: true });
  });

  it('lets a home ADMIN delete', () => {
    expect(
      getMealTemplatePermissions(homeTemplate(), 'u1', MembershipRole.Admin),
    ).toEqual({ canEdit: true, canDelete: true, canDuplicate: true });
  });

  it('lets a home GUEST only duplicate', () => {
    expect(
      getMealTemplatePermissions(homeTemplate(), 'u1', MembershipRole.Guest),
    ).toEqual({ canEdit: false, canDelete: false, canDuplicate: true });
  });

  it('offers nothing on a home template without a membership', () => {
    expect(getMealTemplatePermissions(homeTemplate(), 'u1', null)).toEqual({
      canEdit: false,
      canDelete: false,
      canDuplicate: false,
    });
  });
});
