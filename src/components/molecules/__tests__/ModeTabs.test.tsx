import React from 'react';
import { Text } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { measuresAt } from '#/test-utils/builders/layout';
import { lightTheme } from '#theme/themes';
import { ModeTabs } from '../ModeTabs';

const renderTabs = (onChange = jest.fn()) =>
  render(
    <ModeTabs
      options={['shopping', 'purchased']}
      value="shopping"
      onChange={onChange}
      formatLabel={option =>
        option === 'shopping' ? 'Për të blerë' : 'Të blera'
      }
      countOf={() => 12}
      tabTestID={option => `tab-${option}`}
      trailing={
        <Text role="label" testID="clear">
          Pastro
        </Text>
      }
    />,
  );

describe('ModeTabs', () => {
  // A long language at a large text size: the tabs scroll, the actions stay.
  it('scrolls its tabs rather than squeezing the trailing controls', () => {
    renderTabs();

    const scroller = screen.getByTestId(kitTestIDs.modeTabsScroller);
    expect(scroller).toHaveProp('horizontal', true);
    expect(scroller).toHaveStyle({ flexGrow: 0, flexShrink: 1 });
    const trailing = screen.getByTestId(kitTestIDs.modeTabsTrailing);
    expect(trailing).toHaveStyle({ flexGrow: 1, flexShrink: 0 });
    expect(trailing).toContainElement(screen.getByText('Pastro'));
  });

  // The tabs sit in a scroller, which takes no touch past its edge, so each
  // tab is itself the platform floor tall.
  it('takes a touch at the platform floor', () => {
    renderTabs();

    expect(screen.getByTestId('tab-shopping')).toHaveStyle({
      minHeight: lightTheme.sizes.touchTarget.min,
    });
  });

  it('switches to a tab pressed, and ignores the one already shown', () => {
    const onChange = jest.fn();
    renderTabs(onChange);

    fireEvent.press(screen.getByTestId('tab-shopping'));
    fireEvent.press(screen.getByTestId('tab-purchased'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('purchased');
  });

  // The List tutorial's Purchased-tab step asks for the tab's rect only once
  // the step starts, after the tab's last layout.
  it('reports a tab’s rect to a receiver that arrives after layout', () => {
    const frame = jest
      .spyOn(global, 'requestAnimationFrame')
      .mockImplementation(callback => {
        callback(0);
        return 0;
      });
    const onTabLayout = jest.fn();
    const tabs = (receiver?: typeof onTabLayout) => (
      <ModeTabs
        options={['shopping', 'purchased']}
        value="shopping"
        onChange={jest.fn()}
        formatLabel={option => option}
        onTabLayout={receiver}
      />
    );
    measuresAt({ x: 10, y: 100, width: 80, height: 40 });
    render(tabs());

    screen.rerender(tabs(onTabLayout));

    expect(onTabLayout).toHaveBeenCalledWith('purchased', {
      x: 10,
      y: 100,
      width: 80,
      height: 40,
    });
    frame.mockRestore();
  });
});
