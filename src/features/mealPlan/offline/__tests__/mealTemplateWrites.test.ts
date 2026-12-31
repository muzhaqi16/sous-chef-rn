import { act } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aMealTemplate, aTemplateMeal } from '#/test-utils/builders/mealPlan';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import type { MealTemplateChanges } from '#entities/mealPlan/domain/mealTemplate';
import {
  useHeldMealTemplate,
  useTemplateMeals,
} from '#entities/mealPlan/mealTemplateData';
import {
  CreateMealTemplateItemDocument,
  DeleteMealTemplateItemDocument,
  UpdateMealTemplateDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import type { TemplateMealOutcome } from '#features/mealPlan/domain/templateSlot';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { getVersionConflictMessage } from '#apollo/utils/versionConflict';
import {
  useTemplateMealWrites,
  useUpdateMealTemplate,
} from '../mealTemplateWrites';

const t = translateIn('mealPlan');

/** A recipe dinner on the first day and leftovers on the second. */
const weekA = () =>
  aMealTemplate({
    id: 'tpl-1',
    name: 'Week A',
    meals: [
      aTemplateMeal({
        id: 'item-1',
        recipe: { id: 'recipe-1' },
        customMealName: null,
        servings: 2,
      }),
      aTemplateMeal({ id: 'item-2', dayOffset: 1 }),
    ],
  });

/** The template and its meals as the device shows them, and their writes. */
function onTemplate(server: EdgeServer, seed: readonly Seed[] = [weekA()]) {
  return renderHookOnDevice(
    () => ({
      name: useHeldMealTemplate('tpl-1').template?.name,
      category: useHeldMealTemplate('tpl-1').template?.templateCategory,
      meals: useTemplateMeals('tpl-1'),
      ...useUpdateMealTemplate(),
      ...useTemplateMealWrites(),
    }),
    { seed, link: server.link },
  ).result;
}

const sent = (server: EdgeServer, document: DocumentNode) =>
  server.requestsFor(document).map(({ input }) => input);

/** The server refusing a write as made elsewhere since it was read. */
const conflicting = (document: DocumentNode) =>
  new EdgeServer().fails(document, aRefusal('VERSION_CONFLICT'));

/** The server refusing a write it will not take. */
const forbidding = (document: DocumentNode) =>
  new EdgeServer().fails(document, aRefusal('FORBIDDEN'));

// The device offline: the queue takes each write, answering it with no payload.
const queuingEdits = () =>
  new EdgeServer().answers(UpdateMealTemplateDocument, {
    updateMealTemplate: null,
  });
const queuingMealEdits = () =>
  new EdgeServer().answers(UpdateMealTemplateItemDocument, {
    updateMealTemplateItem: null,
  });

beforeEach(() => {
  jest.clearAllMocks();
});

describe("a template's own fields", () => {
  const rename: MealTemplateChanges = {
    name: 'Week B',
    templateCategory: 'HOLIDAY',
    servings: 3,
  };

  it('show at once, sent with only what changed at the version the device holds as it sends', async () => {
    const server = queuingEdits();
    const template = onTemplate(server);
    // Landed again: the server's second copy.
    act(() => {
      seedDevice(weekA());
    });

    let stands: boolean | undefined;
    await act(async () => {
      stands = await template.current.updateTemplate(
        'tpl-1',
        rename,
        jest.fn(),
      );
    });

    expect(stands).toBe(true);
    expect(template.current).toMatchObject({
      name: 'Week B',
      category: 'HOLIDAY',
    });
    expect(sent(server, UpdateMealTemplateDocument)).toEqual([
      {
        id: 'tpl-1',
        version: 2,
        name: 'Week B',
        templateCategory: 'HOLIDAY',
        defaultServings: 3,
      },
    ]);
  });

  it('go back when refused as made elsewhere, showing the template as held', async () => {
    const template = onTemplate(conflicting(UpdateMealTemplateDocument));
    const latestShown = jest.fn();

    let stands: boolean | undefined;
    await act(async () => {
      stands = await template.current.updateTemplate(
        'tpl-1',
        rename,
        latestShown,
      );
    });

    expect(stands).toBe(false);
    expect(template.current.name).toBe('Week A');
    expect(latestShown).toHaveBeenCalledTimes(1);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('errors.changedElsewhereTitle'),
      t('errors.changedElsewhereLatestShown'),
    );
  });

  it('say so for a template the device does not hold, sending nothing', async () => {
    const server = new EdgeServer();
    const template = onTemplate(server, []);

    let stands: boolean | undefined;
    await act(async () => {
      stands = await template.current.updateTemplate(
        'tpl-1',
        rename,
        jest.fn(),
      );
    });

    expect(stands).toBe(false);
    expect(sent(server, UpdateMealTemplateDocument)).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('mealTemplateBuilder.failedToSave'),
    );
  });
});

