---
paths:
  - 'src/**/*.tsx'
  - 'src/**/use*.ts'
  - 'src/hooks/**'
---

# React, the compiler, hooks

Review rules; lint and `check-compiler-bailouts` hold the rest. Why:
`docs/architecture.md` § React Compiler.

- No `useMemo`, `useCallback` or `React.memo` until a profile shows a re-render on unchanged props, or an effect depends on the value and must not re-fire, said in the disable comment: the escape hatch React's docs keep for `useMemo` and `useCallback` ([React Compiler](https://react.dev/learn/react-compiler/introduction#what-should-i-do-about-usememo-usecallback-and-reactmemo)). A dependency-array reference is a module-scope function. Memoization skips re-renders, never a mount: a slow mount needs fewer elements. `choice`
- A `finally` (or catch-less `try`), or a value block (`?.` `??` `&&` `||` ternary) inside a `try` body, bails the whole function: move the conditional after the `try`; `src/utils/finallyHelpers.ts` for `finally`. `fact` (babel-plugin-react-compiler 1.0.0; probe `compilerTryShapes.library.test.ts`)
- Never read or write `ref.current` during render, except to initialise it once (`if (ref.current === null) ref.current = …`); adjust state during render instead. `fact` (react 19.3.0; no probe)
- No `useRef` or timer (`setTimeout`, `requestAnimationFrame` as a wait) in app code: hold the value in `useState` or the store, and re-check in an effect keyed on the data, with no deadline. `createActionsContext`'s ref is the one by design. `choice`
- Clear store state from an effect with a store action, not a `useState` setter; a re-run stays idempotent by re-reading the store. `choice`
- A SharedValue is not React state: keep it for the worklet and a `useState` for React, updated together in one helper. `fact` (react-native-reanimated 4.8.1; no probe)
- `InteractionManager` is gone from React Native (reading it throws in development): use `requestIdleCallback`. `fact` (react-native 0.88.2; no probe)
- In a feature, a hook that renders, picks an icon or reaches a device sits beside its UI, and a shape both layers read goes in the feature's `types.ts`. `choice`
- Every member a hook returns is read by production code; an unread one is wired or deleted, never allowlisted. `choice`
- A core hook navigates with `useNavigationIntents()` and `useScreenFocusEffect()`; a UI component uses `useAppNavigation`. `choice`
