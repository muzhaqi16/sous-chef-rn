'use no memo';
jest.mock('@shopify/flash-list', () => {
  const { FlatList } = require('react-native');
  const React = require('react');
  // FlashList types `renderScrollComponent` as a COMPONENT; RN's VirtualizedList
  // (behind FlatList) calls it as a render FUNCTION. Substituting FlatList without
  // adapting it invokes the component bare — and RNGH's ScrollView is a class under
  // the jest preset, so it throws "Cannot call a class as a function". Adapt rather
  // than drop, so lists that pass the prop still render it.
  const asRenderFunction = ScrollComponent =>
    ScrollComponent
      ? scrollProps => React.createElement(ScrollComponent, scrollProps)
      : undefined;

  // The real FlashList fires `onCommitLayoutEffect` from the commit that ends
  // each progressive layout pass — on mount and again after every data change.
  // An effect with no dependency array is the closest FlatList-world stand-in;
  // without it, anything gated on first-content-layout (skeleton overlays)
  // never releases in tests.
  // The ref offers FlashList's own API over FlatList's: every FlatList member
  // as it is, plus what FlashList has and FlatList lacks: `scrollToTop`,
  // `getFirstItemOffset`, and `prepareForLayoutAnimationRender`, a no-op where
  // nothing recycles. FlatList's `scrollToIndex` throws for a row it has not
  // measured, and no row is measured here, so each counts as standing at 0.
  const FlashListMock = ({
    renderScrollComponent,
    onCommitLayoutEffect,
    ref,
    ...props
  }) => {
    const listRef = React.useRef(null);
    React.useImperativeHandle(
      ref,
      () =>
        new Proxy(
          {},
          {
            get: (_, key) => {
              const list = listRef.current;
              if (key === 'prepareForLayoutAnimationRender') {
                return () => undefined;
              }
              if (key === 'scrollToTop') {
                return (params = {}) =>
                  list?.scrollToOffset({
                    offset: 0,
                    animated: params.animated,
                  });
              }
              if (key === 'getFirstItemOffset') return () => 0;
              if (key === 'scrollToIndex') {
                return async ({ animated, viewOffset = 0 }) =>
                  list?.scrollToOffset({ offset: viewOffset, animated });
              }
              const member = list?.[key];
              return typeof member === 'function' ? member.bind(list) : member;
            },
          },
        ),
      [],
    );
    React.useEffect(() => {
      onCommitLayoutEffect?.();
    });
    return React.createElement(FlatList, {
      ...props,
      ref: listRef,
      renderScrollComponent: asRenderFunction(renderScrollComponent),
    });
  };

  return {
    FlashList: FlashListMock,
    MasonryFlashList: FlashListMock,
    useRecyclingState: (initialState, deps, onReset) => {
      // Manual deps comparison — avoids dynamic deps array in hooks
      const valueRef = React.useRef();
      const prevDepsRef = React.useRef(null);

      const isFirstRender = prevDepsRef.current === null;
      const depsChanged =
        isFirstRender || deps.some((d, i) => d !== prevDepsRef.current[i]);

      if (depsChanged) {
        prevDepsRef.current = deps;
        valueRef.current =
          typeof initialState === 'function' ? initialState() : initialState;
        if (!isFirstRender) onReset?.();
      }

      const [, setCounter] = React.useState(0);
      // The setter keeps its identity, as FlashList's does: a function held in
      // state, made once by the initializer.
      const [setState] = React.useState(() => newValue => {
        const next =
          typeof newValue === 'function'
            ? newValue(valueRef.current)
            : newValue;
        if (next !== valueRef.current) {
          valueRef.current = next;
          setCounter(c => c + 1);
        }
      });
      return [valueRef.current, setState];
    },
    useMappingHelper: () => ({
      getMappingKey: (itemKey, index) => `${itemKey}_${index}`,
    }),
  };
});
