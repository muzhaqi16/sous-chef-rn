const { targetOf } = require('../importBanRule');
const { TRANSPORT, isJestModuleCall } = require('../jestModuleCalls');

// The app's own modules a test outside the data layer runs for real.
const APP = /^src\/(?:features|entities|hooks)\//;
// The edge inside them: the performance hooks that report to telemetry,
// which `jest.setup.js` already fakes.
const EDGE = /^src\/hooks\/performance\//;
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
        "Outside the data layer a test mocks only an edge, never the app's own feature, entity or hook modules, nor React Navigation.",
      url: 'docs/rules/test-mocks-only-edges.md',
    },
    schema: [],
    messages: {
      appModule:
        "Outside the data layer a test runs the app's own modules and fakes only its edges: seed the device through the builders (`#/test-utils/builders/*`), render with `renderOnDevice` / `renderHookOnDevice`, and answer the network with `EdgeServer`. A mock of a feature, entity or hook module checks the mock. Native modules and the clock stay mockable.",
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
