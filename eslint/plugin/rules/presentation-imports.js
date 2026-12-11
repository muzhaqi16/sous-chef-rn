const { importBanRule } = require('../importBanRule');

module.exports = importBanRule({
  name: 'presentation-imports',
  description:
    'A component or screen imports no storage, transport or generated module.',
  bans: [
    {
      messageId: 'generated',
      target: /\.generated$|^src\/graphql(?:\/|$)/,
      message:
        "A component takes the app's types from `domain/`, never a generated or GraphQL module: the data layer maps generated types to the domain's.",
    },
    {
      messageId: 'apollo',
      target: /^@apollo\/client(?:\/|$)|^src\/apollo(?:\/|$)/,
      message:
        "A component never imports Apollo: the hook that owns the read (its view model) runs it and hands the component the app's values.",
    },
    {
      messageId: 'dataLayer',
      target:
        /^src\/replica(?:\/|$)|^drizzle-orm(?:\/|$)|^src\/hooks\/data(?:\/|$)|^src\/features\/[^/]+\/(?:offline|cache|graphql)(?:\/|$)|^src\/entities\/[^/]+\/(?!domain(?:\/|$)|[a-z][A-Za-z]*Data$)/,
      message:
        "A component never reaches the data layer: it reads through its entity's data module (`src/entities/<entity>/<entity>Data.ts`) or a hook, which hand it the app's types.",
    },
    {
      option: 'appClient',
      messageId: 'appClient',
      target: /^src\/app\/apolloClient$/,
      message:
        "A component never imports the app's Apollo client (`#app/apolloClient`): a hook or the entity's data module reads and writes through it and hands back the app's values.",
    },
  ],
});
