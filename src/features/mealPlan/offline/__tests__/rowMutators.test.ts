import type { DocumentNode } from 'graphql';
import { eq } from 'drizzle-orm';
import { makeCache } from '#apollo/cache';
import { rowMutatorsOf } from '#apollo/pendingWrites/defineRowWrite';
import { referenceReaderOf } from '#apollo/pendingWrites/pendingWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  MEAL_PLAN_ROW_TABLES,
  mealPlanItemRows,
  mealPlanRows,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  MEAL_TEMPLATE_ROW_TABLES,
  mealTemplateItemRows,
  mealTemplateRows,
} from '#entities/mealPlan/mealTemplateRows.generated';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
  DeleteMealPlanDocument,
  DeleteMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  CreateMealTemplateDocument,
  CreateMealTemplateItemDocument,
  DeleteMealTemplateDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import {
  MealPlanType,
  MealType,
  TemplateCategory,
} from '#graphql/generated/schemaTypes';
import type { PendingWrite } from '#replica/pendingWrite';
import { rowDb } from '#replica/rowDb';
import { RowStore } from '#replica/rowStore';
import { schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { MEAL_PLAN_ROW_WRITES } from '../localWrites';

/**
 * Each plan and template write's change in the replica: it shows at once,
 * holds across a reopen, goes when refused, and its answer settles it.
 */

const NOW = '2026-10-30T10:00:00.000Z';
const TABLES = [...MEAL_PLAN_ROW_TABLES, ...MEAL_TEMPLATE_ROW_TABLES];
const MUTATORS = rowMutatorsOf(MEAL_PLAN_ROW_WRITES);
let opened = 0;
let name = '';
let store: RowStore;
let rows: RowWrites;

const writeOf = (
  document: DocumentNode,
  variables: Record<string, unknown>,
  given: Record<string, unknown> = {},
): PendingWrite => {
  const operationName = operationNameOf(document);
  return {
    id: `${operationName}-${Math.random()}`,
    operationName,
    document,
    variables,
    inputs: {
      ...given,
      ...rows.capture(operationName, variables, {
        given,
        reference: referenceReaderOf(makeCache()),
      }),
    },
  };
};

const plan = (id: string) =>
  rowDb(store).select().from(mealPlanRows).where(eq(mealPlanRows.id, id)).get();
const meal = (id: string) =>
  rowDb(store)
    .select()
    .from(mealPlanItemRows)
    .where(eq(mealPlanItemRows.id, id))
    .get();
const template = (id: string) =>
  rowDb(store)
    .select()
    .from(mealTemplateRows)
    .where(eq(mealTemplateRows.id, id))
    .get();
const templateMeals = (templateId: string) =>
  rowDb(store)
    .select()
    .from(mealTemplateItemRows)
    .where(eq(mealTemplateItemRows.templateId, templateId))
    .all()
    .map(row => row.id);
const shadowCount = () =>
  store.read('SELECT COUNT(*) AS n FROM row_shadow')[0]?.n;

function reopen(pending: readonly PendingWrite[]) {
  store = RowStore.open(name, schemaOf(TABLES));
  rows = new RowWrites(store, TABLES, MUTATORS);
  rows.restore(pending);
}

const serverPlan = (id: string, over: Record<string, unknown> = {}) => ({
  __typename: 'MealPlan',
  id,
  version: 1,
  name: 'Week',
  startDate: '2026-11-02',
  endDate: '2026-11-08',
  ...over,
});

const serverMeal = (id: string, over: Record<string, unknown> = {}) => ({
  __typename: 'MealPlanItem',
  id,
  version: 1,
  mealPlanId: 'plan-1',
  date: '2026-11-03',
  mealType: MealType.Dinner,
  ...over,
});

beforeEach(() => {
  opened += 1;
  name = `meal-plan-row-mutators-test-${opened}`;
  reopen([]);
  rows.applyServer({
    rows: [
      { table: 'meal_plan', row: serverPlan('plan-1') },
      { table: 'meal_plan_item', row: serverMeal('meal-1') },
      { table: 'meal_plan_item', row: serverMeal('meal-2') },
    ],
  });
});

describe('CreateMealPlan', () => {
  const create = (creatorId?: string) =>
    writeOf(
      CreateMealPlanDocument,
      {
        input: {
          id: 'plan-2',
          name: 'Next week',
          planType: MealPlanType.Weekly,
          startDate: '2026-11-09',
          endDate: '2026-11-15',
        },
      },
      {
        plan: {
          id: 'plan-2',
          name: 'Next week',
          planType: MealPlanType.Weekly,
          startDate: '2026-11-09',
          endDate: '2026-11-15',
        },
        creatorId,
        now: NOW,
      },
    );

  it('shows the plan, owned by its creator, at once and after a reopen', () => {
    const write = create('user-1');
    rows.begin(write);

    expect(plan('plan-2')).toMatchObject({
      name: 'Next week',
      version: 1,
      user: { id: 'user-1' },
      createdAt: NOW,
    });

    reopen([write]);
    expect(plan('plan-2')).toMatchObject({ name: 'Next week' });
  });

  it('shows nothing with no one to own it', () => {
    rows.begin(create());

    expect(plan('plan-2')).toBeUndefined();
  });

  it('goes when refused', () => {
    const write = create('user-1');
    rows.begin(write);

    rows.refuse(write.id);

    expect(plan('plan-2')).toBeUndefined();
    expect(shadowCount()).toBe(0);
  });

  it("settles on the server's plan", () => {
    const write = create('user-1');
    rows.begin(write);

    rows.confirm(write.id, {
      createMealPlan: {
        __typename: 'CreateMealPlanPayload',
        mealPlan: serverPlan('plan-2', { name: 'Next week', version: 2 }),
      },
    });

    expect(plan('plan-2')).toMatchObject({ name: 'Next week', version: 2 });
    expect(shadowCount()).toBe(0);
  });
});

describe('CreateMealPlanItem', () => {
  const create = () => {
    const item = {
      id: 'meal-3',
      mealPlanId: 'plan-1',
      date: '2026-11-04',
      mealType: MealType.Lunch,
      meal: { recipeId: 'recipe-1' },
    };
    return writeOf(CreateMealPlanItemDocument, { input: item }, { item });
  };

  it('shows the meal on its plan at once, and after a reopen', () => {
    const write = create();
    rows.begin(write);

    expect(meal('meal-3')).toMatchObject({
      mealPlanId: 'plan-1',
      version: 1,
      isCompleted: false,
      recipe: { id: 'recipe-1' },
    });

    reopen([write]);
    expect(meal('meal-3')).toMatchObject({ date: '2026-11-04' });
  });

  it('goes when refused', () => {
    const write = create();
    rows.begin(write);

    rows.refuse(write.id);

    expect(meal('meal-3')).toBeUndefined();
  });
});

describe('DeleteMealPlanItem', () => {
  const remove = () =>
    writeOf(DeleteMealPlanItemDocument, { input: { id: 'meal-1' } });

  it('takes the meal off at once, and puts it back when refused', () => {
    const write = remove();
    rows.begin(write);
    expect(meal('meal-1')).toBeUndefined();
    expect(meal('meal-2')).toBeDefined();

    rows.refuse(write.id);

    expect(meal('meal-1')).toMatchObject({ date: '2026-11-03' });
  });
});

describe('DeleteMealPlan', () => {
  const remove = () =>
    writeOf(DeleteMealPlanDocument, { input: { id: 'plan-1' } });

  it('takes the plan and its meals off at once, and after a reopen', () => {
    const write = remove();
    rows.begin(write);

    expect(plan('plan-1')).toBeUndefined();
    expect(meal('meal-1')).toBeUndefined();
    expect(meal('meal-2')).toBeUndefined();

    reopen([write]);
    expect(plan('plan-1')).toBeUndefined();
    expect(meal('meal-1')).toBeUndefined();
  });

  it('puts the plan and its meals back when refused', () => {
    const write = remove();
    rows.begin(write);

    rows.refuse(write.id);

    expect(plan('plan-1')).toBeDefined();
    expect(meal('meal-1')).toBeDefined();
    expect(meal('meal-2')).toBeDefined();
  });
});

describe('CreateMealTemplate', () => {
  const create = (ownerId?: string) => {
    const input = {
      id: 'tpl-1',
      name: 'Weeknights',
      category: TemplateCategory.Weekly,
      durationDays: 7,
      items: [
        {
          id: 'tpl-meal-1',
          dayOffset: 0,
          mealType: MealType.Dinner,
          meal: { customMealName: 'Tacos' },
        },
      ],
    };
    return writeOf(
      CreateMealTemplateDocument,
      { input },
      { template: input, ownerId, now: NOW },
    );
  };

  it('shows the template with its meals at once', () => {
    rows.begin(create('user-1'));

    expect(template('tpl-1')).toMatchObject({
      name: 'Weeknights',
      user: { id: 'user-1' },
    });
    expect(templateMeals('tpl-1')).toEqual(['tpl-meal-1']);
  });

  it('shows nothing with no one to own it', () => {
    rows.begin(create());

    expect(template('tpl-1')).toBeUndefined();
    expect(templateMeals('tpl-1')).toEqual([]);
  });

  it('goes with its meals when refused', () => {
    const write = create('user-1');
    rows.begin(write);

    rows.refuse(write.id);

    expect(template('tpl-1')).toBeUndefined();
    expect(templateMeals('tpl-1')).toEqual([]);
  });
});

describe('a template meal', () => {
  beforeEach(() => {
    rows.applyServer({
      rows: [
        {
          table: 'meal_template',
          row: {
            __typename: 'MealTemplate',
            id: 'tpl-1',
            version: 1,
            name: 'Weeknights',
          },
        },
      ],
    });
  });

  it('shows an added one, and takes it off when refused', () => {
    const item = {
      id: 'tpl-meal-2',
      templateId: 'tpl-1',
      dayOffset: 1,
      mealType: MealType.Lunch,
      meal: { customMealName: 'Soup' },
    };
    const write = writeOf(
      CreateMealTemplateItemDocument,
      { input: item },
      { item },
    );
    rows.begin(write);
    expect(templateMeals('tpl-1')).toEqual(['tpl-meal-2']);

    rows.refuse(write.id);

    expect(templateMeals('tpl-1')).toEqual([]);
  });

  it('goes with its template', () => {
    rows.applyServer({
      rows: [
        {
          table: 'meal_template_item',
          row: {
            __typename: 'MealTemplateItem',
            id: 'tpl-meal-1',
            version: 1,
            templateId: 'tpl-1',
            dayOffset: 0,
            mealType: MealType.Dinner,
          },
        },
      ],
    });
    const write = writeOf(DeleteMealTemplateDocument, {
      input: { id: 'tpl-1' },
    });
    rows.begin(write);

    expect(template('tpl-1')).toBeUndefined();
    expect(templateMeals('tpl-1')).toEqual([]);

    rows.refuse(write.id);

    expect(templateMeals('tpl-1')).toEqual(['tpl-meal-1']);
  });
});
