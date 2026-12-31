import { useState } from 'react';
import { act } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { anAccount } from '#/test-utils/builders/account';
import {
  aMealPlan,
  aMealTemplate,
  aPlannedMeal,
  aTemplateMeal,
} from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aFeedSnapshot } from '#/test-utils/builders/feed';
import type { Seed } from '#/test-utils/builders/seed';
import { usePlannedMeals } from '#entities/mealPlan/mealPlanData';
import {
  useHeldMealTemplate,
  useHeldMealTemplates,
  useTemplateMeals,
} from '#entities/mealPlan/mealTemplateData';
import { CreateMealPlanDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import {
  CreateMealTemplateDocument,
  DeleteMealTemplateDocument,
  DeleteMealTemplateItemDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import {
  MealTemplateFeedSnapshotDocument,
  type MealTemplateFeedSnapshotQuery,
} from '#features/mealPlan/offline/mealTemplateFeed.generated';
import { useTemplateMealWrites } from '#features/mealPlan/offline/mealTemplateWrites';
import { MEALS_PAGE_SIZE } from '#features/mealPlan/utils/mealPlanPaging';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { useMealTemplateActions } from '../useMealTemplateActions';

const t = translateIn('mealPlan');

const TEMPLATE_ID = 'template-1';

/** Four meals a day for a month, past the server's largest page. */
const aMonthOfMeals = Array.from({ length: 31 }, (_, dayOffset) =>
  (['BREAKFAST', 'LUNCH', 'SNACK', 'DINNER'] as const).map(mealType =>
    aTemplateMeal({ id: `ti-${dayOffset}-${mealType}`, dayOffset, mealType }),
  ),
).flat();

/** Three days: a recipe dinner on the first, leftovers for lunch on the last. */
const weeknights = aMealTemplate({
  id: TEMPLATE_ID,
  name: 'Weeknights',
  description: 'Quick dinners',
  category: 'CUSTOM',
  durationDays: 3,
  servings: 2,
  tags: ['quick'],
  homeId: 'home-1',
  meals: [
    aTemplateMeal({
      id: 'ti-1',
      recipe: { id: 'recipe-1' },
      customMealName: null,
      servings: 2,
    }),
    aTemplateMeal({ id: 'ti-2', dayOffset: 2, mealType: 'LUNCH' }),
  ],
});

/** `plan-1`, a week: a recipe dinner on its first day, leftovers for lunch on its third. */
const thisWeek = aMealPlan({
  id: 'plan-1',
  homeId: 'home-1',
  meals: [
    aPlannedMeal({
      id: 'mpi-1',
      recipe: { id: 'recipe-1' },
      customMealName: null,
      servings: 2,
    }),
    aPlannedMeal({ id: 'mpi-2', plannedOn: '2026-01-07', mealType: 'LUNCH' }),
  ],
});

/**
 * The template writes, the templates the device shows, and the meals of the
 * plan or template `show` names.
 */
function onTemplates(
  server: EdgeServer,
  seed: readonly Seed[] = [],
  { feed = false, realLinks = false } = {},
) {
  return renderHookOnDevice(
    () => {
      const [shown, show] = useState<string | null>(null);
      return {
        show,
        templates: useHeldMealTemplates({
          active: true,
          offline: false,
        }).templates?.map(template => template.id),
        name: useHeldMealTemplate(shown).template?.name ?? null,
        templateMeals: useTemplateMeals(shown).map(({ id, dayOffset }) => ({
          id,
          dayOffset,
        })),
        planMeals: usePlannedMeals(shown).map(({ id, plannedOn: date }) => ({
          id,
          date,
        })),
        ...useTemplateMealWrites(),
        ...useMealTemplateActions(),
      };
    },
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aRecipe({ id: 'recipe-1', name: 'Harira' }),
        ...seed,
      ],
      link: server.link,
      feed,
      realLinks,
    },
  ).result;
}

type Templates = ReturnType<typeof onTemplates>;

/** The input of each template create the client sent. */
const inputsSent = (server: EdgeServer) =>
  server.requestsFor(CreateMealTemplateDocument).map(({ input }) => input);

/** The id a create's input carries. */
const idIn = (input: unknown): string =>
  isRecord(input) && typeof input.id === 'string' ? input.id : '';

/** The id the client minted for the first `document` it sent. */
const mintedId = (server: EdgeServer, document: DocumentNode): string =>
  idIn(server.requestsFor(document)[0]?.input);

/** The server queueing every create, as the offline queue answers. */
const queueing = () =>
  new EdgeServer()
    .answers(CreateMealPlanDocument, { createMealPlan: null })
    .answers(CreateMealTemplateDocument, { createMealTemplate: null });

