const { importBanRule, targetOf, enabled } = require('../importBanRule');

const STORE = /^src\/store(?:\/|$)|^src\/features\/[^/]+\/store(?:\/|$)/;

const IMPORTED_STORE = {
  // Refused where it is imported, so a rename, a destructure or a feature
  // store's `use…Store(selector)` cannot pass.
  option: 'importedStore',
  messageId: 'importedStore',
  target: STORE,
  specifiers: name => /^use[A-Za-z]*Store$|^storeApi$/.test(name),
  message:
    "A store itself (`useAppStore`, a feature's `use…Store`) is imported only in a store folder: import the named hook or accessor that reads what you need, and add it to the store if none fits, so a store's shape and Zustand's API stay inside it.",
};

/** Whether `identifier` is bound by an import from a store folder. */
const importedFromStore = (context, identifier) => {
  for (
    let scope = context.sourceCode.getScope(identifier);
    scope;
    scope = scope.upper
  ) {
    const variable = scope.set.get(identifier.name);
    if (!variable) continue;
    const [definition] = variable.defs;
    return (
      definition?.type === 'ImportBinding' &&
      STORE.test(targetOf(definition.parent.source.value, context.filename))
    );
  }
  return false;
};

module.exports = importBanRule({
  name: 'store-access',
  description:
    "State is read through a named store hook or accessor; Zustand, `useAppStore` and a store's `getState`/`setState`/`subscribe` stay inside the store folders.",
  bans: [
    {
      messageId: 'zustand',
      target: /^zustand(?:\/|$)/,
      message:
        'Zustand is imported only in a store folder: read state through a named hook from `#store/useAppStore`, so replacing the store library stops at the store.',
    },
    IMPORTED_STORE,
  ],
  messages: {
    useAppStore:
      "Call a named hook from `#store/useAppStore`, not `useAppStore(selector)` or `useStore(selector)`: the store's shape stays inside `src/store/`. Add the named hook there if none fits.",
    storeApi:
      "Outside React, read or change state through a named reader or action exported by `#store`, not a store's `getState()`, `setState()` or `subscribe()`: those are Zustand's API, so a store swap would reach this file. Add one there if none fits.",
  },
  listeners: context => {
    // With `importedStore` a store imported here is reported once, at its import.
    const reportedAtImport = identifier =>
      enabled(IMPORTED_STORE, context) &&
      importedFromStore(context, identifier);
    return {
      'CallExpression[callee.type="Identifier"][callee.name=/^use(?:App)?Store$/]':
        node => {
          if (reportedAtImport(node.callee)) return;
          context.report({ node, messageId: 'useAppStore' });
        },
      'MemberExpression[object.type="Identifier"][object.name=/^(?:use[A-Za-z]*Store|storeApi)$/][property.name=/^(?:getState|setState|subscribe)$/]':
        node => {
          if (reportedAtImport(node.object)) return;
          context.report({ node, messageId: 'storeApi' });
        },
    };
  },
});
