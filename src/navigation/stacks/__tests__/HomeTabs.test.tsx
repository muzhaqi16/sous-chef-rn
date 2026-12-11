'use no memo';
import type { ReactElement, ReactNode } from 'react';
import { createStaticNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Text } from '#components/atoms/Text';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  TabBarActionsProvider,
  useTabBarSetters,
} from '#context/TabBarActionsContext';
import { anAccount } from '#/test-utils/builders/account';
import {
  apiBecameReachable,
  appForegrounded,
  EdgeServer,
  renderOnDevice,
  settled,
} from '#/test-utils/builders/renderOnDevice';
import { useRecipeMissingIngredients } from '#features/recipes/hooks/useRecipeMissingIngredients';
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import { navigationRef } from '#services/NavigationService';

// The resync reads which tab is on screen from a real container, whose
// navigators read a real safe-area context.
jest.unmock('@react-navigation/native');
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

// Capture the config `HomeTabs` hands to react-navigation, which still builds
// the real navigator from it: the screen options below, the reason this
// module exists as a literal, are otherwise unobservable.
interface TabScreenConfig {
  screen: unknown;
  options?: Record<string, unknown>;
}
interface NavigatorConfig {
  screenOptions?: Record<string, unknown>;
  screens?: Record<string, TabScreenConfig>;
  screenLayout?: (props: {
    route: { name: string };
    children: ReactNode;
  }) => ReactElement;
  tabBar?: (props: Record<string, never>) => ReactElement<{ tabs: unknown }>;
}
let mockNavigatorConfig: NavigatorConfig | undefined;

jest.mock('@react-navigation/bottom-tabs', () => {
  const tabs = jest.requireActual<
    typeof import('@react-navigation/bottom-tabs')
  >('@react-navigation/bottom-tabs');
  return {
    ...tabs,
    createBottomTabNavigator: (
      config: NavigatorConfig &
        Parameters<typeof tabs.createBottomTabNavigator>[0],
    ) => {
      mockNavigatorConfig = config;
      return tabs.createBottomTabNavigator(config);
    },
  };
});

/** Stands in for a tab's screen: what a recipe lacks, as the server matched it. */
function Missing({ recipeId }: { recipeId: string }) {
  const missing = useRecipeMissingIngredients(recipeId);
  return <Text>{missing ? [...missing].join(', ') : 'Not known'}</Text>;
}

function mockTab(id: string) {
  return <Missing recipeId={id} />;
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
import { TAB_APPEARANCE, TAB_FEATURES } from '#features/registry';
import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';

const Navigation = createStaticNavigation(
  createNativeStackNavigator({ screens: { Home: HomeTabs } }),
);

/** Stands in for the tab bar's add button, which opens the add menu. */
function AddMenuButton() {
  const { setAddMenuOpen } = useTabBarSetters();
  return <Text onPress={() => setAddMenuOpen(true)}>Add</Text>;
}

const showTab = (tab: 'Today' | 'Pantry') => {
  act(() => {
    navigationRef.navigate('Home', { screen: tab });
  });
};

describe('HomeTabs', () => {
  const screenOptions = () => mockNavigatorConfig?.screenOptions ?? {};
  const screens = () => mockNavigatorConfig?.screens ?? {};

  // The `screens` literal is the one thing the registry cannot build, because
  // react-navigation infers per-tab param types only from a literal shape. So
  // the literal and the registry are asserted to agree here — including ORDER,
  // which is what `tab.order` decides — rather than hoping nobody adds a tab to
  // one and not the other.
  it('registers exactly the enabled tab features, in manifest order', () => {
    expect(Object.keys(screens())).toEqual(
      TAB_FEATURES.map(f => f.tab.screenName),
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

  // The tab bar gets its icons, labels and reset-to-root targets from here, so a
  // manifest that forgets one would silently render a `help-circle` tab.
  it('derives tab appearance from every tab feature', () => {
    expect(TAB_APPEARANCE).toEqual(
      Object.fromEntries(
        TAB_FEATURES.map(f => [
          f.tab.screenName,
          {
            icon: f.tab.icon,
            mainScreen: f.tab.mainScreen,
            titleKey: f.tab.titleKey,
          },
        ]),
      ),
    );
    for (const { tab } of TAB_FEATURES) {
      expect(tab.mainScreen).toMatch(/Main$/);
      expect(tab.icon.inactive).toBe(`${tab.icon.active}-outline`);
    }
  });

  // `'pause'` (React.Activity) tears down every layout effect in the blurred
  // subtree and re-runs them all in one synchronous commit on resume. Across
  // four FlashLists plus every mounted cell's own animation/gesture effects
  // that freezes the JS thread for seconds on a tab switch, so this navigator
  // deliberately opts out. See CLAUDE.md's `inactiveBehavior` section.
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
      renderOnDevice(
        <TabBarActionsProvider>
          <Navigation ref={navigationRef} />
        </TabBarActionsProvider>,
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

  it('takes the tab out of either screen reader while the add menu covers it', () => {
    const layout = mockNavigatorConfig?.screenLayout;
    renderOnDevice(
      <TabBarActionsProvider>
        <AddMenuButton />
        {layout?.({ route: { name: 'Pantry' }, children: <Text>Row</Text> })}
      </TabBarActionsProvider>,
    );
    /** The tab's own wrapper: the nearest view above the row that hides it. */
    const wrapper = () => {
      let node = screen.getByText('Row', {
        includeHiddenElements: true,
      }).parent;
      while (node && node.props.importantForAccessibility === undefined) {
        node = node.parent;
      }
      if (!node) throw new Error('the tab has no wrapper');
      return node.props;
    };
    expect(screen.getByText('Row')).toBeTruthy();

    fireEvent.press(screen.getByText('Add'));

    expect(screen.queryByText('Row')).toBeNull();
    expect(wrapper()).toMatchObject({
      importantForAccessibility: 'no-hide-descendants',
      accessibilityElementsHidden: true,
    });
  });

  it('hands the tab bar its appearance', () => {
    expect(mockNavigatorConfig?.tabBar?.({}).props.tabs).toBe(TAB_APPEARANCE);
  });

  it('keeps blurred tabs mounted rather than pausing them', () => {
    expect(screenOptions().inactiveBehavior).toBe('none');
  });

  it('does not let an individual tab opt back into pausing', () => {
    const overriding = Object.entries(screens()).filter(
      ([, config]) => config.options?.inactiveBehavior !== undefined,
    );

    expect(overriding).toEqual([]);
  });

  it('renders tabs lazily and crossfades between them', () => {
    expect(screenOptions()).toMatchObject({
      lazy: true,
      animation: 'fade',
      headerShown: false,
      tabBarHideOnKeyboard: true,
    });
  });
});
