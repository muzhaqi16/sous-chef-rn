import type { MembershipRole } from '#graphql/generated/schemaTypes';
import type { MealTemplate } from '#entities/mealPlan/domain/mealTemplate';
import {
  canDelete,
  canEdit,
  canView,
  getPermissionLevel,
} from '#features/mealPlan/utils/homeLinkedPermissions';

export interface MealTemplatePermissions {
  canEdit: boolean;
  canDelete: boolean;
  canDuplicate: boolean;
}

/**
 * Mirrors the API, as for a meal plan: a home MEMBER edits, deleting takes
 * the creator or the home's OWNER/ADMIN, and duplicating needs only VIEW.
 */
export function getMealTemplatePermissions(
  template: Pick<MealTemplate, 'homeId' | 'ownerId'>,
  userId: string | undefined,
  homeRole: MembershipRole | null | undefined,
): MealTemplatePermissions {
  const isCreator = !!userId && template.ownerId === userId;
  const level = getPermissionLevel(template, isCreator, homeRole);

  return {
    canEdit: canEdit(level),
    canDelete: canDelete(level),
    canDuplicate: canView(level),
  };
}
