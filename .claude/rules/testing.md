---
paths:
  - '**/__tests__/**'
  - '**/*.test.*'
  - '**/__mocks__/**'
  - 'e2e/**'
  - 'src/**/testIDs.ts'
---

# Tests

Review rules; `sous-chef/test-fakes-edges`, `sous-chef/test-mocks-only-edges`
and the test `no-restricted-syntax` entries hold the rest. Patterns:
`docs/development.md` § Testing. Skill: `react-native-testing`.

- Assert what the person sees, what a hook returns, or what the server received; a cache or store is asserted only in its own data-layer tests; drive a failure with a mock carrying `error`, never a stubbed throw.
- A test outside the data layer runs on the device: it seeds through the builders (`__tests__/helpers/builders/`) and renders with `renderOnDevice`; the network edge is `EdgeServer`, which records what was sent and answers only what a test states (`answers`), completed from the SDL.
- Navigation runs for real: `renderOnDevice` renders the subject in a native stack, `renderScreenOnDevice` a registered screen, `renderTabOnDevice` a tab's root in the app's tabs. A test asserts where navigation went by the screen that shows, with `toBeVisible`, since a stack keeps the screens behind it mounted; a route the subject reaches is a `standIn` unless the case is about what that screen does, and a test never asserts a `navigate` call ([Testing with Jest](https://reactnavigation.org/docs/testing/)). (@react-navigation/native 8.0.0-alpha.51)
- A delay the code sets (a debounce, a countdown, a backoff) runs on the fake clock, stepped by the code's own constant, never out in real time; `runAllTimers` only finishes an animation ([Using Fake Timers](https://testing-library.com/docs/using-fake-timers/)). (jest 29.7.0)
- A mock's `data` is completed from the SDL: state only what you assert on; `partial: true` opts out; `operationMocks: []` is not "answer from the schema".
- A typed fixture's `__typename` or error code is checked as the literal it is; an untyped one's is checked by nothing, so type the fixture by its document (`AnswerOf`, `MockDataFor`, `QueryDataFor`). An answer completed from the SDL states `__typename` only to choose a union or interface member.
- A data-layer test seeds the cache through `seedQuery`/`seedFragment`: read the entity with `cache.readFragment`, spread the change and write it back, or type the fixture `MockDataFor<typeof Doc>`/`MockPart<Fragment>`.
- `Environment` and `Telemetry` are mocked for every test (their `__mocks__`, applied in `jest.setup.js`): override with `mockReturnValue`, never a partial `jest.mock` factory.
- Never stub a react-hook-form form with an object: use the real hook. `jest.restoreAllMocks()` restores only `jest.spyOn` spies; a `jest.fn()` needs `mockReset`. (jest 29.7.0)
- `dirtyFields` omits clean fields: read it for truthiness, assert `toBeUndefined()`. (react-hook-form 7.86.0)
- A probe is a test that runs an installed library to pin behaviour a rule rests on; it is named `*.library.test.*`, and the rule names it (`probe <file>`).
- In a hook test, an `act` around a persisted store action takes a block body, so persist's save promise isn't returned. (zustand 5.0.15)
- `import()` throws in the mobile Jest project, whose React Native preset leaves it alone: move what needs cover out of it, or, for core code, test it in the `core-portability` project, whose transform turns it into a `require`; never add `--experimental-vm-modules`. (jest 29.7.0, @react-native/jest-preset 0.88.2)
- Every test runs in an upright phone's window, 390 × 844 with text at its default size (`jest.setup.js`; React Native's preset reports 750 × 1334 at twice the size): one that means a tablet, a phone on its side or larger text sets its own with `Dimensions.set` and puts it back. (@react-native/jest-preset 0.88.2)
- A test probe component and the `jest.fn()` it calls are declared at module scope, or the React Compiler loses the closure. (babel-plugin-react-compiler 1.0.0)
- A link test builds a real `new ApolloClient({ cache, link: ApolloLink.empty() })`, never a plain-object stand-in.
- In an e2e `it` body, a `not.toBeVisible()` target is established earlier in the spec; prefer `expectDisappearsAfter` when the disappearance is the assertion.