describe("a template's meals", () => {
  it('are edited at the version the device holds as it sends', async () => {
    const server = queuingMealEdits();
    const template = onTemplate(server);
    act(() => {
      seedDevice(weekA());
    });

    await act(async () => {
      await template.current.updateMeal('item-1', { servings: 6 });
    });

    expect(sent(server, UpdateMealTemplateItemDocument)).toEqual([
      { id: 'item-1', version: 2, servings: 6 },
    ]);
  });

  // The row holds both names; the one a change replaces must not survive it.
  it.each([
    [
      'a recipe meal renamed by itself loses its recipe',
      'item-1',
      { meal: { customMealName: 'Soup' } },
      { customMealName: 'Soup', recipe: null },
    ],
    [
      'a meal named by itself takes the recipe instead',
      'item-2',
      { meal: { recipeId: 'recipe-1' } },
      { customMealName: null, recipe: { id: 'recipe-1' } },
    ],
    [
      'a meal edited without naming it keeps its recipe',
      'item-1',
      { servings: 5 },
      { servings: 5, recipe: { id: 'recipe-1' } },
    ],
  ])('show at once: %s', async (_what, id, changes, shown) => {
    const template = onTemplate(queuingMealEdits());

    await act(async () => {
      await template.current.updateMeal(id, changes);
    });

    expect(template.current.meals.find(meal => meal.id === id)).toMatchObject(
      shown,
    );
  });

  it('go back when an edit is refused as made elsewhere', async () => {
    const template = onTemplate(conflicting(UpdateMealTemplateItemDocument));

    let outcome: TemplateMealOutcome | undefined;
    await act(async () => {
      outcome = await template.current.updateMeal('item-1', { servings: 6 });
    });

    expect(outcome).toBe('failed');
    expect(template.current.meals[0]?.servings).toBe(2);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('errors.changedElsewhereTitle'),
      getVersionConflictMessage(),
    );
  });

  it('send no edit of a meal the device does not hold', async () => {
    const server = new EdgeServer();
    const template = onTemplate(server);

    let outcome: TemplateMealOutcome | undefined;
    await act(async () => {
      outcome = await template.current.updateMeal('item-9', { servings: 6 });
    });

    expect(outcome).toBe('failed');
    expect(sent(server, UpdateMealTemplateItemDocument)).toEqual([]);
  });

  it('are added at once, and kept while the add waits to be sent', async () => {
    const template = onTemplate(
      new EdgeServer().answers(CreateMealTemplateItemDocument, {
        createMealTemplateItem: null,
      }),
    );

    let outcome: TemplateMealOutcome | undefined;
    await act(async () => {
      outcome = await template.current.addMeal('tpl-1', {
        dayOffset: 2,
        mealType: 'BREAKFAST',
        meal: { customMealName: 'Oats' },
      });
    });

    expect(outcome).toBe('saved');
    expect(template.current.meals.map(meal => meal.customMealName)).toContain(
      'Oats',
    );
  });

  it.each([
    {
      write: 'added',
      send: ({ addMeal }: ReturnType<typeof useTemplateMealWrites>) =>
        addMeal('tpl-1', {
          dayOffset: 1,
          mealType: 'DINNER',
          meal: { customMealName: 'Oats' },
        }),
    },
    {
      write: 'moved',
      send: ({ updateMeal }: ReturnType<typeof useTemplateMealWrites>) =>
        updateMeal('item-1', { dayOffset: 1 }),
    },
  ])(
    'are not $write where the template holds a meal of that day and type as it sends',
    async ({ send }) => {
      const server = new EdgeServer();
      const template = onTemplate(server);

      let outcome: TemplateMealOutcome | undefined;
      await act(async () => {
        outcome = await send(template.current);
      });

      expect(outcome).toBe('slotTaken');
      expect(server.received).toEqual([]);
      expect(template.current.meals.map(meal => meal.id)).toEqual([
        'item-1',
        'item-2',
      ]);
    },
  );

  it('are taken back off when an add is refused', async () => {
    const template = onTemplate(forbidding(CreateMealTemplateItemDocument));

    let outcome: TemplateMealOutcome | undefined;
    await act(async () => {
      outcome = await template.current.addMeal('tpl-1', {
        dayOffset: 2,
        mealType: 'BREAKFAST',
        meal: { customMealName: 'Oats' },
      });
    });

    expect(outcome).toBe('failed');
    expect(template.current.meals.map(meal => meal.id)).toEqual([
      'item-1',
      'item-2',
    ]);
  });

  it('are removed at once, and kept off while the removal waits to be sent', async () => {
    const template = onTemplate(
      new EdgeServer().answers(DeleteMealTemplateItemDocument, {
        deleteMealTemplateItem: null,
      }),
    );

    await act(async () => {
      await template.current.removeMeal('item-1');
    });

    expect(template.current.meals.map(meal => meal.id)).toEqual(['item-2']);
  });

  it('are put back when a removal is refused', async () => {
    const template = onTemplate(forbidding(DeleteMealTemplateItemDocument));

    let stands: boolean | undefined;
    await act(async () => {
      stands = await template.current.removeMeal('item-1');
    });

    expect(stands).toBe(false);
    expect(template.current.meals.map(meal => meal.id)).toEqual([
      'item-1',
      'item-2',
    ]);
  });
});
