import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import { MembershipRole } from '#graphql/generated/schemaTypes';
import {
  isMealPlanOwner,
  getMealPlanPermissions,
} from '../mealPlanPermissions';

const FULL = {
  canEdit: true,
  canDelete: true,
  canDuplicate: true,
  canGenerateShoppingList: true,
  canSaveAsTemplate: true,
};

const NONE = {
  canEdit: false,
  canDelete: false,
  canDuplicate: false,
  canGenerateShoppingList: false,
  canSaveAsTemplate: false,
};

const EDITOR = {
  canEdit: true,
  canDelete: false,
  canDuplicate: true,
  canGenerateShoppingList: true,
  canSaveAsTemplate: true,
};

const VIEWER = {
  canEdit: false,
  canDelete: false,
  canDuplicate: false,
  canGenerateShoppingList: true,
  canSaveAsTemplate: false,
};

/** A plan in `h1` that the viewer, `u2`, does not own. */
const HOME_PLAN = { homeId: 'h1', ownerId: 'u1' };

describe('mealPlanPermissions', () => {
  describe('isMealPlanOwner', () => {
    it('returns true when userId matches the owner', () => {
      expect(isMealPlanOwner({ ownerId: 'u1' }, 'u1')).toBe(true);
    });

    it('returns false when userId does not match', () => {
      expect(isMealPlanOwner({ ownerId: 'u1' }, 'u2')).toBe(false);
    });

    it('returns false when userId is undefined', () => {
      expect(isMealPlanOwner({ ownerId: 'u1' })).toBe(false);
    });

    it('keys off the owner, not the creator', () => {
      // A home plan whose creator is not its owner.
      const plan: Pick<MealPlan, 'ownerId' | 'creatorId'> = {
        ownerId: 'owner',
        creatorId: 'creator',
      };
      expect(isMealPlanOwner(plan, 'creator')).toBe(false);
      expect(isMealPlanOwner(plan, 'owner')).toBe(true);
    });
  });

  describe('getMealPlanPermissions', () => {
    it('returns full permissions for personal plans', () => {
      const personal = { homeId: null, ownerId: 'u9' };
      expect(getMealPlanPermissions(personal, 'u1', null)).toEqual(FULL);
      expect(getMealPlanPermissions(personal, undefined, null)).toEqual(FULL);
    });

    it('returns full permissions when user is the owner of a home plan', () => {
      const plan = { homeId: 'h1', ownerId: 'u1' };
      expect(getMealPlanPermissions(plan, 'u1', null)).toEqual(FULL);
    });

    it('does not grant owner permissions to the creator when they are not the owner', () => {
      const plan: Pick<MealPlan, 'homeId' | 'ownerId' | 'creatorId'> = {
        homeId: 'h1',
        ownerId: 'owner',
        creatorId: 'creator',
      };
      // Creator is only a GUEST member → viewer, not owner.
      expect(
        getMealPlanPermissions(plan, 'creator', MembershipRole.Guest),
      ).toEqual(VIEWER);
    });

    it('returns no permissions when the viewer is not in the plan home', () => {
      expect(getMealPlanPermissions(HOME_PLAN, 'u2', null)).toEqual(NONE);
    });

    it('returns viewer permissions for GUEST role', () => {
      expect(
        getMealPlanPermissions(HOME_PLAN, 'u2', MembershipRole.Guest),
      ).toEqual(VIEWER);
    });

    it.each([MembershipRole.Owner, MembershipRole.Admin])(
      'returns full permissions for %s role',
      role => {
        expect(getMealPlanPermissions(HOME_PLAN, 'u2', role)).toEqual(FULL);
      },
    );

    it('returns editor permissions (no delete) for MEMBER role', () => {
      expect(
        getMealPlanPermissions(HOME_PLAN, 'u2', MembershipRole.Member),
      ).toEqual(EDITOR);
    });
  });
});
