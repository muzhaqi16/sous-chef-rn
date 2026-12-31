---
paths:
  - 'src/**/*.tsx'
  - 'src/**/use*.ts'
  - 'src/hooks/**'
---

# React, the compiler, hooks

Review rules; lint and `check-compiler-bailouts` hold the rest. Why:
`docs/architecture.md` § React Compiler.

- No `useMemo`, `useCallback` or `React.memo` (lint bans them): the compiler memoizes. React's docs keep `useMemo` and `useCallback` as an escape hatch ([React Compiler](https://react.dev/learn/react-compiler/introduction#what-should-i-do-about-usememo-usecallback-and-reactmemo)); a profile that shows a re-render on unchanged props, or an effect that must not re-fire on a value, goes to the user, since lifting the ban is a config change. A dependency-array reference is a module-scope function. Memoization skips re-renders, never a mount: a slow mount needs fewer elements.
- A `finally` (or catch-less `try`), or a value block (`?.` `??` `&&` `||` ternary) inside a `try` body, bails the whole function: move the conditional after the `try`; `src/utils/finallyHelpers.ts` for `finally`. (babel-plugin-react-compiler 1.0.0; probe `compilerTryShapes.library.test.ts`)
- A ref holds what rendering doesn't need: a native or library handle, a timer id, or an instance value such as a cache, or a previous value an Effect compares, read and written only inside it ([`useRef`](https://react.dev/reference/react/useRef), [Referencing values with refs](https://react.dev/learn/referencing-values-with-refs#when-to-use-refs)). It is never shown, since what renders is state, and never read or written in render but to initialise it once (`react-hooks/refs`). It never stands in for a cleanup: an Effect undoes what it did in its cleanup, never kept from running again ([Don't use refs to prevent Effects from firing](https://react.dev/learn/synchronizing-with-effects#dont-use-refs-to-prevent-effects-from-firing)). Work that can't be undone, a request or an event sent, belongs to the handler of what causes it; only with no such event (a screen became ready) does a flag record that it ran: a module-level one for work done once an app load ([Initializing the application](https://react.dev/learn/you-might-not-need-an-effect#initializing-the-application)), or, by this project's convention, a ref for work done once a mount.
- React's replacements for the rest: a value computed from props or state is computed in render; a reset on a prop change is a `key`, or state set during render; a previous render's value that rendering reads is state adjusted during render ([You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes)). A handler reads the latest value itself.
- A latest-value mirror an Effect reads is a `useEffectEvent`, called only from that Effect or a listener it registers, never passed to a component or hook and never a dependency; a value whose change should re-run the Effect stays a dependency ([`useEffectEvent`](https://react.dev/reference/react/useEffectEvent), [Separating Events from Effects](https://react.dev/learn/separating-events-from-effects)). A mirror a library callback reads, such as gorhom's `onAnimate`, stays a ref written in an Effect. (react 19.3.0; probe `useEffectEvent.library.test.tsx`)
- A sheet's content reaches its methods through `useBottomSheet`, and a component under the provider dismisses through `useBottomSheetModal`; a ref holds only what no hook reaches, such as `present()` from the opener ([Methods](https://gorhom.dev/react-native-bottom-sheet/methods), [Modal hooks](https://gorhom.dev/react-native-bottom-sheet/modal/hooks)). (@gorhom/bottom-sheet 5.2.14)
- An imperative handle is only for what a prop can't express, such as focusing on a press ([`useImperativeHandle`](https://react.dev/reference/react/useImperativeHandle#exposing-your-own-imperative-methods)).
- A timer for a real delay (a debounce, a toast's display time) is cleared by what makes it moot: the cleanup of the Effect that starts it, keyed on the state the delay ends, or the handler that cancels it. No timer waits for data, a blur or a layout to arrive: an Effect keyed on it re-checks. A limit after which the app gives up on what may never come (a tour target that never measures, a poll's end) is a real delay.
- Clear store state from an effect with a store action, not a `useState` setter; a re-run stays idempotent by re-reading the store.
- A SharedValue is not React state: keep it for the worklet and a `useState` for React, updated together in one helper. (react-native-reanimated 4.9.0)
- `InteractionManager` is gone from React Native (reading it throws in development): use `requestIdleCallback`. (react-native 0.88.2)
- In a feature, a hook that renders, picks an icon, opens a screen or reaches a device sits beside its UI, every other in `hooks/`, and a shape both layers read goes in the feature's `types.ts`.
- Every member a hook returns is read by production code; an unread one is wired or deleted, never allowlisted.
- A core hook navigates with `useNavigationIntents()` and `useScreenFocusEffect()`; a UI component uses `useAppNavigation`.
