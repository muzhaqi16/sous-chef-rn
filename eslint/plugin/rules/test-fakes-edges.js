const { importBanRule, targetOf } = require('../importBanRule');

const BANS = [
  {
    messageId: 'apolloMock',
    target:
      /^__tests__\/helpers\/(?:apolloMockProvider|registeredClient)(?:\.tsx?)?$|^@apollo\/client\/testing(?:\/|$)/,
    message:
      'Outside the data layer a test checks behaviour over the in-memory replica and a fake server (`docs/development.md` § Testing), never an Apollo mock: what the person sees, what a hook returns, or what the server received.',
  },
  {
    messageId: 'storage',
    target: /^src\/replica(?:\/|$)|^drizzle-orm(?:\/|$)|Rows\.generated$/,
    message:
      'Outside the data layer a test seeds what the device holds through the builders (`#/test-utils/builders/*`), never the replica, Drizzle or a row type: a storage change then rewrites the builders, not the test.',
  },
  {
    messageId: 'fixture',
    target: /^__tests__\/helpers\/fixtures(?:\/|$)/,
    message:
      "Seed through a builder in the app's terms (`#/test-utils/builders/*`), not a fixture that states a stored row or a cached answer; the builder grows the field the test needs.",
  },
];

// What a module mock may not stand in for: the client, the transport layer, or
// an operation's document or hook.
const TRANSPORT =
  /^@apollo\/client(?:\/|$)|^src\/apollo(?:\/|$)|^src\/graphql(?:\/|$)|\.generated$/;

const JEST_MODULE_CALLS = new Set([
  'mock',
  'doMock',
  'unmock',
  'requireActual',
  'requireMock',
  'createMockFromModule',
]);

const isJestModuleCall = callee =>
  callee.type === 'MemberExpression' &&
  callee.object.type === 'Identifier' &&
  callee.object.name === 'jest' &&
  callee.property.type === 'Identifier' &&
  JEST_MODULE_CALLS.has(callee.property.name);

module.exports = importBanRule({
  name: 'test-fakes-edges',
  description:
    'Outside the data layer a test fakes only the device and network: never Apollo, the replica, a row type or a fixture.',
  bans: BANS,
  messages: {
    mockedTransport:
      "Outside the data layer the network is faked at its edge (`renderOnDevice`'s `EdgeServer`), never by mocking Apollo, `src/apollo` or an operation's document or hook.",
  },
  listeners: context => ({
    CallExpression(node) {
      const jestCall = isJestModuleCall(node.callee);
      const requireCall =
        node.callee.type === 'Identifier' && node.callee.name === 'require';
      const [first] = node.arguments;
      if (!jestCall && !requireCall) return;
      if (first?.type !== 'Literal' || typeof first.value !== 'string') return;
      const target = targetOf(first.value, context.filename);
      const ban = BANS.find(b => b.target.test(target));
      if (ban) {
        context.report({ node: first, messageId: ban.messageId });
      } else if (jestCall && TRANSPORT.test(target)) {
        context.report({ node: first, messageId: 'mockedTransport' });
      }
    },
  }),
});
