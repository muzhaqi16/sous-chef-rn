import { screen, userEvent } from '@testing-library/react-native';
import { kitTestIDs } from '#components/testIDs';
import { HomeTabs, type HomeTabsParams } from '#navigation/stacks/HomeTabs';
import { renderScreenOnDevice } from './renderOnDevice';

type ScreenOptions = NonNullable<Parameters<typeof renderScreenOnDevice>[2]>;

/**
 * A tab's root screen as the app shows it: in the app's tabs, its tab bar
 * beneath it, on the route `at` of the tab's stack. Only the tab shown mounts.
 */
export function renderTabOnDevice(
  tab: keyof HomeTabsParams,
  at: { name: string; params?: object },
  options: ScreenOptions = {},
) {
  return renderScreenOnDevice(
    HomeTabs,
    {
      name: 'Home',
      params: { screen: tab, params: { screen: at.name, params: at.params } },
    },
    options,
  );
}

/** Taps the tab bar's `+`: it opens the tab's menu, or runs its one action. */
export function pressAdd(): Promise<void> {
  return userEvent
    .setup()
    .press(screen.getByTestId(kitTestIDs.tabBarAddButton));
}

/**
 * The entries of the open `+` menu as a screen reader names them, from the `+`
 * up: the menu sits its first entry lowest.
 */
export function addMenuEntries(): string[] {
  return screen
    .getAllByRole('menuitem')
    .map(entry => String(entry.props.accessibilityLabel))
    .reverse();
}