/** The template a create's input states, as the server has it. */
const templateIn = (input: unknown) => {
  const { items: _items, ...template } = isRecord(input) ? input : {};
  return { ...template, version: 1 };
};

/** The meals a create's input states, as the server has them. */
const mealsIn = (input: unknown) =>
  (isRecord(input) ? [input.items].flat() : [])
    .filter(isRecord)
    .map(({ meal, ...item }) => ({
      ...item,
      customMealName:
        isRecord(meal) && typeof meal.customMealName === 'string'
          ? meal.customMealName
          : null,
      version: 1,
      templateId: idIn(input),
    }));

type SnapshotRow = Partial<
  MealTemplateFeedSnapshotQuery['syncSnapshots']['scopes'][number]['rows'][number]
>;

/** The rows of the template a create's input states, as a full read lists them. */
const rowsIn = (input: unknown): SnapshotRow[] => [
  { __typename: 'MealTemplate', ...templateIn(input) },
  ...mealsIn(input).map(
    (meal): SnapshotRow => ({ __typename: 'MealTemplateItem', ...meal }),
  ),
];

/**
 * The server taking each template create, without the meals of a deleted
 * recipe, answering the first page of the rest.
 */
const takingTemplates = (deletedRecipe = '') =>
  new EdgeServer().answersFrom(CreateMealTemplateDocument, ({ input }) => {
    const gone = (isRecord(input) ? [input.items].flat() : [])
      .filter(isRecord)
      .filter(({ meal }) => isRecord(meal) && meal.recipeId === deletedRecipe)
      .map(idIn);
    const meals = mealsIn(input).filter(meal => !gone.includes(idIn(meal)));
    return {
      createMealTemplate: {
        __typename: 'CreateMealTemplatePayload',
        mealTemplate: {
          ...templateIn(input),
          user: { id: 'user-1' },
          itemsConnection: {
            edges: meals.slice(0, MEALS_PAGE_SIZE).map(node => ({ node })),
            pageInfo: { hasNextPage: meals.length > MEALS_PAGE_SIZE },
          },
        },
        unsavedMeals: gone.map(mealTemplateItemId => ({
          mealTemplateItemId,
          failure: { code: 'NOT_FOUND', issues: [] },
        })),
      },
    };
  });

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('laying a template onto dates', () => {
  it('refuses a template the device does not hold, saying so and sending nothing', async () => {
    const server = queueing();
    const templates = onTemplates(server);
    expect(templates.current.creatingFromTemplate).toBe(false);

    let laid: unknown;
    await act(async () => {
      laid = await templates.current.createPlanFromTemplate({
        templateId: TEMPLATE_ID,
        startsOn: '2026-02-02',
      });
    });

    expect(laid).toBeNull();
    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledWith(
      t('mealPlan.needsTheTemplate'),
    );
  });

  it('sends one create over the template days, naming the template, and holds each meal offset from the start', async () => {
    useStore.setState({ apiReachable: false });
    const server = queueing();
    const templates = onTemplates(server, [weeknights]);

    let laid: unknown;
    await act(async () => {
      laid = await templates.current.createPlanFromTemplate({
        templateId: TEMPLATE_ID,
        // The last days of a month: the plan ends in the next one.
        startsOn: '2026-01-30',
        servings: 6,
      });
    });

    const planId = mintedId(server, CreateMealPlanDocument);
    act(() => templates.current.show(planId));
    expect(laid).toEqual({ mealPlanId: planId });
    expect(templates.current.planMeals.map(meal => meal.date)).toEqual([
      '2026-01-30',
      '2026-02-01',
    ]);
    expect(server.received).toHaveLength(1);
    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([
      {
        input: {
          id: planId,
          name: 'Weeknights',
          // Three days, counted inclusively.
          startsOn: '2026-01-30',
          endsOn: '2026-02-01',
          planType: 'WEEKLY',
          // The server plans its meals, and counts its use.
          copyMealsFrom: { templateId: TEMPLATE_ID },
          description: 'Quick dinners',
          servings: 6,
          homeId: 'home-1',
        },
      },
    ]);
  });
});

