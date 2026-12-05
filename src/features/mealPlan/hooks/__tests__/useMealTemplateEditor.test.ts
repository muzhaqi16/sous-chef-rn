import type { DocumentNode } from 'graphql';
import {
  recordMock,
  renderHookWithApollo,
  seedCache,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { settledInAct } from '#/test-utils/settledInAct';
import {
  landTemplates,
  templateDinner,
  templateRow,
} from '#/test-utils/fixtures/mealPlanFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  CreateMealTemplateDocument,
  CreateMealTemplateItemDocument,
  DeleteMealTemplateItemDocument,
  UpdateMealTemplateDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import {
  heldMealTemplate,
  heldTemplateMeal,
  heldTemplateMeals,
} from '#features/mealPlan/offline/useRowMealPlans';
import { PlannedRecipe_RecipeFragmentDoc } from '#features/mealPlan/hooks/usePlannedRecipe.generated';
import {
  ErrorCode,
  MealType,
  TemplateCategory,
} from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { getVersionConflictMessage } from '#utils/errors/versionConflict';
import { t } from '#i18n';
import { useStore } from '#store';
import { useMealTemplateEditor } from '../useMealTemplateEditor';

const TEMPLATE_ID = 'tpl-1';

/** A write the offline queue holds: it resolves with its payload null. */
const queued = (document: DocumentNode, field: string): MockedResponse => ({
  request: { query: document, variables: () => true },
  result: { data: { [field]: null } },
  maxUsageCount: Number.POSITIVE_INFINITY,
});

/** The server refusing a write with a field it can name. */
const refused = (
  document: DocumentNode,
  field: string,
  path: string,
): MockedResponse => ({
  request: { query: document, variables: () => true },
  result: {
    data: {
      [field]: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'nope',
        issues: [{ path }],
      },
    },
  },
});

const conflict = (field: string) => ({
  data: {
    [field]: {
      __typename: 'ConflictError',
      code: ErrorCode.VersionConflict,
      message: 'raw server English',
    },
  },
});

/** The template at version 3 with one recipe-backed and one custom meal. */
const landTemplate = () =>
  landTemplates(
    [templateRow({ id: TEMPLATE_ID, version: 3, name: 'Weeknight Dinners' })],
    [
      templateDinner({
        id: 'item-1',
        templateId: TEMPLATE_ID,
        version: 2,
        recipe: { __typename: 'Recipe', version: 1, id: 'recipe-1' },
      }),
      templateDinner({
        id: 'item-2',
        templateId: TEMPLATE_ID,
        version: 2,
        dayOffset: 1,
        customMealName: 'Leftovers',
        recipe: null,
      }),
    ],
  );

const renderEditor = (operationMocks: MockedResponse[] = []) =>
  renderHookWithApollo(() => useMealTemplateEditor(), { operationMocks });

const mealIds = () => heldTemplateMeals(TEMPLATE_ID).map(meal => meal.id);

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'a@b.c',
      displayName: 'Cook',
      emailVerified: true,
      onBoarded: true,
    },
  });
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null });
});

describe('createTemplate', () => {
  it('returns the minted id and shows the template while the create is queued', async () => {
    const { result } = renderEditor([
      queued(CreateMealTemplateDocument, 'createMealTemplate'),
    ]);

    const id = await settledInAct(() =>
      result.current.createTemplate({
        name: 'New',
        category: TemplateCategory.Weekly,
        items: [],
      }),
    );

    expect(id).toEqual(expect.any(String));
    expect(heldMealTemplate(id ?? '')).toMatchObject({ name: 'New' });
  });

  it('returns null and shows nothing once refused', async () => {
    const { result } = renderEditor([
      refused(CreateMealTemplateDocument, 'createMealTemplate', 'name'),
    ]);

    const id = await settledInAct(() =>
      result.current.createTemplate({
        name: '',
        category: TemplateCategory.Weekly,
        items: [],
      }),
    );

    expect(id).toBeNull();
  });
});

