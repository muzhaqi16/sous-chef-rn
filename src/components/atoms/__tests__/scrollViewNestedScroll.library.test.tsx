/**
 * The INSTALLED React Native turns an Android ScrollView's nested scroll on
 * under a `refreshControl` unless the caller sets it false — step one of the
 * parked refresh spinner. `SwipeAwareScrollComponent` sets it false; a failure
 * here means that reason is stale, not that the override breaks.
 */

import { render, screen } from '@testing-library/react-native';
import type { ComponentType, ReactNode } from 'react';
import { Platform } from 'react-native';

// The Jest preset replaces ScrollView with a stub; this is the real one.
const { default: ScrollView } = jest.requireActual<{
  default: ComponentType<{
    testID: string;
    refreshControl: ReactNode;
    nestedScrollEnabled?: boolean;
  }>;
}>('react-native/Libraries/Components/ScrollView/ScrollView');

// ScrollView only clones the element it is given, so any element stands in.
const RefreshSlot = ({ children }: { children?: ReactNode }) => children;

const nestedScrollUnderRefresh = (nestedScrollEnabled?: boolean): unknown => {
  render(
    <ScrollView
      testID="scroll"
      refreshControl={<RefreshSlot />}
      nestedScrollEnabled={nestedScrollEnabled}
    />,
  );
  return screen.getByTestId('scroll').props.nestedScrollEnabled;
};

describe('an Android ScrollView under a refreshControl', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  it('turns the nested scroll on when the caller leaves it unset', () => {
    expect(nestedScrollUnderRefresh()).toBe(true);
  });

  it('keeps it off when the caller sets it false', () => {
    expect(nestedScrollUnderRefresh(false)).toBe(false);
  });
});