describe('laying a template with a change to it still on its way', () => {
  it.each([
    [
      'an edit',
      UpdateMealTemplateItemDocument,
      ({ current }: Templates) => current.updateMeal('ti-2', { servings: 5 }),
    ],
    [
      'a removal',
      DeleteMealTemplateItemDocument,
      ({ current }: Templates) => current.removeMeal('ti-2'),
    ],
  ])('waits for %s of its meals', async (_what, document, change) => {
    const server = queueing()
      .answers(DeleteMealTemplateItemDocument, { deleteMealTemplateItem: null })
      .answers(UpdateMealTemplateItemDocument, { updateMealTemplateItem: null })
      .holds(document);
    const templates = onTemplates(server, [weeknights], { realLinks: true });

    act(() => {
      void change(templates);
    });
    await server.receives(document);
    act(() => {
      void templates.current.createPlanFromTemplate({
        templateId: TEMPLATE_ID,
        startsOn: '2026-02-02',
      });
    });
    await act(async () => undefined);
    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([]);

    await server.release(document);
    await server.receives(CreateMealPlanDocument);

    expect(server.requestsFor(CreateMealPlanDocument)).toHaveLength(1);
  });
});

describe('cutting a template from a plan', () => {
  it('refuses a plan the device does not hold, saying so and sending nothing', async () => {
    const server = queueing();
    const templates = onTemplates(server);

    let cut: unknown;
    await act(async () => {
      cut = await templates.current.createTemplateFromPlan({
        mealPlanId: 'plan-1',
        name: 'Cut',
      });
    });

    expect(cut).toBeNull();
    expect(server.requestsFor(CreateMealTemplateDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(toastService.error).toHaveBeenCalledWith(t('mealPlan.needsThePlan'));
  });

  it('sends one create with each meal at its day offset, and holds the template with its meals, offline', async () => {
    useStore.setState({ apiReachable: false });
    const server = queueing();
    const templates = onTemplates(server, [thisWeek]);

    let cut: unknown;
    await act(async () => {
      cut = await templates.current.createTemplateFromPlan({
        mealPlanId: 'plan-1',
        name: 'Cut',
        category: 'CUSTOM',
      });
    });
    const templateId = mintedId(server, CreateMealTemplateDocument);
    act(() => templates.current.show(templateId));

    expect(cut).toEqual({ mealTemplateId: templateId });
    // Held whole: it can be copied or laid onto dates straight away.
    expect(templates.current.templateMeals.map(meal => meal.dayOffset)).toEqual(
      [0, 2],
    );
    const [dinner, lunch] = templates.current.templateMeals;
    expect(inputsSent(server)).toEqual([
      {
        id: templateId,
        name: 'Cut',
        // The 5th to the 11th, counted inclusively.
        durationDays: 7,
        items: [
          {
            id: dinner?.id,
            dayOffset: 0,
            mealType: 'DINNER',
            meal: { recipeId: 'recipe-1' },
            servings: 2,
          },
          {
            id: lunch?.id,
            dayOffset: 2,
            mealType: 'LUNCH',
            meal: { customMealName: 'Leftovers' },
          },
        ],
        templateCategory: 'CUSTOM',
        defaultServings: 4,
        homeId: 'home-1',
        shouldSkipRefusedMeals: true,
      },
    ]);
    expect(toastService.success).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['as it is made', false],
    ['once it is sent, made offline', true],
  ])(
    'makes the template without a meal the server refuses, saying which and why, %s',
    async (_when, offline) => {
      const templates = onTemplates(takingTemplates('recipe-1'), [thisWeek], {
        realLinks: true,
      });
      if (offline) useStore.setState({ isOnline: false, apiReachable: null });

      const cut = await act(() =>
        templates.current.createTemplateFromPlan({
          mealPlanId: 'plan-1',
          name: 'Cut',
          category: 'CUSTOM',
          tags: ['quick'],
        }),
      );
      act(() => templates.current.show(cut?.mealTemplateId ?? null));
      if (offline) {
        expect(templates.current.templateMeals).toHaveLength(2);
        expect(toastService.info).not.toHaveBeenCalled();
        act(() => {
          useStore.setState({ isOnline: true, apiReachable: true });
        });
        await queueDrained();
      }

      expect(templates.current.name).toBe('Cut');
      expect(
        templates.current.templateMeals.map(meal => meal.dayOffset),
      ).toEqual([2]);
      const leftOut = t('leftOutMeals.recipeGone', {
        count: 1,
        names: 'Harira',
      });
      expect(jest.mocked(toastService.info).mock.calls).toEqual([
        [offline ? t('leftOutMeals.of', { name: 'Cut', leftOut }) : leftOut],
      ]);
    },
  );
});

describe('duplicating a template', () => {
  it('refuses a template the device does not hold, sending nothing', async () => {
    const server = queueing();
    const templates = onTemplates(server);

    let copy: unknown;
    await act(async () => {
      copy = await templates.current.duplicateTemplate(TEMPLATE_ID, 'Copy');
    });

    expect(copy).toBeNull();
    expect(server.requestsFor(CreateMealTemplateDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledWith(
      t('mealPlan.needsTheTemplate'),
    );
  });

  it.each([
    ['while it waits offline', { apiReachable: false, server: queueing }],
    ['once the server has it', { apiReachable: true, server: takingTemplates }],
  ])(
    'sends one create carrying every copied meal, and holds the copy with its meals, %s',
    async (_when, { apiReachable, server: serverOf }) => {
      useStore.setState({ apiReachable });
      const server = serverOf();
      const templates = onTemplates(server, [weeknights]);

      let copy: unknown;
      await act(async () => {
        copy = await templates.current.duplicateTemplate(
          TEMPLATE_ID,
          'Weeknights (Copy)',
        );
      });
      const copyId = mintedId(server, CreateMealTemplateDocument);
      act(() => templates.current.show(copyId));

      expect(copy).toEqual({ mealTemplateId: copyId });
      expect(inputsSent(server)).toEqual([
        expect.objectContaining({
          id: copyId,
          name: 'Weeknights (Copy)',
          items: [
            expect.objectContaining({ dayOffset: 0 }),
            expect.objectContaining({ dayOffset: 2 }),
          ],
        }),
      ]);
      expect(templates.current.name).toBe('Weeknights (Copy)');
      expect(
        templates.current.templateMeals.map(meal => meal.dayOffset),
      ).toEqual([0, 2]);
    },
  );

  // The create answers one page of the meals, the server's largest.
  it('holds a copy longer than a page with every meal, once the server has it', async () => {
    const server = takingTemplates();
    server.answersFrom(MealTemplateFeedSnapshotDocument, () => ({
      syncSnapshots: {
        endCursor: null,
        hasMore: false,
        scopes: inputsSent(server).map(input => ({
          ...aFeedSnapshot(rowsIn(input)),
          id: idIn(input),
        })),
      },
    }));
    const templates = onTemplates(
      server,
      [aMealTemplate({ id: TEMPLATE_ID, meals: aMonthOfMeals })],
      { feed: true },
    );

    await act(async () => {
      await templates.current.duplicateTemplate(TEMPLATE_ID, 'Month (Copy)');
    });
    act(() =>
      templates.current.show(mintedId(server, CreateMealTemplateDocument)),
    );
    await server.answered(MealTemplateFeedSnapshotDocument);

    expect(templates.current.templateMeals).toHaveLength(aMonthOfMeals.length);
  });

  it('takes the copy back and claims no success when the create is refused', async () => {
    const server = new EdgeServer().answers(CreateMealTemplateDocument, {
      createMealTemplate: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'raw server English',
      },
    });
    const templates = onTemplates(server, [weeknights]);

    let copy: unknown;
    await act(async () => {
      copy = await templates.current.duplicateTemplate(
        TEMPLATE_ID,
        'Weeknights (Copy)',
      );
    });

    expect(copy).toBeNull();
    expect(server.requestsFor(CreateMealTemplateDocument)).toHaveLength(1);
    expect(toastService.success).not.toHaveBeenCalled();
    expect(templates.current.templates).toEqual([TEMPLATE_ID]);
  });
});

describe('deleting a template', () => {
  it('takes the template and its meals off the device, saying so', async () => {
    const server = new EdgeServer().answers(DeleteMealTemplateDocument, {
      deleteMealTemplate: {
        __typename: 'DeleteMealTemplatePayload',
        mealTemplate: { __typename: 'MealTemplate', id: TEMPLATE_ID },
      },
    });
    const templates = onTemplates(server, [
      weeknights,
      aMealTemplate({ id: 'template-2' }),
    ]);
    act(() => templates.current.show(TEMPLATE_ID));
    expect(templates.current.templateMeals).toHaveLength(2);

    let deleted: unknown;
    await act(async () => {
      deleted = await templates.current.deleteTemplate(TEMPLATE_ID);
    });

    expect(deleted).toBe(true);
    expect(toastService.success).toHaveBeenCalledWith(
      t('mealTemplateActions.templateDeleted'),
    );
    expect(templates.current.templates).toEqual(['template-2']);
    expect(templates.current.templateMeals).toEqual([]);
  });

  it('claims no success when the delete is refused', async () => {
    const server = new EdgeServer().answers(DeleteMealTemplateDocument, {
      deleteMealTemplate: {
        __typename: 'ForbiddenError',
        code: 'FORBIDDEN',
        message: 'raw server English',
      },
    });
    const templates = onTemplates(server, [weeknights]);

    let deleted: unknown;
    await act(async () => {
      deleted = await templates.current.deleteTemplate(TEMPLATE_ID);
    });

    expect(deleted).toBe(false);
    expect(toastService.success).not.toHaveBeenCalled();
  });
});
