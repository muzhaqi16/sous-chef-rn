import { CommonActions, StackActions } from '@react-navigation/native';
import { act, screen } from '@testing-library/react-native';
import {
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { rootNavigate } from '#navigation/rootNavigate';
import NavigationService, { navigationRef } from '../NavigationService';

/** The container mounts on Profile, with the screens these tests reach. */
const mountContainer = () =>
  renderScreenOnDevice(
    standIn,
    { name: 'Profile' },
    { screens: { ChangesNotSaved: standIn, Notifications: standIn } },
  );

const held = (text: string) =>
  screen.queryByText(text, { includeHiddenElements: true }) !== null;

describe('NavigationService', () => {
  beforeEach(() => {
    // Drain any action the previous test left in the pending slot.
    NavigationService.flushPendingNavigation();
  });

  it('builds a root navigate action with its params and options', () => {
    expect(
      rootNavigate(
        'Notifications',
        { screen: 'NotificationDetail', params: { id: 'n1' } },
        { pop: true },
      ),
    ).toEqual(
      CommonActions.navigate(
        'Notifications',
        { screen: 'NotificationDetail', params: { id: 'n1' } },
        { pop: true },
      ),
    );
  });

  it('navigates at once when the container is ready', () => {
    mountContainer();

    act(() => {
      NavigationService.navigate('ChangesNotSaved');
    });

    expect(screen.getByText(standInText('ChangesNotSaved'))).toBeVisible();
  });

  // A cold-launch push tap arrives before onReady.
  it('holds a request until the container is ready, then dispatches its actions once, in order', () => {
    const list = standInText('Notifications', { screen: 'NotificationList' });
    NavigationService.dispatch(
      rootNavigate('Notifications', { screen: 'NotificationList' }),
      StackActions.push('ChangesNotSaved'),
    );
    mountContainer();
    expect(held(standInText('ChangesNotSaved'))).toBe(false);

    act(() => {
      NavigationService.flushPendingNavigation();
      NavigationService.flushPendingNavigation();
    });
    expect(screen.getByText(standInText('ChangesNotSaved'))).toBeVisible();
    act(() => {
      navigationRef.goBack();
    });
    expect(screen.getByText(list)).toBeVisible();
    act(() => {
      navigationRef.goBack();
    });

    expect(screen.getByText(standInText('Profile'))).toBeVisible();
    expect(held(standInText('ChangesNotSaved'))).toBe(false);
    expect(held(list)).toBe(false);
  });

  it('keeps only the latest action requested before ready', () => {
    NavigationService.navigate('ChangesNotSaved');
    NavigationService.dispatch(
      rootNavigate(
        'Notifications',
        { screen: 'NotificationList' },
        { pop: true },
      ),
    );
    mountContainer();

    act(() => {
      NavigationService.flushPendingNavigation();
    });

    expect(
      screen.getByText(
        standInText('Notifications', { screen: 'NotificationList' }),
      ),
    ).toBeVisible();
    expect(held(standInText('ChangesNotSaved'))).toBe(false);
  });

  it('dispatches nothing on a flush with nothing held', () => {
    mountContainer();

    act(() => {
      NavigationService.flushPendingNavigation();
    });

    expect(screen.getByText(standInText('Profile'))).toBeVisible();
  });
});
