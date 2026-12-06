const { importBanRule } = require('../importBanRule');

module.exports = importBanRule({
  name: 'view-model-imports',
  description:
    'A hook reads held rows through a data module, never the replica, Drizzle or a row type.',
  bans: [
    {
      messageId: 'storage',
      target: /^src\/replica(?:\/|$)|^drizzle-orm(?:\/|$)|Rows\.generated$/,
      message:
        "A hook reads held rows through its entity's data module (`src/entities/<entity>/<entity>Data.ts`) or its feature's `offline/`, which return the app's types; never the replica, Drizzle or a row type.",
    },
  ],
});
