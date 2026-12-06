const { importBanRule } = require('../importBanRule');

module.exports = importBanRule({
  name: 'store-access',
  description:
    'State is read through a named store hook; Zustand and `useAppStore` stay inside the store folders.',
  bans: [
    {
      messageId: 'zustand',
      target: /^zustand(?:\/|$)/,
      message:
        'Zustand is imported only in a store folder: read state through a named hook from `#store/useAppStore`, so replacing the store library stops at the store.',
    },
  ],
  messages: {
    useAppStore:
      "Call a named hook from `#store/useAppStore`, not `useAppStore(selector)` or `useStore(selector)`: the store's shape stays inside `src/store/`. Add the named hook there if none fits.",
  },
  listeners: context => ({
    'CallExpression[callee.type="Identifier"][callee.name=/^use(?:App)?Store$/]':
      node => context.report({ node, messageId: 'useAppStore' }),
  }),
});
