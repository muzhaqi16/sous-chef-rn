---
paths:
  - 'src/navigation/**'
  - 'src/features/*/screens/**'
  - 'src/hooks/apollo/usePreservedConnection.ts'
---

# Navigation

Review rules; lint holds `inactiveBehavior`. Why: `docs/ui-layer.md`
§ Navigation; `docs/architecture.md` § Navigation. Skill: `react-navigation`.

- A screen's header is the platform's bar: every native stack spreads `stackScreenOptions`, which hides it, and a scaffold that draws a `standard` header turns it on for its route, so no route sets `headerShown`; over a photo it lies clear (`headerGeometry.test.tsx`). `choice`
- Under `inactiveBehavior: 'none'`, a secondary consumer of another tab's query stands its watcher down while blurred: `skip: !isFocused` via `useFocusEffect`, `fetchPolicy: 'cache-first'` (load-bearing) and `usePreservedConnection`. `fact` (@react-navigation/native 8.0.0-alpha.51; no probe)
- Under `inactiveBehavior: 'pause'` only the screen two levels down is paused; the one directly under keeps its effects, so a paused-screen repro stacks three screens. `fact` (@react-navigation/native 8.0.0-alpha.51; no probe, emulator)
- Android autofill offers nothing on pushed screens (react-native-screens #3130); saving still works. Don't patch screens or add a remount workaround; re-check #3130 when bumping screens. `fact` (react-native-screens 4.30.1; no probe)
