import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { kitTestIDs } from '#components/testIDs';
import { t } from '#i18n';
import type { BarAction } from '#components/molecules/BarActions';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { Header } from '../Header';
import { splitBarActions } from '../HeaderActionMenu';

const icon = (
  id: string,
  extra: Partial<Omit<HeaderAction, 'onPress' | 'menu'>> = {},
): HeaderAction => ({
  icon: 'create-outline',
  onPress: jest.fn(),
  accessibilityLabel: id,
  testID: id,
  ...extra,
});

const ids = (actions: readonly BarAction[]) => actions.map(a => a.testID);

describe('splitBarActions', () => {
  it('keeps every action while three fit', () => {
    const actions = [icon('a'), icon('b'), icon('c')];

    expect(splitBarActions(actions)).toEqual({ shown: actions, overflow: [] });
  });

  it('keeps the first two past three, leaving a slot for "more"', () => {
    const { shown, overflow } = splitBarActions([
      icon('a'),
      icon('b'),
      icon('c'),
      icon('d'),
    ]);

    expect(ids(shown)).toEqual(['a', 'b']);
    expect(ids(overflow)).toEqual(['c', 'd']);
  });

  it('never moves a text action or a measured one into the menu', () => {
    const { shown, overflow } = splitBarActions([
      icon('a'),
      icon('b'),
      { label: 'Save', onPress: jest.fn(), testID: 'save' },
      icon('spotlit', { onMeasure: jest.fn() }),
    ]);

    expect(ids(shown)).toEqual(['save', 'spotlit']);
    expect(ids(overflow)).toEqual(['a', 'b']);
  });

  it('never moves an action with its own menu into "more"', () => {
    const own: HeaderAction = {
      icon: 'ellipsis-vertical',
      menu: [],
      accessibilityLabel: 'own',
      testID: 'own',
    };
    const { shown, overflow } = splitBarActions([
      own,
      icon('a'),
      icon('b'),
      icon('c'),
    ]);

    expect(ids(shown)).toEqual(['own', 'a']);
    expect(ids(overflow)).toEqual(['b', 'c']);
  });
});

describe('a bar with more actions than fit', () => {
  const edit = icon('edit');
  const remove = icon('delete', { variant: 'error' });

  beforeEach(() => jest.clearAllMocks());

  const renderBar = () =>
    render(
      <Header
        title="Detail"
        rightActions={[icon('first'), icon('second'), edit, remove]}
      />,
    );

  it('shows the leading actions and "more", not the rest', () => {
    renderBar();

    expect(screen.getByTestId('first')).toBeOnTheScreen();
    expect(screen.getByTestId('second')).toBeOnTheScreen();
    expect(screen.getByTestId(kitTestIDs.headerMoreButton)).toBeOnTheScreen();
    expect(screen.queryByTestId('edit')).not.toBeOnTheScreen();
  });

  it('runs the action chosen from "more"', async () => {
    const user = userEvent.setup();
    renderBar();

    await user.press(
      screen.getByRole('button', { name: t('labels.moreOptions') }),
    );
    await user.press(screen.getByRole('menuitem', { name: 'delete' }));

    expect(remove.onPress).toHaveBeenCalledTimes(1);
    expect(edit.onPress).not.toHaveBeenCalled();
    expect(screen.queryByRole('menuitem')).not.toBeOnTheScreen();
  });
});
