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
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { usePlannedMeals } from '#entities/mealPlan/mealPlanData';
import {
  useHeldMealTemplate,
  useHeldMealTemplates,
  useTemplateMeals,
} from '#entities/mealPlan/mealTemplateData';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  CreateMealTemplateDocument,
  DeleteMealTemplateDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { useMealTemplateActions } from '../useMealTemplateActions';

const t = translateIn('mealPlan');

const TEMPLATE_ID = 'template-1';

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
function onTemplates(server: EdgeServer, seed: readonly Seed[] = []) {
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
        ...useMealTemplateActions(),
      };
    },
    { seed: [anAccount({ id: 'user-1' }), ...seed], link: server.link },
  ).result;
}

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
    .answers(CreateMealPlanItemDocument, { createMealPlanItem: null })
    .answers(CreateMealTemplateDocument, { createMealTemplate: null });

/** The server taking each template create, answering the template as sent. */
const takingTemplates = () =>
  new EdgeServer().answersFrom(CreateMealTemplateDocument, ({ input }) => {
    const { items, ...template } = isRecord(input) ? input : {};
    return {
      createMealTemplate: {
        __typename: 'CreateMealTemplatePayload',
        mealTemplate: {
          ...template,
          version: 1,
          user: { id: 'user-1' },
          itemsConnection: {
            edges: [items]
              .flat()
              .filter(isRecord)
              .map(({ meal, ...item }) => ({
                node: { ...item, version: 1, templateId: idIn(input) },
              })),
          },
        },
      },
    };
  });

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  useStore.setState({ apiReachable: true });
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
    expect(server.requestsFor(CreateMealPlanItemDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledWith(
      t('mealPlan.needsTheTemplate'),
    );
  });

  it('creates the plan over the template days, naming the template it came from', async () => {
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
    expect(laid).toEqual({ mealPlanId: planId });
    expect(server.requestsFor(CreateMealPlanDocument)).toEqual([
      {
        input: {
          id: planId,
          name: 'Weeknights',
          // Three days, counted inclusively.
          startsOn: '2026-01-30',
          endsOn: '2026-02-01',
          planType: 'WEEKLY',
          // The server counts the template's use with the plan made from it.
          templateId: TEMPLATE_ID,
          description: 'Quick dinners',
          servings: 6,
          homeId: 'home-1',
        },
      },
    ]);
  });

  it('lays each template meal on the new plan, offset from the start, and holds them while queued offline', async () => {
    useStore.setState({ apiReachable: false });
    const server = queueing();
    const templates = onTemplates(server, [weeknights]);

    await act(async () => {
      await templates.current.createPlanFromTemplate({
        templateId: TEMPLATE_ID,
        startsOn: '2026-02-02',
      });
    });
    const planId = mintedId(server, CreateMealPlanDocument);
    act(() => templates.current.show(planId));

    expect(templates.current.planMeals.map(meal => meal.date)).toEqual([
      '2026-02-02',
      '2026-02-04',
    ]);
    expect(server.requestsFor(CreateMealPlanItemDocument)).toEqual(
      templates.current.planMeals.map(meal => ({
        input: expect.objectContaining({
          id: meal.id,
          plannedOn: meal.date,
          mealPlanId: planId,
        }),
      })),
    );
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
      },
    ]);
    expect(toastService.success).toHaveBeenCalledTimes(1);
  });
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
