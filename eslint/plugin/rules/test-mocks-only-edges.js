const { targetOf } = require('../importBanRule');
const { TRANSPORT, isJestModuleCall } = require('../jestModuleCalls');

// The app's own modules a test outside the data layer runs for real.
const APP = /^src\/(?:features|entities|hooks)\//;
// Edges inside them: navigation, and the performance hooks that report to
// telemetry, which `jest.setup.js` already fakes.
const EDGE = /^src\/hooks\/(?:navigation|performance)\//;

const MOCKING_CALLS = new Set([
  'mock',
  'doMock',
  'requireActual',
  'requireMock',
  'createMockFromModule',
]);

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        "Outside the data layer a test mocks only an edge, never the app's own feature, entity or hook modules.",
      url: 'docs/rules/test-mocks-only-edges.md',
    },
    schema: [],
    messages: {
      appModule:
        "Outside the data layer a test runs the app's own modules and fakes only its edges: seed the device through the builders (`#/test-utils/builders/*`), render with `renderOnDevice` / `renderHookOnDevice`, and answer the network with `EdgeServer`. A mock of a feature, entity or hook module checks the mock. Native modules, navigation and the clock stay mockable.",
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
