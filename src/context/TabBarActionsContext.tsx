import type { ReactNode } from 'react';
import React, { createContext, useContext, useState } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import type { IconLibrary } from '#components/atoms/Icon';
import type { TargetRect } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { TAB_BAR_HEIGHT } from '#constants/layout';
import { createValueContext } from '#hooks/utils/createValueContext';

/**
 * The tab bar's floating add button, split into a stable setters context and a
 * derived state context — most consumers need only the setters and so do not
 * re-render on a tab switch.
 */

interface AddButtonConfig {
  icon: string;
  iconLibrary: IconLibrary;
}

/** One entry of a tab's add menu. */
export interface TabBarAddAction {
  /** Unique within the menu. */
  key: string;
  label: string;
  icon: string;
  iconLibrary?: IconLibrary;
  onPress: () => void;
  /** Set while the action cannot run: the entry is disabled and shows it. */
  disabledReason?: string;
  /**
   * The action waits on data still loading rather than on a refusal, so an add
   * handed over from another tab waits for it instead of showing the reason.
   */
  pending?: boolean;
  testID?: string;
}

/**
 * Whether the `+` opens a menu of these actions. One action runs at once, and
 * actions all refused for the same reason say it instead of listing it.
 */
export function opensAddMenu(actions: readonly TabBarAddAction[]): boolean {
  const [first, ...rest] = actions;
  if (!first || rest.length === 0) return false;
  const refusal = first.disabledReason;
  const refusedAlike =
    !!refusal &&
    actions.every(
      action => !action.pending && action.disabledReason === refusal,
    );
  return !refusedAlike;
}

interface TabBarSettersContextType {
  setActiveTab: (tabName: string) => void;
  setOverlayOpen: (isOpen: boolean) => void;
  setAddButtonRect: (rect: TargetRect) => void;
  /** A tab's add menu; undefined removes it. Kept per tab, so it survives blur. */
  setAddMenu: (
    tab: string,
    actions: readonly TabBarAddAction[] | undefined,
  ) => void;
  /** Opens `tab`'s menu, shown once that tab is the active one. */
  openAddMenu: (tab: string) => void;
  /** Closes `tab`'s menu, never one another tab has opened since. */
  closeAddMenu: (tab: string) => void;
  /** The bar's laid-out height, which a label wrapping at large text grows. */
  setTabBarHeight: (height: number) => void;
  /** Written from screens' scroll worklets on the UI thread; no JS re-renders. */
  scrollTabBarHidden: SharedValue<boolean>;
}

interface TabBarStateContextType {
  showAddButton: boolean;
  addButtonConfig: AddButtonConfig;

  /** The active tab's add actions; `opensAddMenu` says if the `+` lists them. */
  addMenu?: readonly TabBarAddAction[];
  /** The active tab's menu is on screen: opened, with actions to list. */
  isAddMenuOpen: boolean;

  activeTab: string;
  isOverlayOpen: boolean;
  addButtonRect: TargetRect | null;
}

const TabBarSettersContext = createContext<
  TabBarSettersContextType | undefined
>(undefined);

const TabBarStateContext = createContext<TabBarStateContextType | undefined>(
  undefined,
);

interface TabBarActionsProviderProps {
  children: ReactNode;
}

export const TabBarActionsProvider: React.FC<TabBarActionsProviderProps> = ({
  children,
}) => {
  const [activeTab, setActiveTab] = useState<string>('');
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);
  const [addButtonRect, setAddButtonRect] = useState<TargetRect | null>(null);
  const [tabBarHeight, setTabBarHeight] = useState(TAB_BAR_HEIGHT);

  const scrollTabBarHidden = useSharedValue(false);

  // Shown on every main tab so switching tabs causes no layout shift.
  const allowedAddTabs = [
    'Today',
    'Pantry',
    'ShoppingList',
    'Recipe',
    'MealPlan',
  ];

  const [tabMenus, setTabMenus] = useState<
    Partial<Record<string, readonly TabBarAddAction[]>>
  >({});
  // The tab whose menu is open: a screen can open its own before the bar
  // reports that tab active.
  const [openMenuTab, setOpenMenuTab] = useState<string | null>(null);

  const setOverlayOpenCb = (isOpen: boolean) => {
    setIsOverlayOpen(isOpen);
  };

  const closeAddMenu = (tab: string) =>
    setOpenMenuTab(open => (open === tab ? null : open));

  const setAddMenu = (
    tab: string,
    actions: readonly TabBarAddAction[] | undefined,
  ) => {
    setTabMenus(prev => {
      if (prev[tab] === actions) return prev;
      const next = { ...prev };
      if (actions) next[tab] = actions;
      else delete next[tab];
      return next;
    });
    // A menu whose actions stop listing is closed: only a press reopens it.
    if (actions && !opensAddMenu(actions)) closeAddMenu(tab);
  };

  const handleSetActiveTab = (tabName: string) => {
    setActiveTab(tabName);
    setOpenMenuTab(open => (open === tabName ? open : null));
  };

  const settersValue: TabBarSettersContextType = {
    setActiveTab: handleSetActiveTab,
    setOverlayOpen: setOverlayOpenCb,
    setAddButtonRect,
    setAddMenu,
    openAddMenu: setOpenMenuTab,
    closeAddMenu,
    setTabBarHeight,
    scrollTabBarHidden,
  };

  // Always shown on an allowed tab, which removes the tab-transition race.
  const shouldShowAdd = allowedAddTabs.includes(activeTab);

  const addButtonConfig: AddButtonConfig = {
    icon: 'add',
    iconLibrary: 'Ionicons',
  };

  const addMenu = activeTab ? tabMenus[activeTab] : undefined;

  const stateValue: TabBarStateContextType = {
    showAddButton: shouldShowAdd,
    addButtonConfig,
    addMenu,
    isAddMenuOpen:
      openMenuTab === activeTab && !!addMenu && opensAddMenu(addMenu),
    activeTab,
    isOverlayOpen,
    addButtonRect,
  };

  return (
    <TabBarSettersContext.Provider value={settersValue}>
      <TabBarStateContext.Provider value={stateValue}>
        <TabBarHeight.Provider value={tabBarHeight}>
          {children}
        </TabBarHeight.Provider>
      </TabBarStateContext.Provider>
    </TabBarSettersContext.Provider>
  );
};

// Its own context: a list clearing the bar re-renders only when the bar's
// height changes, not on every tab switch the state context carries.
const TabBarHeight = createValueContext<number>('TabBarHeight');

/** The floating tab bar's height; its least height outside the tabs. */
export const useTabBarHeight = (): number =>
  TabBarHeight.useOptionalValue() ?? TAB_BAR_HEIGHT;

export const useTabBarSetters = (): TabBarSettersContextType => {
  const context = useContext(TabBarSettersContext);
  if (context === undefined) {
    throw new Error(
      'useTabBarSetters must be used within a TabBarActionsProvider',
    );
  }
  return context;
};

export const useTabBarState = (): TabBarStateContextType => {
  const context = useContext(TabBarStateContext);
  if (context === undefined) {
    throw new Error(
      'useTabBarState must be used within a TabBarActionsProvider',
    );
  }
  return context;
};
