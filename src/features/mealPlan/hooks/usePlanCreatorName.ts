import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import { useHomeMembers } from '#features/home/hooks/useHomeMembers';
import { useUser } from '#store/useAppStore';
import { personName } from '#utils/formatters/memberFormatters';

/**
 * Who made a plan, by name: one of its home's members, or the viewer for a
 * personal one.
 */
export function usePlanCreatorName(
  plan: Pick<MealPlan, 'homeId' | 'creatorId'> | null,
) {
  const members = useHomeMembers(plan?.homeId);
  const viewer = useUser();
  if (!plan) return personName(undefined);
  const { homeId, creatorId } = plan;
  if (homeId) {
    return personName(
      [...members.values()].find(({ userId }) => userId === creatorId)?.user,
    );
  }
  return personName(viewer?.id === creatorId ? viewer : undefined);
}
