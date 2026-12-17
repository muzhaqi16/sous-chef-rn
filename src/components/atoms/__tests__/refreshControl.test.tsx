import React from 'react';
import { ScrollView } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { pullToRefresh } from '#/test-utils/pullToRefresh';
import { PlainScrollRefreshControl } from '#components/atoms/themedComponents';

/**
 * A screen owns its `refreshing` flag (`executeRefreshWithFinally`), set by the
 * refresh it started; the control shows it as given, a pull's or a button's.
 */
const list = (refreshing: boolean, onRefresh: () => void) => (
  <ScrollView
    testID="list"
    refreshControl={
      <PlainScrollRefreshControl
        refreshing={refreshing}
        onRefresh={onRefresh}
      />
    }
  />
);

// React Native's jest mock renders the control with none of its props, so the
// list's host carries it.
describe('the themed refresh control', () => {
  it('shows the refreshing its screen gives, and hands a pull to the screen', async () => {
    const onRefresh = jest.fn();
    const showing = (refreshing: boolean) =>
      expect.objectContaining({
        props: expect.objectContaining({ refreshing }),
      });
    const { rerender } = render(list(true, onRefresh));
    expect(screen.getByTestId('list')).toHaveProp(
      'refreshControl',
      showing(true),
    );

    rerender(list(false, onRefresh));
    expect(screen.getByTestId('list')).toHaveProp(
      'refreshControl',
      showing(false),
    );

    await pullToRefresh(screen.getByTestId('list'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
