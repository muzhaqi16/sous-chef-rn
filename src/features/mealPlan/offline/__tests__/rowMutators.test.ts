import type { DocumentNode } from 'graphql';
import { eq } from 'drizzle-orm';
import { makeCache } from '#apollo/cache';
import { rowMutatorsOf } from '#apollo/pendingWrites/defineRowWrite';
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
  type CreateMealPlanItemInput,
} from '#graphql/generated/schemaTypes';
import type { PendingWrite } from '#replica/pendingWrite';
import { rowDb } from '#replica/rowDb';
import { RowStore } from '#replica/rowStore';
import { schemaOf } from '#replica/rowTables';
import { RowWrites } from '#replica/rowWrites';
import { MEAL_PLAN_ROW_WRITES, type CreatePlanInputs } from '../localWrites';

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
        cache: makeCache(),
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
  startsOn: '2026-11-02',
  endsOn: '2026-11-08',
  ...over,
});

const serverMeal = (id: string, over: Record<string, unknown> = {}) => ({
  __typename: 'MealPlanItem',
  id,
  version: 1,
  mealPlanId: 'plan-1',
  plannedOn: '2026-11-03',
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
  const create = (creatorId?: string, copied?: CreatePlanInputs['copied']) =>
    writeOf(
      CreateMealPlanDocument,
      {
        input: {
          id: 'plan-2',
          name: 'Next week',
          planType: MealPlanType.Weekly,
          startsOn: '2026-11-09',
          endsOn: '2026-11-15',
        },
      },
      {
        plan: {
          id: 'plan-2',
          name: 'Next week',
          planType: MealPlanType.Weekly,
          startsOn: '2026-11-09',
          endsOn: '2026-11-15',
        },
        creatorId,
        now: NOW,
        ...(copied && { copied }),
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

  // One that had landed before says nothing of the meals, which may have
  // changed since: the plan's full read brings them.
  it.each([
    ['keeps the meals it was copied with, once made', false, true],
    ['leaves its meals to be read, had it landed before', true, false],
  ])('%s', (_does, converged, keeps) => {
    const write = create('user-1', {
      sourceId: 'plan-1',
      meals: [
        {
          id: 'copy-1',
          mealPlanId: 'plan-2',
          plannedOn: '2026-11-10',
          mealType: MealType.Dinner,
          meal: { recipeId: 'recipe-1' },
        },
      ],
    });
    rows.begin(write);
    expect(meal('copy-1')).toMatchObject({ mealPlanId: 'plan-2' });

    rows.confirm(write.id, {
      createMealPlan: {
        __typename: 'CreateMealPlanPayload',
        converged,
        mealPlan: serverPlan('plan-2'),
        uncopiedMeals: [],
      },
    });

    expect(meal('copy-1') !== undefined).toBe(keeps);
    expect(shadowCount()).toBe(0);
  });
});

describe('CreateMealPlanItem', () => {
  const create = (over: Partial<CreateMealPlanItemInput> = {}) => {
    const item = {
      id: 'meal-3',
      mealPlanId: 'plan-1',
      plannedOn: '2026-11-04',
      mealType: MealType.Lunch,
      meal: { recipeId: 'recipe-1' },
      ...over,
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
    expect(meal('meal-3')).toMatchObject({ plannedOn: '2026-11-04' });
  });

  it.each<[string, Partial<CreateMealPlanItemInput>, boolean]>([
    ['keeps a recipe planned again for its meal as one', {}, false],
    ['plans it for another meal', { mealType: MealType.Dinner }, true],
    ['plans it on another day', { plannedOn: '2026-11-05' }, true],
    [
      'plans another recipe beside it',
      { meal: { recipeId: 'recipe-2' } },
      true,
    ],
  ])('%s', (_does, again, planned) => {
    rows.begin(create());

    rows.begin(create({ id: 'meal-4', ...again }));

    expect(meal('meal-3')).toBeDefined();
    expect(meal('meal-4') !== undefined).toBe(planned);
  });

  it('plans a custom meal as often as it is added', () => {
    const custom = { meal: { customMealName: 'Leftovers' } };

    rows.begin(create(custom));
    rows.begin(create({ id: 'meal-4', ...custom }));

    expect(meal('meal-4')).toMatchObject({ customMealName: 'Leftovers' });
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

    expect(meal('meal-1')).toMatchObject({ plannedOn: '2026-11-03' });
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
      templateCategory: TemplateCategory.Weekly,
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
