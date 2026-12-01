import React from 'react';
import type { NavigationState, Route } from 'react-native-tab-view';
import { ModeTabs } from '#components/molecules/ModeTabs';
import { IconButton } from '#components/atoms/IconButton';
import { TextLink } from '#components/atoms/TextLink';
import { kitTestIDs } from '#components/testIDs';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';

/** A labelled action after the tabs, or an icon-only one its `accessibilityLabel` names. */
export type TabBarAction = {
  iconLibrary?: string;
  onPress: () => void;
  testID?: string;
  disabled?: boolean;
} & (
  | { label: string; icon?: string; accessibilityLabel?: string }
  | { label?: undefined; icon: string; accessibilityLabel: string }
);

interface FilterTabBarRoute<TKey extends string> extends Route {
  key: TKey;
  title: string;
}

interface FilterTabBarProps<TKey extends string> {
  navigationState: NavigationState<FilterTabBarRoute<TKey>>;
  jumpTo: (key: TKey) => void;
  counts?: Partial<Record<TKey, number>>;
  actionButtons?: TabBarAction[];
}

export function FilterTabBar<TKey extends string>({
  navigationState,
  jumpTo,
  counts,
  actionButtons,
}: FilterTabBarProps<TKey>) {
  const { routes, index } = navigationState;
  const titleOf = (key: TKey) =>
    routes.find(route => route.key === key)?.title ?? key;
  const current = routes[index]?.key;
  if (current === undefined) return null;

  // A mode switch, so tabs, not filter chips: the two are the list's two views,
  // not narrowings of one.
  return (
    <ModeTabs<TKey>
      options={routes.map(route => route.key)}
      value={current}
      onChange={jumpTo}
      formatLabel={titleOf}
      countOf={counts ? key => counts[key] : undefined}
      tabTestID={key =>
        kitTestIDs.filterTab(shoppingListTestIDs.tabBarPrefix, key)
      }
      trailing={actionButtons?.map((btn, idx) => {
        const testID = btn.testID ?? shoppingListTestIDs.tabBarAction(idx);
        return btn.label === undefined ? (
          <IconButton
            key={testID}
            name={btn.icon}
            library={btn.iconLibrary}
            tone="primary"
            onPress={btn.onPress}
            disabled={btn.disabled}
            accessibilityLabel={btn.accessibilityLabel}
            testID={testID}
            // Beside another target its start stays whole.
            pulled={idx === actionButtons.length - 1 && 'end'}
          />
        ) : (
          <TextLink
            key={testID}
            label={btn.label}
            onPress={btn.onPress}
            disabled={btn.disabled}
            accessibilityLabel={btn.accessibilityLabel}
            testID={testID}
          />
        );
      })}
    />
  );
}
