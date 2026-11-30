/**
 * The INSTALLED gorhom composes a scroll view's array `contentContainerStyle`
 * by spreading it into React Native's `StyleSheet.compose`, which takes two
 * styles, so a third entry is dropped without a word — the inset `Sheet`
 * appends, behind a caller's style left out. `Sheet` hands its scroll views one
 * entry; a failure here means that reason is stale.
 */

import { readFileSync } from 'fs';
import { dirname, join } from 'path';

const contentContainerStyleHook = readFileSync(
  join(
    dirname(require.resolve('@gorhom/bottom-sheet/package.json')),
    'src/hooks/useBottomSheetContentContainerStyle.ts',
  ),
  'utf8',
);

/** What `StyleSheet.compose` is, as React Native declares it. */
const { default: composeStyles } = jest.requireActual<{
  default: (style1: unknown, style2: unknown) => unknown;
}>('react-native/src/private/styles/composeStyles');

describe("a gorhom scroll view's content style", () => {
  it('is spread into StyleSheet.compose when it is an array', () => {
    expect(contentContainerStyleHook).toContain(
      'StyleSheet.compose(..._style)',
    );
  });

  it.each([
    ['a caller style', { padding: 2 }, [{ gap: 1 }, { padding: 2 }]],
    ['none from the caller', undefined, { gap: 1 }],
  ])('keeps two styles of three, with %s', (_name, second, kept) => {
    const composed: unknown = Reflect.apply(composeStyles, undefined, [
      { gap: 1 },
      second,
      { paddingBottom: 3 },
    ]);

    expect(composed).toEqual(kept);
  });
});
