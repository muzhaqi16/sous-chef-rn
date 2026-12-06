const { importBanRule } = require('../importBanRule');

module.exports = importBanRule({
  name: 'support-imports',
  description:
    'Support code (utils, types, constants, context, navigation, config, i18n, styles, theme) imports no storage, transport or generated module.',
  bans: [
    {
      messageId: 'generated',
      target: /\.generated$|^src\/graphql(?:\/|$)/,
      message:
        "Support code takes the app's types from `domain/`, never a generated or GraphQL module: the data layer maps generated types to the domain's.",
    },
    {
      messageId: 'apollo',
      target: /^@apollo\/client(?:\/|$)|^src\/apollo(?:\/|$)/,
      message:
        "Support code never imports Apollo: transport stays in the data layer (`src/apollo/`, a feature's `offline/` and `graphql/`, an entity's data module).",
    },
    {
      messageId: 'dataLayer',
      target:
        /^src\/replica(?:\/|$)|^drizzle-orm(?:\/|$)|^src\/hooks\/data(?:\/|$)|^src\/features\/[^/]+\/(?:offline|cache|graphql)(?:\/|$)|^src\/entities\/[^/]+\/(?!domain(?:\/|$)|[a-z][A-Za-z]*Data$)/,
      message:
        "Support code never reaches storage or the data layer's internals: it takes the app's values as arguments, or reads through an entity's data module (`src/entities/<entity>/<entity>Data.ts`).",
    },
    {
      option: 'appClient',
      messageId: 'appClient',
      target: /^src\/app\/apolloClient$/,
      message:
        "Support code never imports the app's Apollo client (`#app/apolloClient`): a hook or the entity's data module reads and writes through it and hands back the app's values.",
    },
  ],
});
