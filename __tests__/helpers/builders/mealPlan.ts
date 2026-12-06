/**
 * Meal plans in the app's terms. A test states only what it turns on: a plan
 * is the person's own, in no home, a week long, with no description. Every
 * other field is the server's.
 */
import type { MealPlanType } from '#entities/mealPlan/domain/mealPlan';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { reachOf } from '#replica/localReplica';
import { landPlans, planRow } from '../fixtures/mealPlanFixtures';
import { holdScopes } from '../listRowSeed';
import type { Seed } from './seed';

export interface MealPlanSeed {
  id: string;
  name?: string;
  description?: string | null;
  planType?: MealPlanType;
  /** Its first and last day, as `LocalDate` keys. */
  startDate?: string;
  endDate?: string;
  /** The home it is shared in. */
  homeId?: string | null;
}

const reachedPlans = (): readonly string[] => {
  const store = heldReplica();
  return [...((store && reachOf(store, SyncScopeKind.MealPlan)) ?? [])];
};

/**
 * A plan the device holds whole, beside any other a test seeds. Landed again,
 * it is the server's newer copy, as an edit made on another device reaches
 * this one.
 */
export const aMealPlan = ({
  id,
  name = 'This week',
  description = null,
  planType = 'WEEKLY',
  startDate = '2026-01-05',
  endDate = '2026-01-11',
  homeId = null,
}: MealPlanSeed): Seed => ({
  land() {
    const reached = reachedPlans();
    landPlans([
      planRow({
        id,
        name,
        description,
        planType,
        startDate,
        endDate,
        homeId,
      }),
    ]);
    holdScopes(SyncScopeKind.MealPlan, [...reached, id]);
  },
});

/** The device holds every plan the person reaches, and there are none. */
export const noMealPlans: Seed = {
  land() {
    landPlans([]);
  },
};
