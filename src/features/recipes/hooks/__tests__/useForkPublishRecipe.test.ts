import { act } from '@testing-library/react-native';
import type { OperationVariables } from '@apollo/client';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { seedDevice } from '#/test-utils/builders/seed';
import { aRecipe, type RecipeLineSeed } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
  settled,
} from '#/test-utils/builders/renderOnDevice';
import {
  MAX_RECIPE_INGREDIENTS,
  RECIPE_INGREDIENTS_PAGE_SIZE,
} from '#domain/recipeIngredientsPaging';
import {
  ForkRecipeDocument,
  UpdateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { useRecipeManagement } from '#features/recipes/screens/useRecipeManagement';
import { ErrorCode, RecipeStatus } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { recordApiReachability } from '#store/networkAccessors';
import { isRecord } from '#utils/isRecord';
import { useForkRecipe } from '../useForkRecipe';
import { usePublishRecipe } from '#features/recipes/offline/recipeEdits';
import { useRecipeData } from '../useRecipeData';

const t = translateIn('recipes');

const TOMATOES: RecipeLineSeed = { id: 'ri-1', name: 'Tomatoes' };

/** The recipe forked and published: one ingredient, all of it on the device. */
const soup = ({
  status = RecipeStatus.Published,
  lines = [TOMATOES],
}: { status?: RecipeStatus; lines?: readonly RecipeLineSeed[] } = {}) =>
  aRecipe({ id: 'recipe-1', name: 'Soup', status, version: 3, lines });

/** The server takes the write in, as with the API down it is queued. */
const QUEUED = { forkRecipe: null };

/** The input a request sent. */
const inputOf = (variables: OperationVariables) =>
  isRecord(variables.input) ? variables.input : {};

/**
 * The fork and the publish, beside My Recipes and the page of the recipe
 * `show` names (the source, until then), as they read the device.
 */
function renderRecipes(server: EdgeServer, ...held: ReturnType<typeof soup>[]) {
  let shown = 'recipe-1';
  const view = renderHookOnDevice(
    () => {
      const page = useRecipeData({
        recipeId: shown,
        hint: undefined,
        openFailure: null,
      });
      return {
        ...useForkRecipe(),
        ...usePublishRecipe(),
        mine: useRecipeManagement('').recipes.map(
          ({ id, name, status, forkedFromName }) => ({
            id,
            name,
            status,
            forkedFromName,
          }),
        ),
        title: page.displayData?.title,
        status: page.displayData?.status,
        lines: page.lines.map(line => line.name),
      };
    },
    { seed: [anAccount({ id: 'user-1' }), ...held], link: server.link },
  );
  return {
    result: view.result,
    show: async (recipeId: string) => {
      shown = recipeId;
      view.rerender({});
      await settled();
    },
  };
}

/** The id a fork sent as its copy's. */
const copyIdOf = (server: EdgeServer) => {
  const [sent] = server.requestsFor(ForkRecipeDocument);
  return sent ? String(inputOf(sent).newRecipeId) : '';
};

afterEach(() => {
  recordApiReachability(null);
  jest.clearAllMocks();
});

describe('useForkRecipe', () => {
  beforeEach(() => {
    recordApiReachability(false);
  });

  const fork = async (rendered: ReturnType<typeof renderRecipes>) => {
    let id: string | null = 'unset';
    await act(async () => {
      id = await rendered.result.current.forkRecipe('recipe-1');
    });
    return id;
  };

  it('sends the minted id as newRecipeId and shows the copy, with the API unreachable', async () => {
    const server = new EdgeServer().answers(ForkRecipeDocument, QUEUED);
    const rendered = renderRecipes(server, soup());

    const id = await fork(rendered);
    await rendered.show(id ?? '');

    // The source is forked FROM `id`; the row it creates is named separately,
    // which is what makes a replay converge instead of forking twice.
    expect(server.requestsFor(ForkRecipeDocument).map(inputOf)).toEqual([
      { id: 'recipe-1', newRecipeId: id },
    ]);
    // The copy is the person's draft, held before any server answer.
    expect(rendered.result.current.mine).toEqual([
      {
        id,
        name: 'Soup (my version)',
        status: RecipeStatus.Draft,
        forkedFromName: 'Soup',
      },
    ]);
    expect(rendered.result.current.lines).toEqual(['Tomatoes']);
  });

  it('refuses offline when the device does not hold the source, without sending', async () => {
    const server = new EdgeServer().answers(ForkRecipeDocument, QUEUED);

    expect(await fork(renderRecipes(server))).toBeNull();
    expect(server.requestsFor(ForkRecipeDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledWith(
      t('recipes.forkNeedsConnection'),
    );
  });

  it('offers an account to copy a recipe only the server holds', async () => {
    const server = new EdgeServer().answers(ForkRecipeDocument, QUEUED);
    const rendered = renderRecipes(server);
    act(() => seedDevice(aDeviceProfile({ id: 'user-1' })));

    expect(await fork(rendered)).toBeNull();
    expect(server.requestsFor(ForkRecipeDocument)).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('withoutAccount.neededTitle'),
      t('withoutAccount.neededBody'),
      expect.any(Array),
    );
  });

  it('online, asks the server to copy a recipe the device does not hold', async () => {
    recordApiReachability(true);
    const server = new EdgeServer().answersFrom(ForkRecipeDocument, sent => ({
      forkRecipe: {
        __typename: 'ForkRecipePayload',
        recipe: { id: String(inputOf(sent).newRecipeId), name: 'Copied' },
      },
    }));
    const rendered = renderRecipes(server);

    const id = await fork(rendered);
    await rendered.show(id ?? '');

    expect(id).toBe(copyIdOf(server));
    // The answer's copy lands on the device.
    expect(rendered.result.current.title).toBe('Copied');
  });

  // The server copies at most this many lines, so a copy of more would show a
  // list the server never makes.
  it('refuses a source over the ingredient limit, without sending', async () => {
    const server = new EdgeServer().answers(ForkRecipeDocument, QUEUED);
    const lines = Array.from(
      { length: MAX_RECIPE_INGREDIENTS + 1 },
      (_, n): RecipeLineSeed => ({ id: `ri-${n}`, name: `Line ${n}` }),
    );

    expect(await fork(renderRecipes(server, soup({ lines })))).toBeNull();
    expect(server.requestsFor(ForkRecipeDocument)).toEqual([]);
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(toastService.error).toHaveBeenCalledWith(
      t('recipes.ingredientsOverLimit', { count: MAX_RECIPE_INGREDIENTS }),
    );
  });

  it('returns null and drops the copy when the fork is refused', async () => {
    recordApiReachability(true);
    const server = new EdgeServer().answers(ForkRecipeDocument, {
      forkRecipe: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        message: 'nope',
      },
    });
    const rendered = renderRecipes(server, soup());

    expect(await fork(rendered)).toBeNull();
    await rendered.show(copyIdOf(server));

    expect(rendered.result.current.mine).toEqual([]);
    expect(rendered.result.current.lines).toEqual([]);
    // Reported once, in the app's words.
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'nope',
    );
  });

  it('drops the copy and reports once when the fork fails', async () => {
    recordApiReachability(true);
    const server = new EdgeServer().fails(
      ForkRecipeDocument,
      new Error('network down'),
    );
    const rendered = renderRecipes(server, soup());

    expect(await fork(rendered)).toBeNull();
    await settled();

    expect(rendered.result.current.mine).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});

describe('usePublishRecipe', () => {
  const submit = async (
    rendered: ReturnType<typeof renderRecipes>,
    submitted: boolean,
  ) => {
    let ok: boolean | undefined;
    await act(async () => {
      ok = await rendered.result.current.setSubmitted('recipe-1', submitted);
    });
    return ok;
  };

  /** The server takes the update in, as with the API down it is queued. */
  const queued = () =>
    new EdgeServer().answers(UpdateRecipeDocument, { updateRecipe: null });

  // A submission lands in PENDING_REVIEW until a moderator approves, so the
  // row must not claim the recipe is published while it waits.
  it('shows a submitted draft in review before the server answers', async () => {
    const rendered = renderRecipes(
      queued(),
      soup({ status: RecipeStatus.Draft }),
    );

    await submit(rendered, true);

    expect(rendered.result.current.status).toBe(RecipeStatus.PendingReview);
  });

  it('states the held version, and returns true when the submission is queued', async () => {
    const server = queued();

    const ok = await submit(renderRecipes(server, soup()), true);

    expect(ok).toBe(true);
    // The API refuses an edit that states no version.
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([
      {
        input: { id: 'recipe-1', status: RecipeStatus.Published, version: 3 },
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
    ]);
  });

  it('returns false and puts the status back when the update is refused', async () => {
    const server = new EdgeServer().answers(UpdateRecipeDocument, {
      updateRecipe: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        issues: [{ path: 'status' }],
      },
    });
    const rendered = renderRecipes(server, soup());

    const ok = await submit(rendered, false);

    expect(ok).toBe(false);
    // The refusal, not an unsent write, is what failed it.
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([
      {
        input: { id: 'recipe-1', status: RecipeStatus.Draft, version: 3 },
        ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
      },
    ]);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(rendered.result.current.status).toBe(RecipeStatus.Published);
  });

  it('does not send a status change for a recipe whose version it never read', async () => {
    const server = queued();

    const ok = await submit(renderRecipes(server), true);

    expect(ok).toBe(false);
    expect(server.requestsFor(UpdateRecipeDocument)).toEqual([]);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
  });
});