describe('updateTemplate', () => {
  it('shows the change at once and keeps it while queued, sent at the held version', async () => {
    landTemplate();
    const update = recordMock(UpdateMealTemplateDocument, {
      data: { updateMealTemplate: null },
      partial: true,
    });
    const { result } = renderEditor([update.mock]);

    const ok = await settledInAct(() =>
      result.current.updateTemplate(TEMPLATE_ID, { name: 'Renamed' }),
    );

    expect(ok).toBe(true);
    expect(update.fired).toEqual([
      { input: { id: TEMPLATE_ID, name: 'Renamed', version: 3 } },
    ]);
    expect(heldMealTemplate(TEMPLATE_ID)?.name).toBe('Renamed');
  });

  it('puts the template back and returns false when refused', async () => {
    landTemplate();
    const { result } = renderEditor([
      refused(UpdateMealTemplateDocument, 'updateMealTemplate', 'name'),
    ]);

    const ok = await settledInAct(() =>
      result.current.updateTemplate(TEMPLATE_ID, { name: 'Renamed' }),
    );

    expect(ok).toBe(false);
    expect(heldMealTemplate(TEMPLATE_ID)?.name).toBe('Weeknight Dinners');
  });

  it('sends nothing for a template the device does not hold', async () => {
    const update = recordMock(UpdateMealTemplateDocument, {
      data: { updateMealTemplate: null },
      partial: true,
    });
    const { result } = renderEditor([update.mock]);

    const ok = await settledInAct(() =>
      result.current.updateTemplate(TEMPLATE_ID, { name: 'Renamed' }),
    );

    expect(ok).toBe(false);
    expect(update.fired).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('mealTemplateBuilder.failedToSave'),
    );
  });

  // Another member renamed it since it was read: the feed brings theirs.
  it('says the rename was not saved when refused at a stale version, and counts the refusal', async () => {
    landTemplate();
    const update = recordMock(UpdateMealTemplateDocument, {
      ...conflict('updateMealTemplate'),
    });
    const { result } = renderEditor([update.mock]);

    const ok = await settledInAct(() =>
      result.current.updateTemplate(TEMPLATE_ID, { name: 'Renamed' }),
    );

    expect(ok).toBe(false);
    expect(heldMealTemplate(TEMPLATE_ID)).toMatchObject({
      name: 'Weeknight Dinners',
      version: 3,
    });
    expect(result.current.latestRead).toBe(1);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('errors.changedElsewhereTitle'),
      t('errors.changedElsewhereLatestShown'),
    );
  });
});

describe('addItem', () => {
  const add = {
    templateId: TEMPLATE_ID,
    dayOffset: 2,
    mealType: MealType.Breakfast,
    meal: { customMealName: 'Oats' },
    servings: 1,
  };

  it('lists the meal on the template while its add is queued', async () => {
    landTemplate();
    const { result } = renderEditor([
      queued(CreateMealTemplateItemDocument, 'createMealTemplateItem'),
    ]);

    const ok = await settledInAct(() => result.current.addItem(add));

    expect(ok).toBe(true);
    expect(mealIds()).toHaveLength(3);
  });

  it('takes a refused add back off and returns false', async () => {
    landTemplate();
    const { result } = renderEditor([
      refused(
        CreateMealTemplateItemDocument,
        'createMealTemplateItem',
        'mealType',
      ),
    ]);

    const ok = await settledInAct(() => result.current.addItem(add));

    expect(ok).toBe(false);
    expect(mealIds().sort()).toEqual(['item-1', 'item-2']);
  });
});

