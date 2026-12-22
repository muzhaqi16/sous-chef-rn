import React from 'react';
import { Platform } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { GesturePressable } from '../GesturePressable';

const press = jest.fn();
const act = jest.fn();

const renderPressable = (disabled = false) =>
  render(
    <GesturePressable
      testID="control"
      onPress={press}
      disabled={disabled}
      accessibilityActions={[{ name: 'delete', label: 'Delete' }]}
      onAccessibilityAction={act}
    />,
  );

const sendAction = (actionName: string) =>
  fireEvent(screen.getByTestId('control'), 'accessibilityAction', {
    nativeEvent: { actionName },
  });

const actionNames = () =>
  screen
    .getByTestId('control')
    .props.accessibilityActions.map(({ name }: { name: string }) => name);

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

describe('GesturePressable on Android', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  it("presses on TalkBack's activation, and leaves the other actions to the caller", () => {
    renderPressable();
    expect(actionNames()).toEqual(['activate', 'delete']);

    sendAction('activate');
    expect(press).toHaveBeenCalledTimes(1);
    expect(act).not.toHaveBeenCalled();

    sendAction('delete');
    expect(press).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('offers no activation while disabled', () => {
    renderPressable(true);

    expect(actionNames()).toEqual(['delete']);
  });
});

it('leaves activation to VoiceOver on iOS', () => {
  renderPressable();

  expect(actionNames()).toEqual(['delete']);
});
