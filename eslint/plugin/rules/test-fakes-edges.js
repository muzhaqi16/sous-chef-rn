const { importBanRule, targetOf, enabled } = require('../importBanRule');
const { TRANSPORT, isJestModuleCall } = require('../jestModuleCalls');

// What `@apollo/client` may give a test outside the data layer: the edge it
// answers at (a link, `Observable`, a document, an error) and a client.
const EDGE_NAMES = new Set(['ApolloClient', 'ApolloLink', 'Observable', 'gql']);
const isEdgeName = name => EDGE_NAMES.has(name) || /Errors?$/.test(name);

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
  {
    option: 'cacheAndRows',
    messageId: 'client',
    target:
      /^@apollo\/client(?:\/(?:core|cache|masking|local-state|react)(?:\/.*)?)?$|^src\/apollo(?:\/|$)|^src\/app\/apolloClient$/,
    valuesOnly: true,
    specifiers: name => !isEdgeName(name),
    message:
      "Outside the data layer a test reaches the network through `renderOnDevice`'s `EdgeServer` and seeds the device through the builders: it never builds, seeds or reads Apollo's cache or client itself (`InMemoryCache`, `ApolloProvider`, a React binding, `src/apollo`, the app's `client`). A link, `Observable`, `gql` or an error class to answer with stays allowed.",
  },
  {
    option: 'cacheAndRows',
    messageId: 'rowHelper',
    target:
      /^__tests__\/helpers\/(?:listRowSeed|nodeRowDatabase|queuedMutation|scopeRowSeed)(?:\.tsx?)?$/,
    message:
      'Seed what the device holds through the builders (`#/test-utils/builders/*`), not a helper that lands stored rows or queued mutations (`listRowSeed`, `nodeRowDatabase`, `queuedMutation`, `scopeRowSeed`): a storage change then rewrites the builders, not the test.',
  },
  {
    option: 'cacheAndRows',
    messageId: 'cacheRead',
    target: /^__tests__\/helpers\/cacheWaits(?:\.tsx?)?$/,
    specifiers: name => name === 'cacheShows' || name === 'screenShows',
    message:
      "Assert what the person sees, what a hook returns or what `EdgeServer` received, never what Apollo's cache holds (`cacheShows`, `screenShows`). `withDeadline` stays allowed.",
  },
];

module.exports = importBanRule({
  name: 'test-fakes-edges',
  description:
    'Outside the data layer a test fakes only the device and network: never Apollo, the replica, a row type or a fixture.',
  bans: BANS,
  messages: {
    mockedTransport:
      "Outside the data layer the network is faked at its edge (`renderOnDevice`'s `EdgeServer`), never by mocking Apollo, `src/apollo` or an operation's document or hook.",
  },
  listeners: context => {
    // A call takes a whole module, so a ban limited to some names applies too.
    const always = BANS.filter(b => !b.option);
    const optional = BANS.filter(b => b.option && enabled(b, context));
    return {
      CallExpression(node) {
        const jestCall = isJestModuleCall(node.callee);
        const requireCall =
          node.callee.type === 'Identifier' && node.callee.name === 'require';
        const [first] = node.arguments;
        if (!jestCall && !requireCall) return;
        if (first?.type !== 'Literal' || typeof first.value !== 'string') {
          return;
        }
        const target = targetOf(first.value, context.filename);
        const ban = always.find(b => b.target.test(target));
        if (ban) {
          context.report({ node: first, messageId: ban.messageId });
        } else if (jestCall && TRANSPORT.test(target)) {
          context.report({ node: first, messageId: 'mockedTransport' });
        } else {
          const later = optional.find(b => b.target.test(target));
          if (later)
            context.report({ node: first, messageId: later.messageId });
        }
      },
    };
  },
});