describe('updateItem maps the @oneOf meal ref onto both fields', () => {
  const queuedUpdate = () =>
    queued(UpdateMealTemplateItemDocument, 'updateMealTemplateItem');

  it('clears the recipe when the meal becomes a custom one', async () => {
    landTemplate();
    const { result } = renderEditor([queuedUpdate()]);

    await settledInAct(() =>
      result.current.updateItem({
        id: 'item-1',
        meal: { customMealName: 'Leftovers' },
      }),
    );

    // The recipe it replaced must not survive, or the meal still reads as it.
    expect(heldTemplateMeal('item-1')).toMatchObject({
      customMealName: 'Leftovers',
      recipe: null,
    });
  });

  it('sets the recipe when the meal becomes recipe-backed', async () => {
    landTemplate();
    const { result } = renderEditor([queuedUpdate()]);

    await settledInAct(() =>
      result.current.updateItem({
        id: 'item-2',
        meal: { recipeId: 'recipe-1' },
      }),
    );

    expect(heldTemplateMeal('item-2')).toMatchObject({
      customMealName: null,
      recipe: { id: 'recipe-1' },
    });
  });

  it('keeps the recipe when an edit omits the meal', async () => {
    landTemplate();
    const { result } = renderEditor([queuedUpdate()]);

    await settledInAct(() =>
      result.current.updateItem({ id: 'item-1', servings: 5 }),
    );

    expect(heldTemplateMeal('item-1')).toMatchObject({
      servings: 5,
      recipe: { id: 'recipe-1' },
    });
  });

  it('sends the meal at the version the row holds', async () => {
    landTemplate();
    const update = recordMock(UpdateMealTemplateItemDocument, {
      data: { updateMealTemplateItem: null },
      partial: true,
    });
    const { result } = renderEditor([update.mock]);

    await settledInAct(() =>
      result.current.updateItem({ id: 'item-1', servings: 6 }),
    );

    expect(update.fired).toEqual([
      { input: { id: 'item-1', servings: 6, version: 2 } },
    ]);
  });

  it('sends no edit of a meal the device does not hold', async () => {
    const update = recordMock(UpdateMealTemplateItemDocument, {
      data: { updateMealTemplateItem: null },
      partial: true,
    });
    const { result } = renderEditor([update.mock]);

    const ok = await settledInAct(() =>
      result.current.updateItem({ id: 'item-9', servings: 6 }),
    );

    expect(ok).toBe(false);
    expect(update.fired).toEqual([]);
  });

  // Only the template's own save shows the latest; a meal's edit just says so.
  it('puts the meal back and says the edit was not saved when refused at a stale version', async () => {
    landTemplate();
    const update = recordMock(UpdateMealTemplateItemDocument, {
      ...conflict('updateMealTemplateItem'),
    });
    const { result } = renderEditor([update.mock]);

    const ok = await settledInAct(() =>
      result.current.updateItem({ id: 'item-1', servings: 6 }),
    );

    expect(ok).toBe(false);
    expect(heldTemplateMeal('item-1')).toMatchObject({
      servings: 2,
      version: 2,
    });
    expect(alertService.alert).toHaveBeenCalledWith(
      t('errors.changedElsewhereTitle'),
      getVersionConflictMessage(),
    );
  });
});

describe('removeItem', () => {
  it('takes the meal off at once, and keeps it off while queued', async () => {
    landTemplate();
    const { result } = renderEditor([
      queued(DeleteMealTemplateItemDocument, 'deleteMealTemplateItem'),
    ]);

    const ok = await settledInAct(() => result.current.removeItem('item-1'));

    expect(ok).toBe(true);
    expect(mealIds()).toEqual(['item-2']);
  });

  it('puts a refused removal back', async () => {
    landTemplate();
    const { result } = renderEditor([
      refused(DeleteMealTemplateItemDocument, 'deleteMealTemplateItem', 'id'),
    ]);

    const ok = await settledInAct(() => result.current.removeItem('item-1'));

    expect(ok).toBe(false);
    expect(mealIds().sort()).toEqual(['item-1', 'item-2']);
  });
});

describe('readRecipeName', () => {
  it('reads a picked recipe name from its held card, empty when unseen', () => {
    const cache = seedCache([
      {
        fragment: PlannedRecipe_RecipeFragmentDoc,
        fragmentName: 'PlannedRecipe_recipe',
        data: {
          __typename: 'Recipe',
          version: 1,
          id: 'recipe-1',
          name: 'Carbonara',
          imageUrl: null,
          servings: 4,
          totalTimeMinutes: 25,
        },
      },
    ]);
    const { result } = renderHookWithApollo(() => useMealTemplateEditor(), {
      cache,
    });

    expect(result.current.readRecipeName('recipe-1')).toBe('Carbonara');
    expect(result.current.readRecipeName('recipe-unknown')).toBe('');
  });
});
