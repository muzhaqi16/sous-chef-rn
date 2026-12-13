/**
 * RNGH's ScrollView injects its scroll gesture into the refresh control as
 * `cloneElement(refreshControl, { block })`, and `ThemedRefreshControl` is a
 * `withUnistyles` wrapper. The INSTALLED withUnistyles must hand `block` on by
 * REFERENCE: a copy is a different gesture, and the scroll and refresh
 * arbitration silently doesn't happen. Its native objects are stubbed at the
 * Nitro edge; the wrapper and its prop merge are the package's own code.
 */

import { render } from '@testing-library/react-native';
import { createElement } from 'react';

jest.mock('react-native-nitro-modules', () => {
  // Every read answers a callable stub, and an assignment sticks, as on a
  // HybridObject, so the package's specs load with no native side.
  const nativeStub = (): unknown => {
    const assigned = new Map<PropertyKey, unknown>();
    return new Proxy(() => undefined, {
      get: (_target, key) =>
        assigned.has(key)
          ? assigned.get(key)
          : key === 'then'
          ? undefined
          : nativeStub(),
      set: (_target, key, value) => {
        assigned.set(key, value);
        return true;
      },
      apply: () => nativeStub(),
    });
  };
  return { NitroModules: { createHybridObject: nativeStub } };
});

const { withUnistyles } = jest.requireActual<
  typeof import('react-native-unistyles')
>('react-native-unistyles');

type Props = Record<string, unknown>;

// At module scope, so the React Compiler keeps the closure over `received`.
const received: Props[] = [];
const Probe = (rendered: Props) => {
  received.push(rendered);
  return null;
};
const Wrapped = withUnistyles(Probe, () => ({ tintColor: '#7C3AED' }));

/** The props the wrapped component last rendered with. */
const renderWrapped = (props: Props): Props | undefined => {
  received.length = 0;
  render(createElement(Wrapped, props));
  return received.at(-1);
};

describe('withUnistyles prop passthrough', () => {
  it('passes an injected `block` through by reference and keeps the theme mapping', () => {
    const scrollGesture = { handlerTag: 42 };

    const rendered = renderWrapped({
      refreshing: false,
      onRefresh: () => {},
      block: scrollGesture,
    });

    expect(rendered?.block).toBe(scrollGesture);
    expect(rendered?.tintColor).toBe('#7C3AED');
  });
});
