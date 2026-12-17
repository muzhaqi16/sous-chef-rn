import React from 'react';
import { View } from 'react-native';
import { render, renderHook, screen } from '@testing-library/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { kitTestIDs } from '#components/testIDs';
import { Screen } from '#components/templates/Screen';
import { useScreenListInset } from '#components/templates/useScreenListInset';
import { lightTheme } from '#theme/themes';

/**
 * The `scroll` host pads its content by the bottom inset, so iOS's automatic
 * adjustment must stay off: together they reserved 68pt on an iPhone 17
 * (measured: content 1116pt in a 751pt view rested at offset 399, not 365).
 */

const HOME_INDICATOR = 34;
const PAGE = 'page';
const CLEARED = HOME_INDICATOR + lightTheme.layout.pageBottom;

const paddingsOf = (style: unknown) =>
  [style]
    .flat(3)
    .map(entry => (entry as { paddingBottom?: unknown } | null)?.paddingBottom);

describe('the scroll host reserves the bottom inset once', () => {
  beforeEach(() => {
    (useSafeAreaInsets as jest.Mock).mockReturnValue({
      top: 0,
      bottom: HOME_INDICATOR,
      left: 0,
      right: 0,
    });
  });

  afterAll(() => {
    (useSafeAreaInsets as jest.Mock).mockReturnValue({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
    });
  });

  it('pads the content and turns the automatic inset off', () => {
    render(
      <Screen scroll="scroll" scrollTestID={PAGE}>
        {null}
      </Screen>,
    );
    const host = screen.getByTestId(PAGE);

    expect(paddingsOf(host.props.contentContainerStyle)).toContain(CLEARED);
    expect(host).toHaveProp('contentInsetAdjustmentBehavior', 'never');
  });

  it('gives a list child the same trailing space through the hook', () => {
    const { result } = renderHook(() => useScreenListInset());

    expect(paddingsOf(result.current)).toContain(CLEARED);
  });

  it('moves the inset to the footer when there is one', () => {
    render(
      <Screen scroll="scroll" scrollTestID={PAGE} footer={<View />}>
        {null}
      </Screen>,
    );
    const host = screen.getByTestId(PAGE);

    expect(paddingsOf(host.props.contentContainerStyle)).not.toContain(CLEARED);
    expect(screen.getByTestId(kitTestIDs.screenFooter)).toHaveStyle({
      paddingBottom: HOME_INDICATOR + lightTheme.spacing.sm,
    });
  });
});
