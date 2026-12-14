const { importBanRule } = require('../importBanRule');

module.exports = importBanRule({
  name: 'view-model-imports',
  description:
    "A hook reads held rows through a data module, never the replica, Drizzle, a row type or an entity's internals.",
  bans: [
    {
      messageId: 'storage',
      target: /^src\/replica(?:\/|$)|^drizzle-orm(?:\/|$)|Rows\.generated$/,
      message:
        "A hook reads held rows through its entity's data module (`src/entities/<entity>/<entity>Data.ts`) or its feature's `offline/`, which return the app's types; never the replica, Drizzle or a row type.",
    },
    {
      messageId: 'entityInternals',
      target: /^src\/entities\/[^/]+\/(?!domain(?:\/|$)|[a-z][A-Za-z]*Data$)/,
      message:
        "A hook reaches an entity through its data module (`src/entities/<entity>/<entity>Data.ts`) and takes its types from the entity's `domain/`; the entity's rows, documents, cache writers and write descriptors stay behind that module.",
    },
    {
      option: 'transport',
      messageId: 'transport',
      target: /^@apollo\/client(?:\/|$)|^src\/apollo(?:\/|$)/,
      message:
        'This hook runs no transport: it imports neither Apollo nor `src/apollo`. A kit hook beside a component serves several features, so it takes the values their hooks and data modules return.',
    },
  ],
});
