/**
 * The plan's latest writes: each takes ids and values, and states as its lock
 * the version of the row the device holds as it sends.
 */
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import {
  awaitsServer,
  settleMutation,
  type SettleOptions,
} from '#apollo/utils/settleMutation';
import type { MealPlan } from '#entities/mealPlan/domain/mealPlan';
import { useTranslation } from '#i18n';
import { updateMealPlanItemWrite, updateMealPlanWrite } from './localWrites';
import { heldMealPlan, heldPlanMeal } from './useRowMealPlans';
import type { EntityKey, Typename } from '#apollo/utils/entityKey';

/** A write on a row the device holds no version of: it fails unsent. */
export const unread = (typename: Typename, settle: SettleOptions) =>
  settleMutation(
    () => Promise.reject(new UnreadVersionError(typename)),
    settle,
  );

type MealPlanChanges = Pick<MealPlan, 'dietaryProfileId'>;

/** A plan's settings. A save made elsewhere since is refused, not overwritten. */
export function useUpdateMealPlan() {
  const { t } = useTranslation('mealPlan');
  const settle: WriteSettle = { fallback: t('errors.saveFailed') };
  const update = useLocalWrite(updateMealPlanWrite, settle);

  /** Resolves whether the change stands or waits to be sent. */
  const updatePlan = async (
    id: string,
    { dietaryProfileId }: MealPlanChanges,
  ): Promise<boolean> => {
    const plan = heldMealPlan(id);
    if (!plan) {
      await unread('MealPlan', {
        ...settle,
        document: updateMealPlanWrite.document,
      });
      return false;
    }
    const settled = await update.send(
      { input: { id, version: plan.version, dietaryProfileId } },
      {
        entity: { __typename: 'MealPlan', id },
        fields: {
          dietaryProfile: dietaryProfileId
            ? ({
                __typename: 'DietaryProfile',
                id: dietaryProfileId,
              } satisfies EntityKey)
            : null,
          updatedAt: new Date().toISOString(),
        },
      },
    );
    return settled.status !== 'failed';
  };

  return { updatePlan };
}

/** What a cook states beside the meal it completes. */
export interface CookedMeal {
  readonly shouldDeductFromPantry?: boolean;
  readonly servings?: number;
  readonly notes?: string;
}

/** A completion that stands. */
export interface Completion {
  readonly completed: boolean;
  /** Waiting to be sent: the server has drawn nothing from the pantry yet. */
  readonly queued: boolean;
  /** A recipe meal completed with its ingredients drawn from the pantry. */
  readonly deducts: boolean;
}

/**
 * Completes an open meal or reopens a completed one. Its version is the
 * once-only guard: of two completions sent at one version one lands and the
 * other is a VERSION_CONFLICT, so the pantry is drawn once.
 */
export function usePlannedMealCompletion() {
  const { t } = useTranslation('mealPlan');
  const settle: WriteSettle = {
    fallback: t('toasts.mealUpdateFailed'),
    present: 'toast',
  };
  const update = useLocalWrite(updateMealPlanItemWrite, settle);

  /** Resolves to the completion that stands; null when it was refused. */
  const toggleCompletion = async (
    id: string,
    { shouldDeductFromPantry, servings, notes }: CookedMeal = {},
  ): Promise<Completion | null> => {
    const meal = heldPlanMeal(id);
    if (!meal) {
      await unread('MealPlanItem', {
        ...settle,
        document: updateMealPlanItemWrite.document,
      });
      return null;
    }
    const completed = !meal.isCompleted;
    const completedAt = completed ? new Date().toISOString() : null;
    const settled = await update.send(
      {
        input: {
          id,
          version: meal.version,
          isCompleted: completed,
          completedAt,
          ...(completed &&
            shouldDeductFromPantry != null && {
              shouldDeductFromPantry,
            }),
          ...(completed && servings != null && { servings }),
          ...(completed && notes != null && { notes }),
        },
      },
      {
        entity: { __typename: 'MealPlanItem', id },
        fields: { isCompleted: completed, completedAt, servings, notes },
        ofId: meal.mealPlanId,
      },
    );
    if (settled.status === 'failed') return null;
    return {
      completed,
      queued: awaitsServer(settled),
      // Only the server picks the stacks: with none to ask, nothing is drawn.
      deducts:
        completed &&
        !!meal.recipe &&
        !!shouldDeductFromPantry &&
        (settled.status !== 'queued' || awaitsServer(settled)),
    };
  };

  return { toggleCompletion };
}
