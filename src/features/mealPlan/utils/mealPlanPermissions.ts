import type { MembershipRole } from '#graphql/generated/schemaTypes';
import {
  getPermissionLevel,
  canEdit,
  canDelete,
  canView,
  type HomeLinkedResource,
} from '#features/mealPlan/utils/homeLinkedPermissions';

export interface MealPlanPermissions {
  canEdit: boolean;
  canDelete: boolean;
  canDuplicate: boolean;
  canGenerateShoppingList: boolean;
  canSaveAsTemplate: boolean;
}

/**
 * Owner identity is the plan's `user` — the field the API resolves OWNER from —
 * NOT `createdBy`, which is display-only and can differ from the owner.
 */
interface MealPlanData extends HomeLinkedResource {
  user?: { id: string } | null;
}

/** Keys off `mealPlan.user.id`; `createdBy` would be the wrong owner. */
export function isMealPlanOwner(
  mealPlan: MealPlanData,
  userId?: string,
): boolean {
  return !!mealPlan.user?.id && !!userId && mealPlan.user.id === userId;
}

/** Via the shared HomeLinkedResource model: MEMBER edits but cannot delete. */
export function getMealPlanPermissions(
  mealPlan: MealPlanData,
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
