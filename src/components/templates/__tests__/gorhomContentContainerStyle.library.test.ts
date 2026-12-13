/**
 * The INSTALLED gorhom composes a scroll view's array `contentContainerStyle`
 * with React Native's `StyleSheet.compose`, which takes two styles, so a third
 * entry is dropped without a word — the inset `Sheet` appends, behind a
 * caller's style left out. `Sheet` hands its scroll views one entry; a failure
 * here means that reason is stale.
 */

import { renderHook } from '@testing-library/react-native';
import { createElement, type Provider, type ReactNode } from 'react';
import type { ViewProps } from 'react-native';

// The hook every gorhom scroll view and `BottomSheetView` styles its content
// through; the package root exports neither it nor its context.
const { useBottomSheetContentContainerStyle } = jest.requireActual<{
  useBottomSheetContentContainerStyle: (
    enableFooterMarginAdjustment: boolean,
    style?: ViewProps['style'],
  ) => ViewProps['style'];
}>('@gorhom/bottom-sheet/src/hooks/useBottomSheetContentContainerStyle');
const { BottomSheetInternalProvider } = jest.requireActual<{
  BottomSheetInternalProvider: Provider<unknown>;
}>('@gorhom/bottom-sheet/src/contexts/internal');

const inSheet = ({ children }: { children: ReactNode }) =>
  createElement(
    BottomSheetInternalProvider,
    { value: { animatedLayoutState: { get: () => ({ footerHeight: 0 }) } } },
    children,
  );

const contentStyle = (style: ViewProps['style']) =>
  renderHook(() => useBottomSheetContentContainerStyle(false, style), {
    wrapper: inSheet,
  }).result.current;

describe("a gorhom scroll view's content style", () => {
  it('drops the third entry of an array', () => {
    expect(
      contentStyle([{ gap: 1 }, { padding: 2 }, { paddingBottom: 3 }]),
    ).toEqual([{ gap: 1 }, { padding: 2 }]);
  });

  it('keeps every style of a one-entry array', () => {
    expect(
      contentStyle([[{ gap: 1 }, { padding: 2 }, { paddingBottom: 3 }]]),
    ).toEqual([{ gap: 1 }, { padding: 2 }, { paddingBottom: 3 }]);
  });
});
