import {
  recordMock,
  renderHookWithApollo,
  inputOf,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import {
  CreateMealTemplateDocument,
  DeleteMealTemplateDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  heldMealTemplate,
  heldPlanMeals,
  heldTemplateMeals,
} from '#features/mealPlan/offline/useRowMealPlans';
import { useMealTemplateActions } from '../useMealTemplateActions';
import {
  ErrorCode,
  MealPlanType,
  MealType,
  TemplateCategory,
} from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import {
  landPlanSource,
  landTemplates,
  templateDinner,
  templateRow,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';

/**
 * Templates are copied from the device's rows, so these assert on what is SENT
 * and on the rows — the source template never leaves the device.
 */

const TEMPLATE_ID = 'template-1';
const PLAN_ID = 'plan-1';

/** The template and its two meals, held as the feed holds them. */
const landTemplate = () =>
  landTemplates(
    [
      templateRow({
        id: TEMPLATE_ID,
        name: 'Weeknights',
        description: 'Quick dinners',
        category: TemplateCategory.Custom,
        durationDays: 3,
        defaultServings: 2,
        tags: ['quick'],
        homeId: 'home-1',
      }),
    ],
    [
      templateDinner({ id: 'ti-1', templateId: TEMPLATE_ID }),
      templateDinner({
        id: 'ti-2',
        templateId: TEMPLATE_ID,
        dayOffset: 2,
        mealType: MealType.Lunch,
        servings: null,
        customMealName: 'Leftovers',
        recipe: null,
      }),
    ],
  );

const inputIdOf = (vars: Record<string, unknown>) => String(inputOf(vars).id);

const createTemplateMock = () =>
  recordMock(CreateMealTemplateDocument, {
    dataFor: (vars): MockDataFor<typeof CreateMealTemplateDocument> => ({
      createMealTemplate: {
        __typename: 'CreateMealTemplatePayload',
        mealTemplate: {
          __typename: 'MealTemplate',
          id: inputIdOf(vars),
        },
      },
    }),
    partial: true,
  });

// Queued: a create resolves with a null payload and keeps its local row.
const queuedPlanMock = () =>
  recordMock(CreateMealPlanDocument, { data: { createMealPlan: null } });

const queuedItemMock = () =>
  recordMock(CreateMealPlanItemDocument, {
    data: { createMealPlanItem: null },
  });

const queuedTemplateMock = () =>
  recordMock(CreateMealTemplateDocument, {
    data: { createMealTemplate: null },
  });

describe('useMealTemplateActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    openReplicaForSeeds();
    useStore.setState({
      user: {
        id: 'user-1',
        email: 'a@b.c',
        displayName: 'A',
        emailVerified: true,
        onBoarded: true,
      },
    });
  });

  afterEach(() => {
    dropReplicaForSeeds();
    useStore.setState({ apiReachable: true, isOnline: true, user: null });
  });

  it('exposes the actions and their loading states, and no offline gate', () => {
    const { result } = renderHookWithApollo(() => useMealTemplateActions());

    expect(result.current).toHaveProperty('createPlanFromTemplate');
    expect(result.current).toHaveProperty('createTemplateFromPlan');
    expect(result.current).toHaveProperty('deleteTemplate');
    expect(result.current).toHaveProperty('duplicateTemplate');
    expect('isApiUnavailable' in result.current).toBe(false);
    expect(result.current.creatingFromTemplate).toBe(false);
  });

  describe('laying a template onto dates', () => {
    it('refuses when the device does not hold the template, without firing anything', async () => {
      const item = queuedItemMock();
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [item.mock],
      });

      const response = await result.current.createPlanFromTemplate({
        templateId: TEMPLATE_ID,
        startDate: '2026-02-02',
      });

      expect(response).toBeNull();
      expect(item.fired).toHaveLength(0);
      expect(toastService.error).toHaveBeenCalled();
    });

    it('creates a meal per template item, offset from the chosen start', async () => {
      useStore.setState({ apiReachable: false });
      landTemplate();
      const item = queuedItemMock();
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [queuedPlanMock().mock, item.mock],
      });

      const response = await result.current.createPlanFromTemplate({
        templateId: TEMPLATE_ID,
        startDate: '2026-02-02',
      });

      expect(response?.mealPlanId).toBeTruthy();
      const sent = item.fired.map(inputOf);
      expect(sent.map(input => input.date)).toEqual([
        '2026-02-02',
        '2026-02-04',
      ]);
      expect(
        sent.every(input => input.mealPlanId === response?.mealPlanId),
      ).toBe(true);
    });

    it('creates the plan over the template days, naming the template it came from', async () => {
      landTemplate();
      const plan = queuedPlanMock();
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [plan.mock, queuedItemMock().mock],
      });

      const response = await result.current.createPlanFromTemplate({
        templateId: TEMPLATE_ID,
        // The last days of a month: the plan ends in the next one.
        startDate: '2026-01-30',
        servings: 6,
      });

      expect(plan.fired).toEqual([
        {
          input: {
            id: response?.mealPlanId,
            name: 'Weeknights',
            // Three days, counted inclusively.
            startDate: '2026-01-30',
            endDate: '2026-02-01',
            planType: MealPlanType.Weekly,
            // The server counts the template's use with the plan made from it.
            templateId: TEMPLATE_ID,
            description: 'Quick dinners',
            servings: 6,
            homeId: 'home-1',
          },
        },
      ]);
    });

    it('holds every laid-out meal on the new plan while queued', async () => {
      useStore.setState({ apiReachable: false });
      landTemplate();
      const item = queuedItemMock();
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [queuedPlanMock().mock, item.mock],
      });

      const response = await result.current.createPlanFromTemplate({
        templateId: TEMPLATE_ID,
        startDate: '2026-02-02',
      });

      const meals = heldPlanMeals(response?.mealPlanId ?? '');
      expect(meals.map(meal => meal.id)).toEqual(item.fired.map(inputIdOf));
      expect(meals.map(meal => meal.date)).toEqual([
        '2026-02-02',
        '2026-02-04',
      ]);
    });
  });

  describe('cutting a template from a plan', () => {
    it('refuses when the device does not hold the plan, without firing anything', async () => {
      const create = queuedTemplateMock();
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [create.mock],
      });

      expect(
        await result.current.createTemplateFromPlan({
          mealPlanId: PLAN_ID,
          name: 'Cut',
        }),
      ).toBeNull();
      expect(create.fired).toHaveLength(0);
      expect(toastService.error).toHaveBeenCalledTimes(1);
    });

    it('sends one create with each meal at its day offset, and holds the template with its meals', async () => {
      useStore.setState({ apiReachable: false });
      landPlanSource();
      const create = queuedTemplateMock();
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [create.mock],
      });

      const response = await result.current.createTemplateFromPlan({
        mealPlanId: PLAN_ID,
        name: 'Cut',
        category: TemplateCategory.Custom,
      });

      const templateId = response?.mealTemplateId ?? '';
      expect(create.fired).toEqual([
        {
          input: {
            id: templateId,
            name: 'Cut',
            // The 5th to the 11th, counted inclusively.
            durationDays: 7,
            items: [
              {
                id: expect.any(String),
                dayOffset: 0,
                mealType: MealType.Dinner,
                meal: { recipeId: 'recipe-1' },
                servings: 2,
              },
              {
                id: expect.any(String),
                dayOffset: 2,
                mealType: MealType.Lunch,
                meal: { customMealName: 'Leftovers' },
              },
            ],
            category: TemplateCategory.Custom,
            defaultServings: 4,
            homeId: 'home-1',
          },
        },
      ]);
      const sentItems = (
        create.fired[0] as { input: { items: Array<{ id: string }> } }
      ).input.items;
      // Held whole: it can be copied or laid onto dates straight away.
      expect(
        heldTemplateMeals(templateId).map(item => [item.id, item.dayOffset]),
      ).toEqual([
        [sentItems[0]?.id, 0],
        [sentItems[1]?.id, 2],
      ]);
      expect(toastService.success).toHaveBeenCalledTimes(1);
    });
  });

  describe('duplicating a template', () => {
    it('refuses when the device does not hold the template', async () => {
      const create = createTemplateMock();
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [create.mock],
      });

      expect(
        await result.current.duplicateTemplate(TEMPLATE_ID, 'Copy'),
      ).toBeNull();
      expect(create.fired).toHaveLength(0);
    });

    it('sends one create carrying every copied item, offline', async () => {
      useStore.setState({ apiReachable: false });
      landTemplate();
      const create = queuedTemplateMock();
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [create.mock],
      });

      const response = await result.current.duplicateTemplate(
        TEMPLATE_ID,
        'Weeknights (Copy)',
      );

      expect(create.fired).toHaveLength(1);
      const sent = create.fired[0] as {
        input: { name: string; items: Array<{ dayOffset: number }> };
      };
      expect(sent.input.name).toBe('Weeknights (Copy)');
      expect(sent.input.items.map(i => i.dayOffset)).toEqual([0, 2]);

      // The copy is held before any server round trip, with its meals.
      const copyId = response?.mealTemplateId ?? '';
      expect(heldMealTemplate(copyId)).toMatchObject({
        name: 'Weeknights (Copy)',
      });
      expect(heldTemplateMeals(copyId).map(copied => copied.dayOffset)).toEqual(
        [0, 2],
      );
    });

    it('takes the copy back and claims no success when the create is refused', async () => {
      landTemplate();
      const refused = recordMock(CreateMealTemplateDocument, {
        data: {
          createMealTemplate: {
            __typename: 'ValidationError',
            code: ErrorCode.ValidationFailed,
            message: 'raw server English',
          },
        },
      });
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [refused.mock],
      });

      const response = await result.current.duplicateTemplate(
        TEMPLATE_ID,
        'Weeknights (Copy)',
      );

      expect(response).toBeNull();
      expect(refused.fired).toHaveLength(1);
      expect(toastService.success).not.toHaveBeenCalled();
      expect(heldMealTemplate(inputIdOf(refused.fired[0] ?? {}))).toBeNull();
      expect(heldMealTemplate(TEMPLATE_ID)).not.toBeNull();
    });
  });

  describe('deleting a template', () => {
    const deletedMock = () =>
      recordMock(DeleteMealTemplateDocument, {
        data: {
          deleteMealTemplate: {
            __typename: 'DeleteMealTemplatePayload',
            mealTemplate: { __typename: 'MealTemplate', id: TEMPLATE_ID },
          },
        },
      });

    it('returns true and toasts on success', async () => {
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [deletedMock().mock],
      });

      expect(await result.current.deleteTemplate(TEMPLATE_ID)).toBe(true);
      expect(toastService.success).toHaveBeenCalledWith('Template deleted');
    });

    it('returns false when the mutation is refused', async () => {
      const del = recordMock(DeleteMealTemplateDocument, {
        data: {
          deleteMealTemplate: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
            message: 'raw server English',
          },
        },
      });

      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [del.mock],
      });

      expect(await result.current.deleteTemplate(TEMPLATE_ID)).toBe(false);
    });

    it('takes the template and its meals off the device', async () => {
      landTemplate();
      landTemplates([templateRow({ id: 'template-2' })]);
      const { result } = renderHookWithApollo(() => useMealTemplateActions(), {
        operationMocks: [deletedMock().mock],
      });

      expect(await result.current.deleteTemplate(TEMPLATE_ID)).toBe(true);

      expect(heldMealTemplate(TEMPLATE_ID)).toBeNull();
      expect(heldMealTemplate('template-2')).not.toBeNull();
      expect(heldTemplateMeals(TEMPLATE_ID)).toEqual([]);
    });
  });
});
