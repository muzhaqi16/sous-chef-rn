import { useState } from 'react';
import { fromDateKey, type DaySpan } from '#domain/dateKey';
import { startingServings } from '#domain/servings';
import type {
  MealReference,
  MealType,
} from '#entities/mealPlan/domain/mealPlan';
import {
  acceptedWeek,
  plansToMake,
} from '#features/mealPlan/domain/acceptedWeek';
import {
  pickDinner,
  proposeWeek,
  swapDinner,
  type DinnerWeek,
  type PlannerAnswers,
  type WeekBasis,
} from '#features/mealPlan/domain/dinnerWeek';
import {
  canEdit,
  getPermissionLevel,
} from '#features/mealPlan/domain/homeLinkedPermissions';
import { getMealPlanPermissions } from '#features/mealPlan/domain/mealPlanPermissions';
import { useDinnersAround } from '#features/mealPlan/hooks/useDinnersAround';
import { useGenerateShoppingList } from '#features/mealPlan/hooks/useGenerateShoppingList';
import {
  useScreenedWeek,
  type Verdicts,
} from '#features/mealPlan/hooks/useScreenedWeek';
import { useMealPlanCopies } from '#features/mealPlan/offline/mealPlanCopies';
import {
  filledNightsNow,
  mainKindIdNow,
} from '#features/mealPlan/offline/plannedDinners';
import { savedDinnersNow } from '#features/mealPlan/offline/savedDinners';
import { useSuggestedDinners } from '#features/mealPlan/offline/suggestedDinners';
import { useViewerMembership } from '#features/home/hooks/useViewerMembership';
import { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import { useDismissRecipe } from '#entities/recipe/recipeDismissalData';
import { useDataState } from '#hooks/app/useDataState';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useTranslation } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { recordPlannedWeek } from '#store/accessors';
import {
  useIsApiUnavailable,
  useUsesWithoutAccount,
  useSelectedPantryId,
  useSetSelectedMealPlanId,
  useUserId,
} from '#store/useAppStore';
import { formatDateRange } from '#utils/formatters/date';
import { generateEntityId } from '#utils/generateEntityId';

/** How many to cook for when nobody has said. */
const DEFAULT_PEOPLE = 2;

/** The times offered, beside the person's own. */
const TIMES = [20, 30, 45, 60];

/** A week on screen, with the answers and the reads it was chosen from. */
interface Proposal {
  readonly week: DinnerWeek;
  readonly basis: WeekBasis;
  readonly answers: PlannerAnswers;
  /** What the server found in the ingredients of each dinner considered. */
  readonly verdicts: Verdicts;
  /** The server's suggestions could not be read, so only saved recipes were chosen from. */
  readonly savedOnly: boolean;
}

/**
 * A week of dinners, the days left in the week holding `weekOf`: the answers it
 * starts from, the proposal, and putting it on the plan. Until it is accepted
 * it lives here and nothing is written.
 */
