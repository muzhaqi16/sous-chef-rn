import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import { aHome, type HomeMemberSeed } from '#/test-utils/builders/home';
import { displayNames } from '#/test-utils/builders/itemNames';
import { aPantry } from '#/test-utils/builders/pantry';
import { aRecipeAnswer } from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
  settled,
} from '#/test-utils/builders/renderOnDevice';
import { inLanguage } from '#/test-utils/inLanguage';
import { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import {
  DietaryAlertState,
  Intolerance,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { RecipeDietaryAlertsDocument } from '../useRecipeDietaryAlerts.generated';
import { useRecipeData } from '../useRecipeData';
import { useRecipeDietaryAlerts } from '../useRecipeDietaryAlerts';

/** Tani shares a peanut allergy with the home. */
const TANI: HomeMemberSeed = {
  userId: 'u-tani',
  name: 'Tani',
  restrictions: [
    {
      id: 'r-peanut',
      intolerance: Intolerance.Peanut,
      severity: RestrictionSeverity.Allergy,
    },
  ],
};
// The home's memberships, as `aHome` names them.
const TANI_MEMBERSHIP = { id: 'member-home-1-u-tani' };
const MY_MEMBERSHIP = { id: 'member-home-1' };

const PEANUT = {
  id: 'r-peanut',
  diet: null,
  intolerance: Intolerance.Peanut,
  healthGoal: null,
  religiousDiet: null,
  item: null,
  severity: RestrictionSeverity.Allergy,
};
const BACON = {
  id: 'r-bacon',
  diet: null,
  intolerance: null,
  healthGoal: null,
  religiousDiet: null,
  item: {
    id: 'bacon',
    name: 'bacon',
    displayNames: displayNames({ es: 'panceta' }),
  },
  severity: RestrictionSeverity.Preference,
};

const row = (
  id: string,
  alerts: {
    state: DietaryAlertState;
    membership: { id: string };
    restriction: typeof PEANUT | typeof BACON;
  }[],
) => ({ node: { id, dietaryAlerts: alerts } });

const ALERTS = {
  recipe: {
    id: 'recipe-1',
    pantryMatch: { hasDietaryConflict: true },
    ingredientsConnection: {
      edges: [
        row('bacon-row', [
          {
            state: DietaryAlertState.Contains,
            membership: MY_MEMBERSHIP,
            restriction: BACON,
          },
        ]),
        row('sauce-row', [
          {
            state: DietaryAlertState.MayContain,
            membership: TANI_MEMBERSHIP,
            restriction: PEANUT,
          },
        ]),
        row('satay-row', [
          {
            state: DietaryAlertState.Contains,
            membership: TANI_MEMBERSHIP,
            restriction: PEANUT,
          },
        ]),
        row('rice-row', []),
      ],
      pageInfo: {},
      totalCount: 4,
    },
  },
};

const CLEAN = {
  recipe: {
    id: 'recipe-1',
    pantryMatch: { hasDietaryConflict: false },
    ingredientsConnection: {
      edges: [row('rice-row', [])],
      pageInfo: {},
      totalCount: 1,
    },
  },
};

/** The recipe's alerts for the selected home, once the server has answered. */
async function renderAlerts({
  server = new EdgeServer().answers(RecipeDietaryAlertsDocument, ALERTS),
  members = [TANI],
  accountHeld = true,
}: {
  server?: EdgeServer;
  members?: HomeMemberSeed[];
  /** False: the account's feed is not read yet. */
  accountHeld?: boolean;
} = {}) {
  const rendered = renderHookOnDevice(
    () => useRecipeDietaryAlerts('recipe-1'),
    {
      seed: [
        anAccount({ id: 'user-1', held: accountHeld }),
        aHome({ id: 'home-1', members }),
        aPantry({ id: 'pantry-1', selected: true }),
      ],
      link: server.link,
    },
  );
  await server.answered(RecipeDietaryAlertsDocument);
  return { ...rendered, server };
}

describe('useRecipeDietaryAlerts', () => {
  it('flags each row and says some row is flagged', async () => {
    const { result } = await renderAlerts();

    expect(result.current.check).toBe('checked');
    expect(result.current.flagged).toBe(true);
    expect(result.current.alertsFor('sauce-row')).toEqual([
      expect.objectContaining({
        memberName: 'Tani',
        state: DietaryAlertState.MayContain,
      }),
    ]);
    expect(result.current.alertsFor('rice-row')).toEqual([]);
    expect(result.current.breaksDiet).toBe(false);
  });

  it("names the food avoided in the app's language", async () => {
    const { result } = await renderAlerts();
    const what = () =>
      result.current.alertsFor('bacon-row').map(alert => alert.what);

    expect(what()).toEqual(['bacon']);
    await inLanguage('es', () => {
      expect(what()).toEqual(['panceta']);
    });
  });

  it('says the recipe breaks a restriction where no row is flagged', async () => {
    const { result, server } = await renderAlerts({
      server: new EdgeServer().answers(RecipeDietaryAlertsDocument, {
        recipe: { ...CLEAN.recipe, pantryMatch: { hasDietaryConflict: true } },
      }),
    });

    expect(server.requestsFor(RecipeDietaryAlertsDocument)).toEqual([
      expect.objectContaining({ homeId: 'home-1', pantryId: 'pantry-1' }),
    ]);
    expect(result.current.flagged).toBe(false);
    expect(result.current.breaksDiet).toBe(true);
  });

  // Under `errorPolicy: 'all'` an answer that comes with errors keeps its data
  // (a network failure drops it): never shown as a clean check.
  it('shows an answer that came with errors as possibly out of date', async () => {
    const { result } = await renderAlerts({
      server: new EdgeServer().answers(RecipeDietaryAlertsDocument, ALERTS, {
        errors: [{ message: 'restrictions unavailable' }],
      }),
    });

    expect(result.current.check).toBe('stale');
    expect(result.current.flagged).toBe(true);
  });

  it('says a refused check failed, and checks again on a retry', async () => {
    const server = new EdgeServer()
      .answers(RecipeDietaryAlertsDocument, ALERTS)
      .fails(RecipeDietaryAlertsDocument, aRefusal('INTERNAL_SERVER_ERROR'));
    const { result } = await renderAlerts({ server });
    expect(result.current.check).toBe('failed');

    server.recovers(RecipeDietaryAlertsDocument);
    await act(async () => {
      result.current.retry();
      await server.answered(RecipeDietaryAlertsDocument, 2);
    });

    expect(result.current.check).toBe('checked');
    expect(result.current.flagged).toBe(true);
  });

  it('checks nothing without a home', () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(
      () => useRecipeDietaryAlerts('recipe-1'),
      { seed: [anAccount({ id: 'user-1' })], link: server.link },
    );

    expect(result.current.check).toBe('none');
    expect(result.current.flagged).toBe(false);
    expect(server.requestsFor(RecipeDietaryAlertsDocument)).toEqual([]);
  });

  // Both reads cache the recipe's `ingredientsConnection`, whose first page a
  // write replaces: the alerts' answer must leave the recipe's own read whole,
  // or the page falls to "not found".
  it('leaves the recipe readable once its alerts land', async () => {
    const server = new EdgeServer()
      .answers(
        GetRecipeDocument,
        aRecipeAnswer({
          id: 'recipe-1',
          name: 'Satay',
          lines: ['bacon-row', 'sauce-row', 'satay-row', 'rice-row'].map(
            id => ({ id, name: id }),
          ),
        }),
      )
      .answers(RecipeDietaryAlertsDocument, ALERTS);
    const { result } = renderHookOnDevice(
      () => ({
        alerts: useRecipeDietaryAlerts('recipe-1'),
        page: useRecipeData({
          recipeId: 'recipe-1',
          hint: undefined,
          openFailure: null,
        }),
      }),
      {
        seed: [anAccount({ id: 'user-1' }), aHome({ id: 'home-1' })],
        link: server.link,
      },
    );
    await server.answered(GetRecipeDocument);
    await server.answered(RecipeDietaryAlertsDocument);
    await settled();

    expect(result.current.alerts.check).toBe('checked');
    expect(result.current.page.error).toBeNull();
    expect(result.current.page.displayData?.title).toBe('Satay');
    expect(result.current.page.displayData?.ingredients).toHaveLength(4);
  });

  describe('whether restrictions apply', () => {
    const answeredWith = async (setup: Parameters<typeof renderAlerts>[0]) => {
      const { result } = await renderAlerts({
        server: new EdgeServer().answers(RecipeDietaryAlertsDocument, CLEAN),
        ...setup,
      });
      expect(result.current.check).toBe('checked');
      return result.current;
    };

    it('is true while a restriction is in play', async () => {
      expect((await answeredWith({ members: [TANI] })).restrictionsApply).toBe(
        true,
      );
    });

    it('is true while it is not yet known whether one is', async () => {
      const unknown = await answeredWith({ members: [], accountHeld: false });

      expect(unknown.restrictionsApply).toBe(true);
    });

    it('is false when no restriction anywhere can alert', async () => {
      const none = await answeredWith({
        members: [{ userId: 'u-tani', name: 'Tani' }],
      });

      expect(none.restrictionsApply).toBe(false);
    });
  });
});
