---
paths:
  - 'src/navigation/**'
  - 'src/features/*/screens/**'
  - 'src/hooks/apollo/standDownOptions.ts'
---

# Navigation

Review rules; lint holds `inactiveBehavior`. Why: `docs/ui-layer.md`
§ Navigation; `docs/architecture.md` § Navigation. Skill: `react-navigation`.

- A screen's header is the platform's bar: every native stack spreads `stackScreenOptions`, which hides it, and a scaffold that draws a `standard` header turns it on for its route, so no route sets `headerShown`; over a photo it lies clear (`headerGeometry.test.tsx`).
- A listener on `navigationRef` is added before the app renders (`startApp.ts`), or is a prop of the container: a language change replaces the container (`ScreensInLanguage`), and the ref carries over only what was added before the first one mounted. (@react-navigation/native 8.0.0-alpha.51; probe `RootNavigator.test.tsx`)
- Under `inactiveBehavior: 'none'`, a secondary consumer of another tab's query stands its watcher down while blurred: `skip: !isFocused` via `useFocusEffect`, `fetchPolicy: 'cache-first'` (load-bearing) and `usePreservedValue`. (@react-navigation/native 8.0.0-alpha.51)
- Under `inactiveBehavior: 'pause'` only the screen two levels down is paused; the one directly under keeps its effects, so a paused-screen repro stacks three screens. (@react-navigation/native 8.0.0-alpha.51; seen on an emulator)
- Android autofill neither offers nor saves anything on pushed screens (react-native-screens #3130): the service is never asked. Don't patch screens or add a remount workaround; re-check #3130 when bumping screens. (react-native-screens 4.31.0; seen on an Android 16 emulator)
