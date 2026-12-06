const { importBanRule } = require('../importBanRule');

const DOMAIN_REACH =
  /^src\/(?:domain|types|constants|i18n\/types)(?:\/|$)|^src\/(?:features|entities)\/[^/]+\/domain(?:\/|$)/;

module.exports = importBanRule({
  name: 'domain-imports',
  description:
    'A domain module imports only domain and pure helpers, and no framework, storage or transport library.',
  bans: [
    {
      messageId: 'generated',
      target: /\.generated$|^src\/graphql(?:\/|$)/,
      message:
        "A domain module never imports a generated file or GraphQL module: write the type in `domain/` under the app's name, and let the data layer map the generated one to it.",
    },
    {
      messageId: 'outsideDomain',
      target: { test: t => t.startsWith('src/') && !DOMAIN_REACH.test(t) },
      message:
        "A domain module imports only domain (`src/domain/`, a feature's or entity's `domain/`), `src/types`, `src/constants` and `src/i18n/types`. A pure helper it needs lives in `domain/`; a formatter that reads i18n or the device stays outside and takes the domain's values; what a rule needs from the store, a port or the data layer arrives as an argument.",
    },
    {
      messageId: 'library',
      target:
        /^(?:react|@react-native|@react-navigation|expo|@expo|@apollo|graphql|drizzle-orm|zustand|@op-engineering|i18next|@gorhom|@shopify)(?:[-/]|$)/,
      message:
        'A domain module imports no framework, storage or transport library: it is plain TypeScript, tested without rendering, a database or a network.',
    },
  ],
});
