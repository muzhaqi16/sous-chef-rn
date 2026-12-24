import { act, screen, within } from '@testing-library/react-native';
import { pressAdd } from '#/test-utils/builders/homeTabs';
import { anAccount } from '#/test-utils/builders/account';
import {
  apiBecameReachable,
  appForegrounded,
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { todayTestIDs } from '#features/today/testIDs';
import { MealTimesDocument } from '#features/mealPlan/hooks/useMealIsOver.generated';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { navigationRef } from '#services/NavigationService';
import { kitTestIDs } from '#components/testIDs';
import { t } from '#i18n';
import { HomeTabs } from '../HomeTabs';
import { TAB_FEATURES } from '#features/registry';
import { STATIC_FEATURE_REGISTRY } from '#features/registry.static';

const showTab = (tab: 'Today' | 'Pantry') => {
  act(() => {
    navigationRef.navigate('Home', { screen: tab });
  });
};

/**
 * The app's tabs over a server that answers what Today reads from it, its meal
 * times, and the session's flags, read whichever tab shows.
 */
const openTabs = ({ resync = false } = {}) => {
  const server = new EdgeServer()
    .answers(MealTimesDocument, {})
    .answers(MyFeatureFlagsDocument, {});
  renderScreenOnDevice(
    HomeTabs,
    { name: 'Home' },
    { seed: [anAccount({ id: 'user-1' })], link: server.link, resync },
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
    const server = openTabs();
    // A tab's screen renders, and asks, once its navigator has committed.
    await server.answered(MealTimesDocument);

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
      // The resync reads which tab is on screen from the app's tabs.
      const server = openTabs({ resync: true });
      await server.answered(MealTimesDocument);
      await server.answered(MyFeatureFlagsDocument);
      showTab('Pantry');

      await resync();
      await server.answered(MyFeatureFlagsDocument, 2);
      expect(server.requestsFor(MealTimesDocument)).toHaveLength(1);

      showTab('Today');
      await server.answered(MealTimesDocument, 2);
    },
  );

  it('mounts a tab once it is first shown, and draws no header over it', async () => {
    const server = openTabs();
    await server.answered(MealTimesDocument);

    expect(screen.getByTestId(todayTestIDs.screen)).toBeVisible();
    expect(
      screen.queryByTestId(pantryTestIDs.screen, {
        includeHiddenElements: true,
      }),
    ).toBeNull();
    expect(screen.queryAllByRole('heading')).toEqual([]);

    showTab('Pantry');

    expect(screen.getByTestId(pantryTestIDs.screen)).toBeVisible();
  });

  it('takes the tab out of either screen reader while the add menu covers it', async () => {
    const server = openTabs();
    await server.answered(MealTimesDocument);
    /** The tab's own wrapper: the nearest view above it that hides it. */
    const wrapper = () => {
      let node = screen.getByTestId(todayTestIDs.screen, {
        includeHiddenElements: true,
      }).parent;
      while (node && node.props.importantForAccessibility === undefined) {
        node = node.parent;
      }
      if (!node) throw new Error('the tab has no wrapper');
      return node.props;
    };
    expect(screen.getByTestId(todayTestIDs.screen)).toBeVisible();

    await pressAdd();

    expect(screen.queryByTestId(todayTestIDs.screen)).toBeNull();
    expect(wrapper()).toMatchObject({
      importantForAccessibility: 'no-hide-descendants',
      accessibilityElementsHidden: true,
    });
  });
});
