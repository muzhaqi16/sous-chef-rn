import { CommonActions } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { act } from '@testing-library/react-native';
import {
  renderScreenOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import { navigationRef } from '#services/NavigationService';
import { homeTabOnScreen } from '../homeTabOnScreen';

const Elsewhere = () => null;

const Tabs = createBottomTabNavigator({
  tabBar: () => null,
  screenOptions: { headerShown: false },
  screens: { Today: Elsewhere, Pantry: Elsewhere, ShoppingList: Elsewhere },
});

describe('homeTabOnScreen', () => {
  it('names the tab the user sees', () => {
    renderScreenOnDevice(Tabs, { name: 'Home', params: { screen: 'Pantry' } });

    expect(homeTabOnScreen()).toBe('Pantry');
  });

  it('shows no tab under a screen pushed over the tabs', () => {
    renderScreenOnDevice(
      Tabs,
      { name: 'Home', params: { screen: 'Pantry' } },
      { screens: { RecipeDetail: standIn } },
    );

    act(() => {
      navigationRef.dispatch(
        CommonActions.navigate('RecipeDetail', { recipeId: 'r1' }),
      );
    });

    expect(homeTabOnScreen()).toBeNull();
  });

  // Unknown counts every query as shown, so a resync still re-asks it.
  it('cannot say before the tabs have a state', () => {
    renderScreenOnDevice(Elsewhere, { name: 'Home' });

    expect(homeTabOnScreen()).toBeUndefined();
  });

  it('cannot say before navigation is ready', () => {
    expect(homeTabOnScreen()).toBeUndefined();
  });
});
