import { Text } from '#components/atoms/Text';
import { act, screen, within } from '@testing-library/react-native';
import { useTabBarAddMenu } from '#hooks/navigation/useTabBarAddMenu';
import { pressAdd } from '#/test-utils/builders/homeTabs';
import { anAccount } from '#/test-utils/builders/account';
import {
  apiBecameReachable,
  appForegrounded,
  EdgeServer,
  renderScreenOnDevice,
  settled,
} from '#/test-utils/builders/renderOnDevice';
import { useRecipeMissingIngredients } from '#features/recipes/hooks/useRecipeMissingIngredients';
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import { navigationRef } from '#services/NavigationService';
import { kitTestIDs } from '#components/testIDs';
import { t } from '#i18n';

/** Stands in for a tab's screen: what a recipe lacks, as the server matched it. */
function Missing({ recipeId }: { recipeId: string }) {
  const missing = useRecipeMissingIngredients(recipeId);
  return <Text>{missing ? [...missing].join(', ') : 'Not known'}</Text>;
}

/** Two entries, so the tab bar's `+` opens them as a menu. */
const MENU = ['a', 'b'].map(key => ({
  key,
  label: key,
  icon: 'add',
  onPress: () => undefined,
}));

/** A tab: its name, what it asks, and a menu on the tab bar's `+`. */
function MockTab({ id }: { id: string }) {
  useTabBarAddMenu(MENU);
  return (
    <>
      <Text>{`${id} tab`}</Text>
      <Missing recipeId={id} />
    </>
  );
}

function mockTab(id: string) {
  return <MockTab id={id} />;
}

// Each home tab stands in for its stack: what the tab asks, by its own id.
jest.mock('../TodayStack', () => ({ TodayStack: () => mockTab('today') }));
jest.mock('../PantryStack', () => ({ PantryStack: () => mockTab('pantry') }));
jest.mock('../ShoppingListStack', () => ({
  ShoppingListStack: () => mockTab('lists'),
}));
jest.mock('../RecipeStack', () => ({ RecipeStack: () => mockTab('recipes') }));
jest.mock('../MealPlanStack', () => ({
  MealPlanStack: () => mockTab('plans'),
}));

import { HomeTabs } from '../HomeTabs';
import { TAB_FEATURES } from '#features/registry';
import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';

const showTab = (tab: 'Today' | 'Pantry') => {
  act(() => {
    navigationRef.navigate('Home', { screen: tab });
  });
};

/** The app's tabs over a server that answers what each tab asks. */
const openTabs = () => {
  const server = new EdgeServer().answersFrom(
    RecipeMissingIngredientsDocument,
    ({ id }) => ({
      recipe: { id, missingIngredientsConnection: { edges: [] } },
    }),
  );
  renderScreenOnDevice(
    HomeTabs,
    { name: 'Home' },
    { seed: [anAccount({ id: 'user-1' })], link: server.link },
  );
  return server;
};

