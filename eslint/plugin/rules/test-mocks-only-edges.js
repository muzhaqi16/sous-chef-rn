const { targetOf } = require('../importBanRule');
const { TRANSPORT, isJestModuleCall } = require('../jestModuleCalls');

// The app's own modules, which a test outside the data layer runs for real.
const APP = /^src\//;
// The edges among them: the device's native modules and platform ports, and
// its locale, which the process reads once.
const EDGE = /^src\/(?:native|platform)(?:\/|$)|^src\/utils\/deviceLocale$/;
// React Navigation runs for real in a test, as its testing guide advises.
const NAVIGATION = /^@react-navigation\//;

const MOCKING_CALLS = new Set([
  'mock',
  'doMock',
  'requireActual',
  'requireMock',
  'createMockFromModule',
]);
// `requireActual` of the library mocks nothing.
const REPLACING_CALLS = new Set([
  'mock',
  'doMock',
  'requireMock',
  'createMockFromModule',
]);

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Outside the data layer a test fakes only an edge (the network, the clock, native modules, platform ports, the device locale), never another module of the app, nor React Navigation.',
      url: 'docs/rules/test-mocks-only-edges.md',
    },
    schema: [],
    messages: {
      appModule:
        "Outside the data layer a test runs every module of the app and fakes only its edges: the network (`EdgeServer`), the clock, `src/native/`, `src/platform/` and `src/utils/deviceLocale`. Seed the device through the builders (`#/test-utils/builders/*`) and render with `renderOnDevice` / `renderHookOnDevice`. What `jest.setup.js` fakes for every test (Environment, Telemetry, toasts, alerts) is adjusted with `jest.mocked(…)`, never mocked again. A mock of the app's own module checks the mock.",
      navigationLibrary:
        'React Navigation runs for real in a test (https://reactnavigation.org/docs/testing/): render with `renderOnDevice`, `renderScreenOnDevice` or `renderTabOnDevice`, put a `standIn` where the subject navigates, and assert the screen that shows. A mock of the navigator checks the mock.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isJestModuleCall(node.callee, MOCKING_CALLS)) return;
        const [first] = node.arguments;
        if (first?.type !== 'Literal' || typeof first.value !== 'string') {
          return;
        }
        if (
          NAVIGATION.test(first.value) &&
          isJestModuleCall(node.callee, REPLACING_CALLS)
        ) {
          context.report({ node: first, messageId: 'navigationLibrary' });
          return;
        }
        const target = targetOf(first.value, context.filename);
        // A transport mock is `test-fakes-edges`' finding.
        if (TRANSPORT.test(target)) return;
        if (APP.test(target) && !EDGE.test(target)) {
          context.report({ node: first, messageId: 'appModule' });
        }
      },
    };
  },
};
