import { testRule } from '#/test-utils/eslintRuleTester';

testRule('store-access', {
  valid: [
    "import { useCurrentUser } from '#store/useAppStore';\nconst user = useCurrentUser();",
    "import { currentUser } from '#store';\nconst user = currentUser();",
    'this.setState({ open: true });',
    'queueStore.subscribe(listener);',
  ],
  invalid: [
    { code: "import { create } from 'zustand';", errors: ['zustand'] },
    {
      code: "import { useShallow } from 'zustand/react/shallow';",
      errors: ['zustand'],
    },
    {
      code: 'const user = useAppStore(state => state.user);',
      errors: ['useAppStore'],
    },
    {
      code: 'const user = useStore(state => state.user);',
      errors: ['useAppStore'],
    },
    { code: 'const { user } = useAppStore.getState();', errors: ['storeApi'] },
    { code: 'useStore.getState().setUser(null);', errors: ['storeApi'] },
    { code: 'storeApi.getState().isOnline;', errors: ['storeApi'] },
    {
      code: 'useReceiptDraftStore.setState({ lines: [] });',
      errors: ['storeApi'],
    },
    {
      code: 'useStore.subscribe(state => state.user, listener);',
      errors: ['storeApi'],
    },
    { code: 'const read = useStore.getState;', errors: ['storeApi'] },
  ],
});