export function useWeekPlanner(weekOf?: string) {
  const { t } = useTranslation('mealPlan');
  const userId = useUserId() ?? null;
  const pantryId = useSelectedPantryId() ?? null;
  const offline = useIsApiUnavailable();
  const withoutAccount = useUsesWithoutAccount();
  const setSelectedMealPlanId = useSetSelectedMealPlanId();
  const { held, today, homeId, plans, dinners, days, daysPlanned } =
    useDinnersAround(weekOf);
  const homeRole = useViewerMembership(homeId)?.role;
  const { profile, updateDietaryProfile } = useDietaryProfile();
  const { addWeek } = useMealPlanCopies();
  const { generateShoppingList } = useGenerateShoppingList(null);
  const { restrictions, chooseScreened } = useScreenedWeek(homeId);
  const { dismiss: dismissRecipe } = useDismissRecipe({
    dismissFailed: t('weekPlanner.notForMeFailed'),
    undoFailed: t('weekPlanner.notForMeUndoFailed'),
  });
  const readSuggested = useSuggestedDinners();
  const suggests = useFeatureFlag('pantrySuggestions');
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [choosing, setChoosing] = useState<'week' | { day: string } | null>(
    null,
  );
  const [accepting, setAccepting] = useState<'list' | 'plan' | null>(null);

  const maxMinutes = profile?.maxCookTimeMinutes ?? null;
  const startingAnswers: PlannerAnswers = {
    nights: days.filter(day => !daysPlanned.includes(day)),
    people: startingServings(profile?.cooksFor, DEFAULT_PEOPLE),
    maxMinutes,
  };

  /** A week for the answers, once its dinners' ingredients are read. */
  const propose = async (answers: PlannerAnswers) => {
    if (!userId) return;
    setChoosing('week');
    const saved = savedDinnersNow({ userId, pantryId, restrictions, today });
    const suggested =
      offline || !suggests
        ? null
        : await readSuggested({ userId, homeId, today });
    const basis: WeekBasis = {
      candidates: [...saved, ...(suggested ?? [])],
      planned: filledNightsNow(dinners),
      maxMinutes: answers.maxMinutes,
      today,
    };
    const previous = proposal?.week ?? null;
    const chosen = await chooseScreened(
      screened => proposeWeek(answers.nights, screened, previous),
      basis,
      new Map(),
    );
    setProposal({
      ...chosen,
      basis,
      answers,
      // Where no suggestions are expected, none are missing.
      savedOnly: suggested === null && suggests && !withoutAccount,
    });
    setChoosing(null);
  };

  const swap = async (day: string) => {
    if (!proposal) return;
    const { week, basis, verdicts } = proposal;
    setChoosing({ day });
    const chosen = await chooseScreened(
      screened => swapDinner(week, day, screened),
      basis,
      verdicts,
    );
    const swapped = chosen.week.nights.find(night => night.day === day);
    // Another night may have been picked by hand meanwhile.
    setProposal(
      current =>
        current && {
          ...current,
          verdicts: chosen.verdicts,
          week: {
            ...chosen.week,
            nights: current.week.nights.map(night =>
              night.day === day && swapped ? swapped : night,
            ),
          },
        },
    );
    setChoosing(null);
  };

  /** Keeps the night's recipe out of the person's suggestions and plans, and swaps it. */
  const notForMe = (day: string) => {
    const night = proposal?.week.nights.find(each => each.day === day);
    if (night?.kind !== 'proposed') return;
    const { recipe } = night.dinner;
    const undo = dismissRecipe(recipe.id);
    if (undo) {
      toastService.success(
        t('weekPlanner.notForMeDone', { name: recipe.name }),
        {
          action: {
            label: t('labels.undo'),
            onPress: () => {
              void undo();
            },
          },
        },
      );
    }
    void swap(day);
  };

  const pick = (day: string, meal: MealReference, mealType: MealType) => {
    const mainKindId = 'recipeId' in meal ? mainKindIdNow(meal.recipeId) : null;
    setProposal(
      current =>
        current && {
          ...current,
          week: pickDinner(current.week, day, { meal, mealType, mainKindId }),
        },
    );
  };

  /** Keeps on the profile each answer it does not state yet. */
  const keepAnswers = (answers: PlannerAnswers) => {
    const changes = {
      ...(profile?.cooksFor == null && { cooksFor: answers.people }),
      ...(maxMinutes === null &&
        answers.maxMinutes !== null && {
          maxCookTimeMinutes: answers.maxMinutes,
        }),
    };
    if (Object.keys(changes).length > 0) void updateDietaryProfile(changes);
  };

  /** The plans the person may add to; a day none covers gets a new one. */
  const plansToFill = plans.filter(
    plan => getMealPlanPermissions(plan, userId ?? undefined, homeRole).canEdit,
  );

  const namedFor = ({ startsOn, endsOn }: DaySpan) =>
    t('weekPlanner.planName', {
      dates: formatDateRange(fromDateKey(startsOn), fromDateKey(endsOn)),
    });

  const add = async (
    { week, answers, basis }: Proposal,
    withList: boolean,
  ): Promise<'list' | 'plan' | null> => {
    const { newPlans, meals } = acceptedWeek(week.nights, {
      plans: plansToFill,
      today: basis.today,
      servings: answers.people,
      homeId:
        homeRole && canEdit(getPermissionLevel({ homeId }, false, homeRole))
          ? homeId
          : null,
      nameOf: namedFor,
      mintId: generateEntityId,
    });
    const [first] = meals;
    const last = meals[meals.length - 1];
    if (!first || !last) return null;

    const added = await addWeek({ newPlans, meals });
    if (added.status === 'failed') return null;
    keepAnswers(answers);
    setSelectedMealPlanId(first.mealPlanId);

    const landed = new Set(added.landed);
    const weeksPlanned = userId ? recordPlannedWeek(userId) : 0;
    Telemetry.trackEvent('week_planned', {
      nights: week.nights.length,
      dinners: landed.size,
      saved_dinners: week.nights.filter(
        night => night.kind === 'proposed' && night.dinner.isSaved,
      ).length,
      swaps: week.swaps,
      is_first_week: weeksPlanned === 1,
    });
    const list =
      withList && landed.size > 0
        ? await generateShoppingList({
            mealPlanIds: [...new Set(meals.map(meal => meal.mealPlanId))],
            mealIds: landed,
            name: namedFor({
              startsOn: first.plannedOn,
              endsOn: last.plannedOn,
            }),
          })
        : null;
    if (list) {
      Telemetry.trackEvent('week_list_made', {
        dinners: landed.size,
        lines: list.lineCount,
      });
    }
    if (added.failedMeal) toastService.error(added.failedMeal.body);
    else if (!withList) {
      toastService.success(t('weekPlanner.added', { count: landed.size }));
    }
    return list ? 'list' : 'plan';
  };

  /**
   * Puts the week on the plan, with its list when asked. Resolves where that
   * leaves the person, or null when the plan was refused, which was shown.
   */
  const accept = async (withList: boolean) => {
    if (!proposal) return null;
    setAccepting(withList ? 'list' : 'plan');
    const landedOn = await add(proposal, withList);
    setAccepting(null);
    return landedOn;
  };

  return {
    state: useDataState({
      loading: held.loading,
      hasResult: held.hasResult,
      skipped: held.skipped,
      isEmpty: false,
    }),
    retry: held.refetch,
    days,
    daysPlanned,
    startingAnswers,
    /** The plans accepting dinners on `nights` makes beside those there are. */
    plansAddedFor: (nights: readonly string[]) =>
      plansToFill.length > 0 ? plansToMake(nights, plansToFill, today) : [],
    times: [
      ...new Set([...TIMES, ...(maxMinutes === null ? [] : [maxMinutes])]),
    ].sort((a, b) => a - b),
    week: proposal?.week ?? null,
    savedOnly: proposal?.savedOnly ?? false,
    /** Whether the server could not read a proposed dinner's ingredients. */
    isUnchecked: (recipeId: string) =>
      proposal?.verdicts.get(recipeId) === 'unchecked',
    /** What is being chosen: the week, or one night of it. */
    choosing,
    propose,
    swap,
    notForMe,
    pick,
    accept,
    accepting,
  };
}
