import React from 'react';
import type { NavigationState, Route } from 'react-native-tab-view';
import { ModeTabs } from '#components/molecules/ModeTabs';
import { TextLink } from '#components/atoms/TextLink';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { kitTestIDs } from '#components/testIDs';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';

/** A labelled action after the tabs: a short one, as it takes the tabs' room. */
export interface TabBarAction {
  label: string;
  onPress: () => void;
  /** Why it cannot run now: it is disabled, and read with this. */
  disabledReason?: string;
  testID?: string;
}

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
        return (
          <TextLink
            key={testID}
            label={btn.label}
            onPress={btn.onPress}
            disabled={!!btn.disabledReason}
            accessibilityLabel={accessibilityLabelOf(
              btn.label,
              btn.disabledReason,
            )}
            testID={testID}
          />
        );
      })}
    />
  );
}
