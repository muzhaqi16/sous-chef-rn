import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { render, screen, within } from '@testing-library/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';
import { CollapsingHeroDetail } from '#components/templates/CollapsingHeroDetail';

describe('CollapsingHeroDetail', () => {
  // The bar is handed the title only once the large title has scrolled under
  // it, so the name a screen reader reads at rest is the one on screen.
  describe('naming the screen', () => {
    it('reads the name once at the top: from the large title, not the bar', () => {
      render(
        <CollapsingHeroDetail
          title="Sim Cola"
          onBack={jest.fn()}
          renderHero={() => <Text>Hero</Text>}
        >
          <Text role="title">Sim Cola</Text>
        </CollapsingHeroDetail>,
      );

      expect(screen.getAllByText('Sim Cola')).toHaveLength(1);
    });

    it('names it in the bar while a state stands in for the content', () => {
      render(
        <CollapsingHeroDetail
          title="Sim Cola"
          onBack={jest.fn()}
          renderHero={() => <Text>Hero</Text>}
          state={{ value: 'error', onRetry: jest.fn() }}
        >
          <Text role="title">Sim Cola</Text>
        </CollapsingHeroDetail>,
      );

      expect(screen.getAllByText('Sim Cola')).toHaveLength(1);
      expect(screen.queryByText('Hero')).toBeNull();
    });
  });

  // It skips the navigator's inset layout to draw behind the status bar, so it
  // keeps clear of the sides itself, its photo centred over its content.
  it('insets the photo and the content together beside a landscape cutout', () => {
    jest
      .mocked(useSafeAreaInsets)
      .mockReturnValueOnce({ top: 0, bottom: 0, left: 48, right: 0 });
    render(
      <CollapsingHeroDetail
        title="Sim Cola"
        onBack={jest.fn()}
        renderHero={() => <Text>Hero</Text>}
        testID="detail"
      >
        <Text>Body</Text>
      </CollapsingHeroDetail>,
    );

    const page = screen.getByTestId(kitTestIDs.detailScroll('detail'));
    expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
      paddingLeft: 48,
      paddingRight: 0,
    });
    expect(within(page).getByText('Hero')).toBeOnTheScreen();
    expect(within(page).getByText('Body')).toBeOnTheScreen();
  });
});
