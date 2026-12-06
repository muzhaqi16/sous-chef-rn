import type { MembershipRole } from '#graphql/generated/schemaTypes';
import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import {
  getPermissionLevel,
  canEdit,
  canDelete,
  canView,
} from '#features/mealPlan/utils/homeLinkedPermissions';

export interface MealPlanPermissions {
  canEdit: boolean;
  canDelete: boolean;
  canDuplicate: boolean;
  canGenerateShoppingList: boolean;
  canSaveAsTemplate: boolean;
}

/**
 * Keys off the plan's owner, whom the API resolves OWNER from, never its
 * creator, who is shown by name and can be someone else.
 */
export function isMealPlanOwner(
  mealPlan: Pick<MealPlan, 'ownerId'>,
  userId?: string,
): boolean {
  return !!userId && mealPlan.ownerId === userId;
}

/** Via the shared HomeLinkedResource model: MEMBER edits but cannot delete. */
export function getMealPlanPermissions(
  mealPlan: Pick<MealPlan, 'homeId' | 'ownerId'>,
  userId: string | undefined,
  homeRole: MembershipRole | null | undefined,
): MealPlanPermissions {
  const level = getPermissionLevel(
    mealPlan,
    isMealPlanOwner(mealPlan, userId),
    homeRole,
  );

  return {
    canEdit: canEdit(level),
    canDelete: canDelete(level),
    canDuplicate: canEdit(level),
    canGenerateShoppingList: canView(level),
    canSaveAsTemplate: canEdit(level),
  };
}