describe('HomeTabs', () => {
  // The `screens` literal is the one thing the registry cannot build, because
  // react-navigation infers per-tab param types only from a literal shape. So
  // the tab bar is held to the registry here — including ORDER, which is what
  // `tab.order` decides — rather than hoping nobody adds a tab to one and not
  // the other.
  it('shows the enabled tab features in the tab bar, in manifest order', async () => {
    const server = new EdgeServer().answersFrom(
      RecipeMissingIngredientsDocument,
      ({ id }) => ({
        recipe: { id, missingIngredientsConnection: { edges: [] } },
      }),
    );
    renderScreenOnDevice(
      HomeTabs,
      { name: 'Home' },
      { seed: [anAccount({ id: 'user-1' })], link: server.link },
    );
    // A tab's screen renders, and asks, once its navigator has committed.
    await server.requested(RecipeMissingIngredientsDocument);

    const tabs = within(screen.getByTestId(kitTestIDs.tabBar)).getAllByRole(
      'button',
    );
    expect(tabs.map(tab => tab.props.accessibilityLabel)).toEqual(
      TAB_FEATURES.map(feature => t(feature.tab.titleKey)),
    );
  });

  // A push names its tab and screen as strings, which the navigator's types
  // cannot check, so each is held to the feature's own tab here.
  it("opens a feature's push on that feature's tab, at its main screen", () => {
    const routes = STATIC_FEATURE_REGISTRY.flatMap(feature =>
      feature.pushRoute ? [{ id: feature.id, route: feature.pushRoute }] : [],
    );
    expect(routes.length).toBeGreaterThan(0);
    for (const { id, route } of routes) {
      const tab = TAB_FEATURES.find(feature => feature.id === id)?.tab;
      expect({ tab: route.tab, screen: route.screen }).toEqual({
        tab: tab?.screenName,
        screen: tab?.mainScreen,
      });
    }
  });

  // `'pause'` (React.Activity) tears down every layout effect in the blurred
  // subtree and re-runs them all in one synchronous commit on resume. Across
  // four FlashLists plus every mounted cell's own animation/gesture effects
  // that freezes the JS thread for seconds on a tab switch, so this navigator
  // deliberately opts out. See `.claude/rules/navigation.md`.
  // Mounted while hidden, a tab's queries stay active: its scope is what lets
  // a resync leave them until it is shown.
  it.each([
    ['the app comes back to the foreground', appForegrounded],
    ['the API can be reached again', apiBecameReachable],
  ])(
    "leaves a hidden tab's query until the tab is shown, when %s",
    async (_, resync) => {
      const server = new EdgeServer().answersFrom(
        RecipeMissingIngredientsDocument,
        ({ id }) => ({
          recipe: { id, missingIngredientsConnection: { edges: [] } },
        }),
      );
      const asked = () =>
        server
          .requestsFor(RecipeMissingIngredientsDocument)
          .map(({ id }) => id);
      // The resync reads which tab is on screen from the app's tabs.
      renderScreenOnDevice(
        HomeTabs,
        { name: 'Home' },
        {
          seed: [anAccount({ id: 'user-1' })],
          link: server.link,
          resync: true,
        },
      );
      // A tab's screen renders, and asks, once its navigator has committed.
      await server.requested(RecipeMissingIngredientsDocument);
      await server.answered(RecipeMissingIngredientsDocument);
      showTab('Pantry');
      await server.requested(RecipeMissingIngredientsDocument, 2);
      await server.answered(RecipeMissingIngredientsDocument, 2);

      await resync();
      await server.answered(RecipeMissingIngredientsDocument, 3);
      await settled();
      expect(asked()).toEqual(['today', 'pantry', 'pantry']);

      showTab('Today');
      await server.answered(RecipeMissingIngredientsDocument, 4);
      expect(asked()).toEqual(['today', 'pantry', 'pantry', 'today']);
    },
  );

  it('mounts a tab once it is first shown, and draws no header over it', async () => {
    const server = openTabs();
    await server.answered(RecipeMissingIngredientsDocument);

    expect(screen.getByText('today tab')).toBeVisible();
    expect(
      screen.queryByText('pantry tab', { includeHiddenElements: true }),
    ).toBeNull();
    expect(screen.queryAllByRole('heading')).toEqual([]);

    showTab('Pantry');

    expect(screen.getByText('pantry tab')).toBeVisible();
  });

  it('takes the tab out of either screen reader while the add menu covers it', async () => {
    const server = openTabs();
    await server.answered(RecipeMissingIngredientsDocument);
    /** The tab's own wrapper: the nearest view above it that hides it. */
    const wrapper = () => {
      let node = screen.getByText('today tab', {
        includeHiddenElements: true,
      }).parent;
      while (node && node.props.importantForAccessibility === undefined) {
        node = node.parent;
      }
      if (!node) throw new Error('the tab has no wrapper');
      return node.props;
    };
    expect(screen.getByText('today tab')).toBeVisible();

    await pressAdd();

    expect(screen.queryByText('today tab')).toBeNull();
    expect(wrapper()).toMatchObject({
      importantForAccessibility: 'no-hide-descendants',
      accessibilityElementsHidden: true,
    });
  });
});
