import { testRule } from '#/test-utils/eslintRuleTester';

testRule('store-access', {
  valid: [
    "import { useCurrentUser } from '#store/useAppStore';\nconst user = useCurrentUser();",
    'const { user } = useAppStore.getState();',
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
  ],
});
