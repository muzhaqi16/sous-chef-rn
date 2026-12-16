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

- Assert what the person sees, what a hook returns, or what the server received; a cache or store is asserted only in its own data-layer tests; drive a failure with a mock carrying `error`, never a stubbed throw. `choice`
- A test outside the data layer runs on the device: it seeds through the builders (`__tests__/helpers/builders/`) and renders with `renderOnDevice`; the network edge is `EdgeServer`, which records what was sent and answers an online read from the SDL. `choice`
- A mock's `data` is completed from the SDL: state only what you assert on; `partial: true` opts out; `operationMocks: []` is not "answer from the schema". `choice`
- A data-layer test seeds the cache through `seedQuery`/`seedFragment`: read the entity with `cache.readFragment`, spread the change and write it back, or type the fixture `MockDataFor<typeof Doc>`/`MockPart<Fragment>`. `choice`
- `Environment` and `Telemetry` are mocked for every test (their `__mocks__`, applied in `jest.setup.js`): override with `mockReturnValue`, never a partial `jest.mock` factory. `choice`
- Never stub a react-hook-form form with an object: use the real hook. `jest.restoreAllMocks()` restores only `jest.spyOn` spies; a `jest.fn()` needs `mockReset`. `fact` (jest 29.7.0; no probe)
- `dirtyFields` omits clean fields: read it for truthiness, assert `toBeUndefined()`. `fact` (react-hook-form 7.86.0; no probe)
- A probe is a test that runs an installed library to pin behaviour a rule rests on; it is named `*.library.test.*`, and the rule's `fact` tag names it (`probe <file>`). `choice`
- In a hook test, an `act` around a persisted store action takes a block body, so persist's save promise isn't returned. `fact` (zustand 5.0.15; no probe)
- `await import()` throws under Jest, so code behind a dynamic import can't be tested: move what needs cover out of it; never add `--experimental-vm-modules`. `fact` (jest 29.7.0, @react-native/jest-preset 0.88.2; no probe)
- The RN Jest preset's window reports `fontScale: 2` (Unistyles' mock `rt.fontScale` is 1), so a test that means the default text size pins `Dimensions.get`. `fact` (@react-native/jest-preset 0.88.2; no probe)
- A test probe component and the `jest.fn()` it calls are declared at module scope, or the React Compiler loses the closure. `fact` (babel-plugin-react-compiler 1.0.0; no probe)
- A link test builds a real `new ApolloClient({ cache, link: ApolloLink.empty() })`, never a plain-object stand-in. `choice`
- In an e2e `it` body, a `not.toBeVisible()` target is established earlier in the spec; prefer `expectDisappearsAfter` when the disappearance is the assertion. `choice`
